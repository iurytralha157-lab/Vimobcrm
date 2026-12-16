import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const serviceWorkerSource = readFileSync(
  new URL('../../public/sw.js', import.meta.url),
  'utf8',
);

function createHarness() {
  const listeners = new Map();
  const opened = [];
  const shown = [];
  const self = {
    location: { origin: 'https://app.vimobcrm.com.br' },
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    skipWaiting: async () => undefined,
    registration: {
      showNotification: async (title, options) => {
        shown.push({ title, options });
      },
    },
    clients: {
      claim: async () => undefined,
      matchAll: async () => [],
      openWindow: async (href) => {
        opened.push(href);
      },
    },
  };

  vm.runInNewContext(serviceWorkerSource, {
    self,
    URL,
    URLSearchParams,
    Promise,
    console,
    encodeURIComponent,
  });

  return { listeners, opened, shown };
}

async function clickNotification(harness, data) {
  let work = Promise.resolve();
  harness.listeners.get('notificationclick')({
    notification: { data, close() {} },
    waitUntil(promise) {
      work = Promise.resolve(promise);
    },
  });
  await work;
}

test('notification click rejects external, public and protocol-relative targets', async () => {
  for (const unsafeTarget of [
    'https://attacker.example/phishing',
    '//attacker.example/phishing',
    '/login?redirectTo=/crm',
  ]) {
    const harness = createHarness();
    await clickNotification(harness, { url: unsafeTarget });
    assert.deepEqual(harness.opened, ['https://app.vimobcrm.com.br/notifications']);
  }
});

test('old inbound WhatsApp push opens the exact conversation or its authorized lead', async () => {
  const lead = '11111111-1111-4111-8111-111111111111';
  const conversation = '22222222-2222-4222-8222-222222222222';
  const harness = createHarness();
  await clickNotification(harness, { target_url: `/crm?leadId=${lead}`, type: 'whatsapp', metadata: { whatsapp_conversation_id: conversation } });
  assert.deepEqual(harness.opened, [`https://app.vimobcrm.com.br/crm/conversas?conversation=${conversation}&lead=${lead}`]);
  const legacy = createHarness();
  await clickNotification(legacy, { url: `/crm?leadId=${lead}` });
  assert.deepEqual(legacy.opened, [`https://app.vimobcrm.com.br/crm/conversas?lead=${lead}`]);
});

test('notification click preserves a protected same-origin path and legacy lead route', async () => {
  const protectedHarness = createHarness();
  await clickNotification(protectedHarness, {
    target_url: '/crm/conversas?conversation=session-1#latest',
  });
  assert.deepEqual(protectedHarness.opened, [
    'https://app.vimobcrm.com.br/crm/conversas?conversation=session-1#latest',
  ]);

  const legacyHarness = createHarness();
  await clickNotification(legacyHarness, { url: '/leads', lead_id: 'lead 1' });
  assert.deepEqual(legacyHarness.opened, [
    'https://app.vimobcrm.com.br/crm/pipelines?lead=lead%201',
  ]);
});

test('push handler stores only a sanitized navigation target', async () => {
  const harness = createHarness();
  let work = Promise.resolve();
  harness.listeners.get('push')({
    data: {
      json: () => ({
        notification: {
          title: 'Novo lead',
          url: '/crm/pipelines',
          icon: 'https://attacker.example/tracker.png',
          badge: 'https://attacker.example/tracker.png',
          data: { url: 'https://attacker.example/phishing' },
        },
      }),
    },
    waitUntil(promise) {
      work = Promise.resolve(promise);
    },
  });
  await work;

  assert.equal(harness.shown.length, 1);
  assert.equal(harness.shown[0].options.data.url, '/notifications');
  assert.equal(harness.shown[0].options.icon, '/icons/favicon-laranja.png');
  assert.equal(harness.shown[0].options.badge, '/icons/favicon-laranja.png');
});


test('a malformed push still displays a visible fallback', async () => {
  for (const payload of [null, [], 3, { notification: null }, { title: {}, body: [] }]) {
    const harness = createHarness();
    let work;
    harness.listeners.get('push')({
      data: { json: () => payload },
      waitUntil(promise) { work = promise; },
    });
    assert.ok(work, 'the push must extend the service worker lifetime');
    await work;
    assert.equal(harness.shown.length, 1);
    assert.equal(harness.shown[0].title, 'Vimob CRM');
    assert.equal(harness.shown[0].options.body, 'Você tem uma nova notificação.');
  }
});

test('flat Go push payload displays and retains its legacy lead target', async () => {
  const harness = createHarness();
  let work;
  harness.listeners.get('push')({
    data: { json: () => ({ title: 'Novo lead', body: 'Teste', type: 'lead', lead_id: 'lead 1', target_url: '/leads' }) },
    waitUntil(promise) { work = promise; },
  });
  await work;
  assert.equal(harness.shown[0].title, 'Novo lead');
  assert.equal(harness.shown[0].options.body, 'Teste');
  assert.equal(harness.shown[0].options.data.url, '/crm/pipelines?lead=lead%201');
});

test('a click opens the destination in the organization that sent the notice', async () => {
  const organization = '33333333-3333-4333-8333-333333333333';
  const notificationID = '44444444-4444-4444-8444-444444444444';
  const lead = '11111111-1111-4111-8111-111111111111';
  const harness = createHarness();
  let work;
  harness.listeners.get('push')({
    data: { json: () => ({ title: 'Novo lead', body: 'Teste', type: 'lead', lead_id: lead, target_url: `/crm/pipelines?lead=${lead}`, organization_id: organization, notification_id: notificationID }) },
    waitUntil(promise) { work = promise; },
  });
  await work;
  const stored = harness.shown[0].options.data;
  assert.equal(stored.organization_id, organization);
  assert.equal(stored.notification_id, notificationID);

  await clickNotification(harness, stored);
  assert.deepEqual(harness.opened, [
    `https://app.vimobcrm.com.br/crm/pipelines?lead=${lead}&organization=${organization}&notification=${notificationID}`,
  ]);
});

test('a malformed organization never reaches the link and an unsafe target still falls back', async () => {
  const organization = '33333333-3333-4333-8333-333333333333';
  const malformed = createHarness();
  await clickNotification(malformed, { target_url: '/agenda?event=1', organization_id: 'x&redirectTo=//evil', notification_id: 7 });
  assert.deepEqual(malformed.opened, ['https://app.vimobcrm.com.br/agenda?event=1']);

  const unsafe = createHarness();
  await clickNotification(unsafe, { url: 'https://attacker.example/phishing', organization_id: organization });
  assert.deepEqual(unsafe.opened, [`https://app.vimobcrm.com.br/notifications?organization=${organization}`]);
});
