import { getSafeProtectedAppPath } from '@/lib/auth/post-login-redirect';
import { notificationLinkPathname } from '@/lib/notification-link';

/**
 * A tapped notification must still reach its destination when the app first
 * has to sign in or resolve the organization. Those screens redirect on their
 * own, so the destination is kept here until the app arrives at it.
 *
 * It belongs to the user who tapped: another account on the same device never
 * inherits it. A tap that opened the app before anyone was signed in has no
 * owner yet and is honored for the next person who signs in. The destination
 * names one of that person's own organizations and the API authorizes it.
 */
const STORAGE_KEY = 'vimob_pending_notification_destination';
export const PENDING_NOTIFICATION_DESTINATION_TTL_MS = 10 * 60 * 1000;

export type PendingNotificationDestination = {
  path: string;
  /** null: tapped before sign-in. */
  userId: string | null;
  createdAt: number;
  retried: boolean;
};

type DestinationStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

let memory: PendingNotificationDestination | null = null;

function browserStorage(): DestinationStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function persist(value: PendingNotificationDestination | null, storage: DestinationStorage | null) {
  memory = value;
  try {
    if (value) storage?.setItem(STORAGE_KEY, JSON.stringify(value));
    else storage?.removeItem(STORAGE_KEY);
  } catch {
    // Private mode or a full quota: the in-memory copy still serves this visit.
  }
}

function parseStored(raw: string | null): PendingNotificationDestination | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendingNotificationDestination> | null;
    if (
      !value
      || typeof value.path !== 'string'
      || (value.userId !== null && typeof value.userId !== 'string')
      || typeof value.createdAt !== 'number'
    ) return null;
    return { path: value.path, userId: value.userId, createdAt: value.createdAt, retried: value.retried === true };
  } catch {
    return null;
  }
}

export function rememberPendingNotificationDestination(
  path: string,
  userId: string | null | undefined,
  now = Date.now(),
  storage: DestinationStorage | null = browserStorage(),
) {
  const safePath = getSafeProtectedAppPath(path);
  if (!safePath) return null;
  const value = { path: safePath, userId: userId || null, createdAt: now, retried: false };
  persist(value, storage);
  return value;
}

/** The pending destination of this user, or null when there is none to honor. */
export function readPendingNotificationDestination(
  userId: string | null | undefined,
  now = Date.now(),
  storage: DestinationStorage | null = browserStorage(),
): PendingNotificationDestination | null {
  let value = memory;
  if (!value) {
    try {
      value = parseStored(storage?.getItem(STORAGE_KEY) ?? null);
    } catch {
      value = null;
    }
  }
  if (!value) return null;

  const expired = now - value.createdAt > PENDING_NOTIFICATION_DESTINATION_TTL_MS || now < value.createdAt;
  if (expired || !getSafeProtectedAppPath(value.path)) {
    persist(null, storage);
    return null;
  }
  if (value.userId !== null && value.userId !== userId) return null;
  memory = value;
  return value;
}

export function clearPendingNotificationDestination(storage: DestinationStorage | null = browserStorage()) {
  persist(null, storage);
}

export type PendingNotificationStep =
  | { kind: 'none' }
  | { kind: 'arrived' }
  | { kind: 'navigate'; path: string }
  | { kind: 'give-up' };

/**
 * Called once the protected app can render. The app goes to the destination at
 * most once from here: a second miss means the destination redirected away on
 * purpose (no access, removed item) and must not loop.
 */
export function nextPendingNotificationStep(
  pending: PendingNotificationDestination | null,
  pathname: string | null,
): PendingNotificationStep {
  if (!pending) return { kind: 'none' };
  if (pathname && notificationLinkPathname(pending.path) === pathname) return { kind: 'arrived' };
  if (pending.retried) return { kind: 'give-up' };
  return { kind: 'navigate', path: pending.path };
}

export function markPendingNotificationDestinationRetried(
  userId: string | null | undefined,
  now = Date.now(),
  storage: DestinationStorage | null = browserStorage(),
) {
  const pending = readPendingNotificationDestination(userId, now, storage);
  if (pending) persist({ ...pending, retried: true }, storage);
}
