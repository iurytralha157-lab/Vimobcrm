import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PENDING_NOTIFICATION_DESTINATION_TTL_MS,
  clearPendingNotificationDestination,
  markPendingNotificationDestinationRetried,
  nextPendingNotificationStep,
  readPendingNotificationDestination,
  rememberPendingNotificationDestination,
} from './pending-notification-destination'

function storage() {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) },
  }
}

const destination = '/crm/pipelines?lead=11111111-1111-4111-8111-111111111111&organization=33333333-3333-4333-8333-333333333333'

test('the destination waits for the person who tapped and for nobody else', () => {
  const store = storage()
  rememberPendingNotificationDestination(destination, 'user-a', 1000, store)
  assert.equal(readPendingNotificationDestination('user-a', 2000, store)?.path, destination)
  assert.equal(readPendingNotificationDestination('user-b', 2000, store), null)
  assert.equal(readPendingNotificationDestination(null, 2000, store), null)
  assert.equal(readPendingNotificationDestination('user-a', 2000, store)?.path, destination, 'another account looking does not erase it')
  clearPendingNotificationDestination(store)
})

test('a tap before sign-in is honored for the next person who signs in', () => {
  const store = storage()
  rememberPendingNotificationDestination(destination, null, 1000, store)
  assert.equal(readPendingNotificationDestination(null, 1500, store)?.path, destination)
  assert.equal(readPendingNotificationDestination('user-a', 1500, store)?.path, destination)
  clearPendingNotificationDestination(store)
  assert.equal(readPendingNotificationDestination('user-a', 1500, store), null)
  assert.equal(store.values.size, 0)
})

test('it survives a page reload through the session storage and expires', () => {
  const store = storage()
  rememberPendingNotificationDestination(destination, 'user-a', 1000, store)
  const stored = [...store.values.values()][0]
  clearPendingNotificationDestination(storage())
  const reloaded = storage()
  reloaded.setItem('vimob_pending_notification_destination', stored)
  assert.equal(readPendingNotificationDestination('user-a', 1000 + PENDING_NOTIFICATION_DESTINATION_TTL_MS, reloaded)?.path, destination)
  clearPendingNotificationDestination(storage())
  assert.equal(readPendingNotificationDestination('user-a', 1001 + PENDING_NOTIFICATION_DESTINATION_TTL_MS, reloaded), null)
  assert.equal(reloaded.values.size, 0, 'an expired destination is erased')
})

test('unsafe or corrupted values are never honored', () => {
  for (const path of ['https://other.example/crm', '//other.example', '/login', '/select-organization?redirectTo=/crm']) {
    assert.equal(rememberPendingNotificationDestination(path, 'user-a', 1000, storage()), null)
  }
  for (const raw of ['not json', '{}', '{"path":"/crm","userId":7,"createdAt":1}', '{"path":"https://other.example","userId":"user-a","createdAt":1000}', '{"path":"/crm","userId":"user-a","createdAt":9999999}']) {
    clearPendingNotificationDestination(storage())
    const store = storage()
    store.setItem('vimob_pending_notification_destination', raw)
    assert.equal(readPendingNotificationDestination('user-a', 2000, store), null, raw)
  }
})

test('a storage that throws does not break the visit', () => {
  const broken = {
    getItem: () => { throw new Error('denied') },
    setItem: () => { throw new Error('denied') },
    removeItem: () => { throw new Error('denied') },
  }
  rememberPendingNotificationDestination(destination, 'user-a', 1000, broken)
  assert.equal(readPendingNotificationDestination('user-a', 1500, broken)?.path, destination)
  clearPendingNotificationDestination(broken)
  assert.equal(readPendingNotificationDestination('user-a', 1500, broken), null)
})

test('the app goes to the destination once, recognizes the arrival and never loops', () => {
  const store = storage()
  assert.deepEqual(nextPendingNotificationStep(null, '/inicio'), { kind: 'none' })
  rememberPendingNotificationDestination(destination, 'user-a', 1000, store)
  const pending = readPendingNotificationDestination('user-a', 1500, store)
  assert.deepEqual(nextPendingNotificationStep(pending, '/inicio'), { kind: 'navigate', path: destination })
  assert.deepEqual(nextPendingNotificationStep(pending, '/crm/pipelines'), { kind: 'arrived' })
  markPendingNotificationDestinationRetried('user-a', 1600, store)
  const retried = readPendingNotificationDestination('user-a', 1700, store)
  assert.equal(retried?.retried, true)
  assert.deepEqual(nextPendingNotificationStep(retried, '/notifications'), { kind: 'give-up' })
  assert.deepEqual(nextPendingNotificationStep(retried, '/crm/pipelines'), { kind: 'arrived' })
  clearPendingNotificationDestination(store)
})
