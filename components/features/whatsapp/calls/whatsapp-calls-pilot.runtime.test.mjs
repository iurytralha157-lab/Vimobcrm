import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const require = createRequire(import.meta.url);
const directory = await mkdtemp(join(tmpdir(), 'vimob-calls-pilot-'));
const original = await readFile(join(repository, 'components/features/whatsapp/whatsapp-ui-hardening.runtime.test.mjs'), 'utf8');
let bootstrap = original.slice(0, original.indexOf('async function confirmAttachments(page)'));

// Run the actual screen, menu, call context and API serialization in the existing
// offline DOM harness. The authenticated HTTP transport is the test boundary.
bootstrap = bootstrap
  .replace("import { chromium } from '@playwright/test';", `import playwright from ${JSON.stringify(pathToFileURL(require.resolve('@playwright/test')).href)};const {chromium}=playwright;`)
  .replace('const require = createRequire(import.meta.url);', `const require=createRequire(${JSON.stringify(join(repository, 'package.json'))});`)
  .replace("const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');", `const repository=${JSON.stringify(repository)};`)
  .replace("  await mock('@/hooks/use-accessible-sessions'", "  await mock('@/lib/api/vimob-client', `${hook} export {VimobAPIError} from '@/lib/api/vimob-error';export const getVimobAPIAccessTokenUserId=()=>h().auth.user.id;export const getVimobAPIAccessTokenSessionId=()=>'synthetic-auth-session';export const vimobAPIRequest=(path,options)=>h().transport(path,options);`);\n  await mock('@/hooks/use-accessible-sessions'")
  .replace("export const useLeadHistory=()=>h().emptyQuery;", "export const useLeadHistory=()=>({...h().emptyQuery,data:h().leadHistory??[]});")
  .replace('    import ConversationsScreen from', "    import {WhatsAppCallProvider} from '@/contexts/WhatsAppCallContext';\n    import {LeadUnifiedThread} from '@/components/features/leads/LeadUnifiedThread';\n    import ConversationsScreen from")
  .replace("    function App(){", "    function App(){\n      if(h.mode==='lead-history')return React.createElement(WhatsAppCallProvider,null,React.createElement(LeadUnifiedThread,{leadId:'lead-a',leadName:'Lead sintético'}));")
  .replace("if(h.mode==='screen')return React.createElement(ConversationsScreen,{initialConversationId:h.screenInitialConversationId});", "if(h.mode==='screen')return React.createElement(WhatsAppCallProvider,null,React.createElement(ConversationsScreen,{initialConversationId:h.screenInitialConversationId}));");
assert.match(bootstrap, /import \{WhatsAppCallProvider\}/);
assert.match(bootstrap, /h\(\)\.transport\(path,options\)/);
const bootstrapPath = join(directory, 'bootstrap.mjs');
await writeFile(bootstrapPath, `${bootstrap}\nexport { harness, conversation };`);
const { harness, conversation } = await import(pathToFileURL(bootstrapPath).href);
after(async () => {
  assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
  assert.match(basename(directory), /^vimob-calls-pilot-/);
  await rm(directory, { recursive: true, force: true });
});

const sessionId = '11111111-1111-4111-8111-111111111111';
const leadId = '22222222-2222-4222-8222-222222222222';
const conversationId = '33333333-3333-4333-8333-333333333333';
const target = { ...conversation(conversationId, leadId), session_id: sessionId };

async function preparePilot(t, { owner, enabled, host = 'calls-pilot.example.invalid', width = 1440 }) {
  const page = await harness(t, 'screen');
  await page.setViewportSize({ width, height: 820 });
  await page.evaluate(({ owner, enabled, host, width, target }) => {
    const h = window.harness;
    window.process.env.NEXT_PUBLIC_EVOLUTION_GO_CALL_MEDIA_HOST = host;
    h.auth.session = { access_token: `synthetic.${btoa(JSON.stringify({ session_id: 'synthetic-auth-session' }))}.synthetic` };
    h.mobile = width < 768;
    h.sessions = [{
      ...h.sessions[0], id: target.session_id, organization_id: 'org-a', owner_user_id: owner,
      is_active: true, status: 'connected', advanced_settings: { whatsapp_calls_enabled: enabled },
    }];
    h.conversations = [target];
    h.pilotRequests = [];
    h.transport = (path, options) => {
      if (!/(?:^|\/)calls(?:\/|$)/.test(path)) return Promise.resolve({ data: [] });
      h.pilotRequests.push({ path, method: options.method, body: options.body, organizationId: options.organizationId,
        expectedUserId: options.expectedUserId, expectedSessionId: options.expectedSessionId });
      if (options.method === 'POST') return new Promise(() => {});
      return Promise.resolve({ data: [] });
    };
    h.render();
  }, { owner, enabled, host, width, target });
  return page;
}

