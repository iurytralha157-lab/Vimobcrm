import assert from 'node:assert/strict'
import test from 'node:test'
import { createNotificationTapHandler, type NotificationTapContext } from './native-notification-tap'

const organizationA = '33333333-3333-4333-8333-333333333333'
const organizationB = '55555555-5555-4555-8555-555555555555'
const notification = '44444444-4444-4444-8444-444444444444'
const lead = '11111111-1111-4111-8111-111111111111'
const conversation = '22222222-2222-4222-8222-222222222222'

function harness(context: Partial<NotificationTapContext> = {}) {
  const state = { now: 1000, context: { userId: 'user-a', activeOrganizationId: organizationA, canViewWhatsApp: false, shellReady: true, ...context } }
  const navigations: string[] = []
  const remembered: Array<[string, string | null]> = []
  const tap = createNotificationTapHandler({
    now: () => state.now,
    getContext: () => state.context,
    remember: (path, userId) => { remembered.push([path, userId]) },
    navigate: (path) => { navigations.push(path) },
  })
  return { state, navigations, remembered, tap }
}

const leadTap = { type: 'lead', lead_id: lead, target_url: `/crm/pipelines?lead=${lead}`, organization_id: organizationB, notification_id: notification }

test('a tap opens the lead in the organization that sent it, not in the one open on the device', () => {
  const h = harness()
  h.tap(leadTap)
  assert.deepEqual(h.navigations, [`/crm/pipelines?lead=${lead}&organization=${organizationB}&notification=${notification}`])
  assert.deepEqual(h.remembered, [], 'the app is on screen: nothing to remember')
})

test('a tap that opens the app before sign-in or organization selection is remembered', () => {
  const signedOut = harness({ userId: null, activeOrganizationId: null, shellReady: false })
  signedOut.tap(leadTap)
  const destination = `/crm/pipelines?lead=${lead}&organization=${organizationB}&notification=${notification}`
  assert.deepEqual(signedOut.remembered, [[destination, null]])
  assert.deepEqual(signedOut.navigations, [destination])

  const choosing = harness({ activeOrganizationId: null, shellReady: false })
  choosing.tap(leadTap)
  assert.deepEqual(choosing.remembered, [[destination, 'user-a']])
})

test('appointment, task, WhatsApp and automation taps go to their own screens', () => {
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ type: 'schedule', target_url: '/agenda?event=e1' }, '/agenda?event=e1'],
    [{ type: 'task', task_id: 't1' }, '/agenda?event=t1'],
    [{ type: 'automation_whatsapp_delivery_failed', target_url: '/automations' }, '/automations'],
    [{ type: 'billing', target_url: '/financeiro' }, '/financeiro'],
    [{ type: 'system' }, '/notifications'],
  ]
  for (const [data, path] of cases) {
    const h = harness()
    h.tap({ ...data, organization_id: organizationB })
    const separator = path.includes('?') ? '&' : '?'
    assert.deepEqual(h.navigations, [`${path}${separator}organization=${organizationB}`], JSON.stringify(data))
  }
})

test('WhatsApp follows the permission of the organization open on the device and defers for another one', () => {
  const whatsapp = { type: 'whatsapp', lead_id: lead, conversation_id: conversation, target_url: `/crm/conversas?conversation=${conversation}&lead=${lead}` }
  const same = harness({ canViewWhatsApp: false })
  same.tap({ ...whatsapp, organization_id: organizationA })
  assert.deepEqual(same.navigations, [`/notifications?organization=${organizationA}`])

  const allowed = harness({ canViewWhatsApp: true })
  allowed.tap({ ...whatsapp, organization_id: organizationA })
  assert.deepEqual(allowed.navigations, [`/crm/conversas?conversation=${conversation}&lead=${lead}&organization=${organizationA}`])

  const other = harness({ canViewWhatsApp: false })
  other.tap({ ...whatsapp, organization_id: organizationB })
  assert.deepEqual(other.navigations, [`/crm/conversas?conversation=${conversation}&lead=${lead}&organization=${organizationB}`])
})

test('an old push without organization still opens its destination', () => {
  const h = harness()
  h.tap({ type: 'lead', lead_id: lead })
  assert.deepEqual(h.navigations, [`/crm/pipelines?lead=${lead}`])
})

test('external targets and malformed data fall back to the notification center', () => {
  for (const data of [{ url: 'https://other.example/crm' }, { target_url: '//other.example' }, null, undefined]) {
    const h = harness()
    h.tap(data as Record<string, unknown>)
    assert.deepEqual(h.navigations, ['/notifications'])
  }
})

test('one tap delivered twice opens once; a later or different tap opens again', () => {
  const h = harness()
  h.tap(leadTap); h.tap({ ...leadTap })
  assert.equal(h.navigations.length, 1)
  h.tap({ ...leadTap, notification_id: '66666666-6666-4666-8666-666666666666' })
  assert.equal(h.navigations.length, 2)
  h.state.now += 2000
  h.tap(leadTap)
  assert.equal(h.navigations.length, 3)
})
