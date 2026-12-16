import { getPushNotificationRoute, type PushNotificationData } from '@/lib/notification-routing';

export const NOTIFICATION_TAP_REPEAT_WINDOW_MS = 2000;

export type NotificationTapContext = {
  userId: string | null;
  activeOrganizationId: string | null;
  canViewWhatsApp: boolean;
  /** The signed-in app is on screen and can open the destination right away. */
  shellReady: boolean;
};

export type NotificationTapDependencies = {
  now: () => number;
  getContext: () => NotificationTapContext;
  remember: (path: string, userId: string | null) => void;
  navigate: (path: string) => void;
};

function tapKey(data: PushNotificationData) {
  return JSON.stringify([
    data.notification_id ?? data.notificationId,
    data.organization_id ?? data.organizationId,
    data.target_url ?? data.targetUrl ?? data.url,
    data.lead_id ?? data.leadId,
    data.type,
  ]);
}

/**
 * Handles the tap on a notification of the installed app. The destination
 * carries the organization that sent the notice. When the app still has to
 * sign in or resolve the organization, the destination is remembered so those
 * screens return to it instead of the home page.
 */
export function createNotificationTapHandler(dependencies: NotificationTapDependencies) {
  let lastTap: { key: string; at: number } | null = null;

  return function handleNotificationTap(data: PushNotificationData | null | undefined) {
    const payload = data && typeof data === 'object' ? data : {};
    const now = dependencies.now();
    const key = tapKey(payload);
    // The system can deliver one tap to two listeners while the app restarts.
    if (lastTap && lastTap.key === key && now - lastTap.at >= 0 && now - lastTap.at < NOTIFICATION_TAP_REPEAT_WINDOW_MS) {
      return null;
    }
    lastTap = { key, at: now };

    const context = dependencies.getContext();
    const destination = getPushNotificationRoute(payload, {
      canViewWhatsApp: context.canViewWhatsApp,
      activeOrganizationId: context.activeOrganizationId,
    });
    if (!context.shellReady) dependencies.remember(destination, context.userId);
    dependencies.navigate(destination);
    return destination;
  };
}
