import assert from "node:assert/strict";
import test from "node:test";

import {
  acceptPublicCookieConsent,
  canReloadAfterPublicCookieRejection,
  getPublicCookieConsent,
  getPublicCookieConsentKey,
  hasPublicCookieConsent,
  publicCookieConsentSignal,
  rejectPublicCookieConsent,
  PUBLIC_COOKIE_CONSENT_KEY_PREFIX,
  type PublicCookieConsentStorage,
} from "./public-consent";

function memoryStorage(): PublicCookieConsentStorage {
  const values = new Map<string, string>();
  return {
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
}

test("versions and isolates cookie consent on the shared sites origin", () => {
  assert.match(PUBLIC_COOKIE_CONSENT_KEY_PREFIX, /v3$/);
  assert.notEqual(
    getPublicCookieConsentKey("org-a"),
    getPublicCookieConsentKey("org-b"),
  );
});

test("rejects consent storage without a tenant identity", () => {
  assert.throws(() => getPublicCookieConsentKey("  "), /must not be empty/);
});

test("persists consent only for the selected organization", () => {
  const storage = memoryStorage();
  const organizationId = `org-consent-${Date.now()}`;

  assert.equal(hasPublicCookieConsent(organizationId, storage), false);
  acceptPublicCookieConsent(organizationId, storage);
  assert.equal(hasPublicCookieConsent(organizationId, storage), true);
  assert.equal(hasPublicCookieConsent(`${organizationId}-other`, storage), false);
});

test("keeps explicit consent for the page lifecycle when storage is blocked", () => {
  const organizationId = `org-blocked-${Date.now()}`;
  const blockedStorage: PublicCookieConsentStorage = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };

  assert.equal(hasPublicCookieConsent(organizationId, blockedStorage), false);
  acceptPublicCookieConsent(organizationId, blockedStorage);
  assert.equal(hasPublicCookieConsent(organizationId, blockedStorage), true);
});

test("stops pending analytics for a revoked tenant and leaves other tenants active", () => {
  const fakeWindow = Object.assign(new EventTarget(), {
    localStorage: memoryStorage(),
    sessionStorage: { ...memoryStorage(), removeItem() {} },
  });
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { value: fakeWindow, configurable: true });
  try {
    assert.equal(getPublicCookieConsent("test-org-a"), null);
    assert.equal(publicCookieConsentSignal("test-org-a").signal.aborted, true);
    acceptPublicCookieConsent("test-org-a");
    acceptPublicCookieConsent("test-org-b");
    const a = publicCookieConsentSignal("test-org-a");
    const b = publicCookieConsentSignal("test-org-b");
    rejectPublicCookieConsent("test-org-a");
    assert.equal(getPublicCookieConsent("test-org-a"), "rejected");
    assert.equal(a.signal.aborted, true);
    assert.equal(b.signal.aborted, false);
    a.release();
    b.release();
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("a stored rejection wins over another tab's stale session acceptance", () => {
  const organizationId = "test-consent-cross-tab";
  const key = getPublicCookieConsentKey(organizationId);
  const fakeWindow = Object.assign(new EventTarget(), {
    localStorage: memoryStorage(),
    sessionStorage: memoryStorage(),
    history: { state: null },
  });
  fakeWindow.sessionStorage.setItem(key, "accepted");
  fakeWindow.localStorage.setItem(key, "rejected");
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { value: fakeWindow, configurable: true });
  try {
    assert.equal(hasPublicCookieConsent(organizationId), false);
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("rejects stale acceptance across reload when both stores become read-only", () => {
  const organizationId = "test-consent-read-only";
  const key = getPublicCookieConsentKey(organizationId);
  const readonly = { getItem: () => "accepted", setItem() { throw new Error("blocked"); } };
  const history = {
    state: { router: "fixture" } as Record<string, unknown>,
    replaceState(state: Record<string, unknown>) { this.state = state; },
  };
  const fakeWindow = Object.assign(new EventTarget(), { localStorage: readonly, sessionStorage: readonly, history });
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { value: fakeWindow, configurable: true });
  try {
    assert.equal(hasPublicCookieConsent(organizationId), true);
    rejectPublicCookieConsent(organizationId);
    assert.equal(hasPublicCookieConsent(organizationId), false);
    assert.equal(canReloadAfterPublicCookieRejection(organizationId), true);
    assert.deepEqual(history.state, { router: "fixture", [key]: "rejected" });
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
