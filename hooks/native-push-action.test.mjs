import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// The tap on a notification of the installed app is handled above sign-in and
// organization selection (NativeNotificationTapBridge). Its behavior is covered
// by lib/native-notification-tap.test.ts; these checks keep the wiring in place.
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const hook = read('./use-push-notifications.ts');
const bridge = read('../components/features/notifications/NativeNotificationTapBridge.tsx');
const providers = read('../components/providers/auth-provider-wrapper.tsx');
const layout = read('../components/shared/layout/AppLayout.tsx');

test('the main-screen hook no longer owns the tap: it would only hear it after sign-in and selection', () => {
  assert.equal(hook.includes("addListener('pushNotificationActionPerformed'"), false);
  assert.equal(hook.includes('router.push'), false);
});

test('one listener handles the tap, mounted inside the session and outside the main screen', () => {
  assert.equal(bridge.match(/\)\.addListener\(/g)?.length, 1);
  assert.match(bridge, /createNotificationTapHandler\(/);
  assert.match(bridge, /isProtectedShellReady\(\)/);
  assert.match(providers, /<AuthProvider>.*<NativeNotificationTapBridge \/>.*\{children\}.*<\/AuthProvider>/s);
  assert.equal(layout.includes('NativeNotificationTapBridge'), false);
});

test('a tap already delivered is not discarded while the listener is being replaced', () => {
  const listener = bridge.slice(bridge.indexOf(').addListener('), bridge.indexOf('if (removed)'));
  assert.match(listener, /handleTap\(action\?\.notification\?\.data \?\? \{\}\)/);
  assert.equal(/removed/.test(listener), false);
});

test('the main screen reports when it is on screen and resumes a remembered destination once', () => {
  assert.match(layout, /setProtectedShellReady\(shellReady\)/);
  assert.match(layout, /nextPendingNotificationStep\(readPendingNotificationDestination\(userId\), pathname\)/);
  assert.match(layout, /markPendingNotificationDestinationRetried\(userId\);\s*router\.replace\(step\.path\)/);
});
