'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import {
  getTenantEnabledModules,
  getTenantPermissions,
  isTenantContextForOrganization,
} from '@/lib/access/tenant-navigation';
import { createNotificationTapHandler, type NotificationTapContext } from '@/lib/native-notification-tap';
import { rememberPendingNotificationDestination } from '@/lib/pending-notification-destination';
import { isProtectedShellReady } from '@/lib/protected-shell-state';

type NotificationTap = { notification?: { data?: Record<string, unknown> } };
type ListenerHandle = { remove: () => void | Promise<void> };
type NativePushNotifications = {
  addListener(event: 'pushNotificationActionPerformed', callback: (action: NotificationTap) => void): Promise<ListenerHandle>;
};
type WindowWithCapacitor = Window & typeof globalThis & {
  Capacitor?: { isNativePlatform?: () => boolean };
};

function isNativeApp() {
  return typeof window !== 'undefined'
    && (window as WindowWithCapacitor).Capacitor?.isNativePlatform?.() === true;
}

/**
 * Listens for taps on notifications of the installed app. It is mounted above
 * sign-in and organization selection: a tap that opens the app arrives before
 * the main screen exists, and must not be lost on the way.
 */
export function NativeNotificationTapBridge() {
  const { user, activeOrganization, tenantContext } = useAuth();
  const router = useRouter();
  const userId = user?.id ?? null;
  const activeOrganizationId = activeOrganization.organizationId ?? null;
  const hasCurrentTenantContext = isTenantContextForOrganization(activeOrganizationId, tenantContext);
  const tenantPermissions = hasCurrentTenantContext && tenantContext ? getTenantPermissions(tenantContext) : [];
  const canViewWhatsApp = Boolean(
    hasCurrentTenantContext
      && tenantContext
      && getTenantEnabledModules(tenantContext).includes('whatsapp')
      && (tenantPermissions.includes('*') || tenantPermissions.includes('whatsapp_view')),
  );
  const contextRef = useRef<Omit<NotificationTapContext, 'shellReady'>>({ userId, activeOrganizationId, canViewWhatsApp });

  useLayoutEffect(() => {
    contextRef.current = { userId, activeOrganizationId, canViewWhatsApp };
  }, [activeOrganizationId, canViewWhatsApp, userId]);

  useEffect(() => {
    if (!isNativeApp()) return;

    let removed = false;
    let handle: ListenerHandle | null = null;
    const handleTap = createNotificationTapHandler({
      now: () => Date.now(),
      getContext: () => ({ ...contextRef.current, shellReady: isProtectedShellReady() }),
      remember: (path, owner) => { rememberPendingNotificationDestination(path, owner); },
      navigate: (path) => router.push(path),
    });

    void (async () => {
      try {
        const { PushNotifications } = await import('@capacitor/push-notifications');
        const created = await (PushNotifications as NativePushNotifications).addListener(
          'pushNotificationActionPerformed',
          // A tap already delivered is honored even if this listener is being
          // replaced: the handler opens the same tap only once.
          (action) => { handleTap(action?.notification?.data ?? {}); },
        );
        if (removed) await Promise.resolve(created.remove());
        else handle = created;
      } catch (error) {
        console.error('[Push] Não foi possível ouvir o toque na notificação:', error);
      }
    })();

    return () => {
      removed = true;
      void Promise.resolve(handle?.remove()).catch(() => undefined);
    };
  }, [router]);

  return null;
}
