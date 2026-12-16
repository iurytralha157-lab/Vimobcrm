import assert from 'node:assert/strict'
import test from 'node:test'
import {
  notificationLinkFromPath,
  notificationLinkId,
  notificationLinkPathname,
  stripNotificationLink,
  withNotificationLink,
} from './notification-link'

const organization = '33333333-3333-4333-8333-333333333333'
const notification = '44444444-4444-4444-8444-444444444444'
const lead = '11111111-1111-4111-8111-111111111111'

test('the link carries the organization and the notification next to the destination', () => {
  const path = withNotificationLink(`/crm/pipelines?lead=${lead}`, { organizationId: organization, notificationId: notification })
  assert.equal(path, `/crm/pipelines?lead=${lead}&organization=${organization}&notification=${notification}`)
  assert.deepEqual(notificationLinkFromPath(path), { organizationId: organization, notificationId: notification })
  assert.equal(notificationLinkPathname(path), '/crm/pipelines')
  assert.equal(stripNotificationLink(path), `/crm/pipelines?lead=${lead}`)
})

test('a destination without query or with a hash keeps its shape', () => {
  assert.equal(withNotificationLink('/agenda', { organizationId: organization }), `/agenda?organization=${organization}`)
  assert.equal(withNotificationLink('/crm/conversas?conversation=1#latest', { organizationId: organization }), `/crm/conversas?conversation=1&organization=${organization}#latest`)
  assert.equal(stripNotificationLink(`/agenda?organization=${organization}`), '/agenda')
})

test('malformed ids are never written into the link', () => {
  for (const value of ['', 'org', `${organization}&redirectTo=//evil`, 7, null, undefined, {}]) {
    assert.equal(notificationLinkId(value), null)
    assert.equal(withNotificationLink('/agenda?event=1', { organizationId: value, notificationId: value }), '/agenda?event=1')
  }
  assert.equal(notificationLinkId(organization.toUpperCase()), organization)
})

test('a path outside the protected app is returned untouched and yields no link', () => {
  for (const path of ['https://other.example/crm', '//other.example/crm', '/login?redirectTo=/crm', '/select-organization']) {
    assert.equal(withNotificationLink(path, { organizationId: organization }), path)
    assert.deepEqual(notificationLinkFromPath(`${path}?organization=${organization}`), { organizationId: null, notificationId: null })
    assert.equal(notificationLinkPathname(path), null)
  }
  assert.deepEqual(notificationLinkFromPath(null), { organizationId: null, notificationId: null })
})