async function openConversation(t, session) {
  const page = await preparePilot(t, session);
  await page.getByRole('button', { name: `Abrir ${conversationId}`, exact: true }).click();
  const actions = page.getByRole('button', { name: 'Mais ações da conversa', exact: true });
  await expect(actions).toBeVisible();
  if (await actions.isEnabled()) await actions.click();
  return page;
}

for (const width of [390, 1440]) {
  test(`pilot owner can confirm the exact authorized conversation at ${width}px`, async (t) => {
    const page = await openConversation(t, { owner: 'user-a', enabled: true, width });
    await page.getByRole('menuitem', { name: 'Ligar pelo WhatsApp', exact: true }).click();
    assert.equal(await page.evaluate(() => window.harness.pilotRequests.filter(request => request.method === 'POST').length), 0);
    await page.getByRole('button', { name: 'Ligar', exact: true }).click();
    const starts = await page.evaluate(() => window.harness.pilotRequests.filter(request => request.method === 'POST'));
    assert.deepEqual(starts, [{
      path: `/v1/whatsapp/conversations/${conversationId}/calls`, method: 'POST', organizationId: 'org-a',
      expectedUserId: 'user-a', expectedSessionId: 'synthetic-auth-session',
      body: { expectedSessionId: sessionId, expectedLeadId: leadId, expectedRemoteJid: target.remote_jid },
    }]);
  });
}

for (const [reason, session] of [
  ['unapproved session', { owner: 'user-a', enabled: false }],
  ['another session owner', { owner: 'user-b', enabled: true }],
  ['missing media host', { owner: 'user-a', enabled: true, host: '' }],
]) {
  test(`${reason} cannot enter the pilot call flow`, async (t) => {
    const page = await openConversation(t, session);
    await expect(page.getByRole('menuitem', { name: 'Ligar pelo WhatsApp', exact: true })).toHaveCount(0);
    assert.deepEqual(await page.evaluate(() => window.harness.pilotRequests), []);
  });
}

test('lead history opens the recording only for the pilot session owner', async (t) => {
  const page = await preparePilot(t, { owner: 'user-a', enabled: true });
  const callId = '44444444-4444-4444-8444-444444444444';
  await page.evaluate((id) => {
    const h = window.harness;
    const transport = h.transport;
    h.transport = (path, options) => {
      if (path !== '/v1/whatsapp/calls/' + id + '/recording') return transport(path, options);
      h.pilotRequests.push({ path });
      return Promise.resolve({ data: { incoming_url: null, outgoing_url: null, expires_at: '2026-11-28T18:00:00Z' } });
    };
    h.leadHistory = [{
      id: 'history-pilot-call', type: 'whatsapp_call', label: 'Ligação de saída pelo WhatsApp · Encerrada',
      content: 'Gravação parcial', timestamp: '2026-11-28T17:00:00Z', source: 'timeline',
      metadata: { whatsapp_call_id: id, recording_status: 'partial' },
    }];
    h.render('lead-history');
  }, callId);

  await expect(page.getByText('Ligação de saída pelo WhatsApp · Encerrada', { exact: true })).toBeVisible();
  await expect(page.getByText('Gravação parcial', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Ouvir gravação', exact: true }).click();
  await expect(page.getByText('Gravação da ligação', { exact: true })).toBeVisible();
  assert.ok(await page.evaluate((id) => window.harness.pilotRequests.some(request =>
    request.path === '/v1/whatsapp/calls/' + id + '/recording'), callId));
  await page.evaluate(() => {
    const h = window.harness;
    h.sessions = h.sessions.map(session => ({ ...session, owner_user_id: 'user-b' }));
    h.render();
  });
  await expect(page.getByRole('button', { name: 'Ouvir gravação', exact: true })).toHaveCount(0);
  await expect(page.getByText('Gravação da ligação', { exact: true })).toHaveCount(0);
});
