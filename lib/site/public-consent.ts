export const PUBLIC_COOKIE_CONSENT_KEY_PREFIX =
  "vimob_public_cookie_consent_v3";
export const PUBLIC_COOKIE_CONSENT_EVENT = "vimob:cookie-consent-changed";

export type PublicCookieConsentStorage = Pick<Storage, "getItem" | "setItem">;

type ConsentChoice = "accepted" | "rejected";
const preferenceWithoutStorage = new Map<string, ConsentChoice>();

export function getPublicCookieConsentKey(organizationId: string) {
  const normalizedOrganizationId = organizationId.trim();
  if (!normalizedOrganizationId) {
    throw new Error("Public site organization id must not be empty");
  }
  return `${PUBLIC_COOKIE_CONSENT_KEY_PREFIX}:${normalizedOrganizationId}`;
}

export function hasPublicCookieConsent(
  organizationId: string,
  storage: PublicCookieConsentStorage | null = getBrowserLocalStorage(),
) {
  return getPublicCookieConsent(organizationId, storage) === "accepted";
}

export function getPublicCookieConsent(
  organizationId: string,
  storage: PublicCookieConsentStorage | null = getBrowserLocalStorage(),
): ConsentChoice | null {
  const consentKey = getPublicCookieConsentKey(organizationId);
  const persisted = getPersistedConsent(consentKey, storage);
  const temporary = preferenceWithoutStorage.get(consentKey);
  if (persisted === "rejected" || temporary === "rejected") return "rejected";
  return persisted ?? temporary ?? null;
}

export function canReloadAfterPublicCookieRejection(organizationId: string) {
  return getPersistedConsent(getPublicCookieConsentKey(organizationId), getBrowserLocalStorage()) !== "accepted";
}

function getPersistedConsent(consentKey: string, storage: PublicCookieConsentStorage | null): ConsentChoice | null {
  let sessionChoice: string | null = null;
  if (typeof window !== "undefined") {
    try {
      if (window.history.state?.[consentKey] === "rejected") return "rejected";
    } catch {
      // The history entry can be unavailable to embedded viewers.
    }
    try {
      sessionChoice = window.sessionStorage.getItem(consentKey);
    } catch {
      // The viewer can block session storage.
    }
  }
  if (sessionChoice === "rejected") return "rejected";

  try {
    const saved = storage?.getItem(consentKey);
    if (saved === "rejected") return "rejected";
    if (saved === "accepted") return "accepted";
  } catch {
    // The viewer can block local storage.
  }
  return sessionChoice === "accepted" ? "accepted" : null;
}

export function acceptPublicCookieConsent(
  organizationId: string,
  storage: PublicCookieConsentStorage | null = getBrowserLocalStorage(),
) {
  savePublicCookieConsent(organizationId, "accepted", storage);
}

export function rejectPublicCookieConsent(
  organizationId: string,
  storage: PublicCookieConsentStorage | null = getBrowserLocalStorage(),
) {
  savePublicCookieConsent(organizationId, "rejected", storage);
}

function savePublicCookieConsent(organizationId: string, choice: ConsentChoice, storage: PublicCookieConsentStorage | null) {
  const consentKey = getPublicCookieConsentKey(organizationId);
  preferenceWithoutStorage.set(consentKey, choice);
  if (storage) {
    try {
      storage.setItem(consentKey, choice);
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.removeItem(consentKey);
        } catch {
          // The persistent preference is already saved.
        }
      }
    } catch {
      // Keep the explicit preference for this page when storage is blocked.
    }
  }
  if (typeof window !== "undefined") {
    if (getPersistedConsent(consentKey, storage) !== choice) {
      try {
        window.sessionStorage.setItem(consentKey, choice);
      } catch {
        // The in-memory preference still takes effect on this page.
      }
    }
    // Carry a rejection across the reload that stops already-running scripts
    // when both browser stores refuse to overwrite an old acceptance.
    if (choice === "accepted" || getPersistedConsent(consentKey, storage) === "accepted") {
      try {
        const state: Record<string, unknown> = { ...window.history.state };
        if (choice === "accepted") delete state[consentKey];
        else state[consentKey] = "rejected";
        window.history.replaceState(state, "");
      } catch {
        // The in-memory rejection still applies to this document.
      }
    }
  }
  if (getPersistedConsent(consentKey, storage) === choice) {
    preferenceWithoutStorage.delete(consentKey);
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(PUBLIC_COOKIE_CONSENT_EVENT));
  }
}

export function publicCookieConsentSignal(organizationId: string) {
  const controller = new AbortController();
  const check = () => {
    if (!hasPublicCookieConsent(organizationId)) controller.abort();
  };
  const unsubscribe = subscribePublicCookieConsent(check);
  check();
  return { signal: controller.signal, release: unsubscribe };
}

export function subscribePublicCookieConsent(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => undefined;

  window.addEventListener(PUBLIC_COOKIE_CONSENT_EVENT, onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    window.removeEventListener(PUBLIC_COOKIE_CONSENT_EVENT, onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

function getBrowserLocalStorage(): PublicCookieConsentStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
