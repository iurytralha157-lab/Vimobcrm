import { getSafeProtectedAppPath } from '@/lib/auth/post-login-redirect';

/**
 * A notification link carries the organization that sent the notice, so a
 * click opens the destination there even when the device has another
 * organization active. The API still authorizes every read: these parameters
 * only choose which of the user's own organizations to open.
 */
export const NOTIFICATION_ORGANIZATION_PARAM = 'organization';
export const NOTIFICATION_ID_PARAM = 'notification';

const INTERNAL_URL_ORIGIN = 'https://vimob.internal';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type NotificationLink = {
  organizationId: string | null;
  notificationId: string | null;
};

export function notificationLinkId(value: unknown): string | null {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim()) ? value.trim().toLowerCase() : null;
}

function parse(path: string) {
  const safePath = getSafeProtectedAppPath(path);
  return safePath ? new URL(safePath, INTERNAL_URL_ORIGIN) : null;
}

function format(url: URL) {
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Adds the notification's organization and id to a protected in-app path. */
export function withNotificationLink(
  path: string,
  link: { organizationId?: unknown; notificationId?: unknown },
) {
  const url = parse(path);
  if (!url) return path;

  const organizationId = notificationLinkId(link.organizationId);
  const notificationId = notificationLinkId(link.notificationId);
  if (organizationId) url.searchParams.set(NOTIFICATION_ORGANIZATION_PARAM, organizationId);
  if (notificationId) url.searchParams.set(NOTIFICATION_ID_PARAM, notificationId);
  return format(url);
}

export function notificationLinkFromPath(path: string | null | undefined): NotificationLink {
  const url = path ? parse(path) : null;
  return {
    organizationId: notificationLinkId(url?.searchParams.get(NOTIFICATION_ORGANIZATION_PARAM)),
    notificationId: notificationLinkId(url?.searchParams.get(NOTIFICATION_ID_PARAM)),
  };
}

/** The same destination without the link parameters, once they were used. */
export function stripNotificationLink(path: string) {
  const url = parse(path);
  if (!url) return path;
  url.searchParams.delete(NOTIFICATION_ORGANIZATION_PARAM);
  url.searchParams.delete(NOTIFICATION_ID_PARAM);
  return format(url);
}

export function notificationLinkPathname(path: string | null | undefined) {
  const url = path ? parse(path) : null;
  return url ? url.pathname : null;
}
