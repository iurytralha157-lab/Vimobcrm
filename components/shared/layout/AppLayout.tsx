import { ReactNode, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { AppSidebar } from './AppSidebar';
import { AppHeader } from './AppHeader';
import { MobileBottomNav } from './MobileBottomNav';
import { useIsMobile } from '@/hooks/use-mobile';
import { FloatingChat } from '@/components/features/chat/FloatingChat';
import { FloatingChatButton } from '@/components/features/chat/FloatingChatButton';
import { OnlineUsersPanel } from '@/components/features/presence';
import { WhatsAppRealtimeBus } from '@/contexts/WhatsAppRealtimeBus';
import { LeadRealtimeBus } from '@/contexts/LeadRealtimeBus';
import { WebPushPrompt } from '@/components/features/pwa/WebPushPrompt';
import { SetupGuideDialog, SetupGuideTour } from '@/components/features/setup-guide';
import { usePushNotifications } from '@/hooks/use-push-notifications';
import { usePhoneReminder } from '@/hooks/use-phone-reminder';
import { useWhatsAppSound } from '@/hooks/use-whatsapp-sound';
import { useAuditFeed } from '@/hooks/use-audit-feed';
import { useSystemSettings } from '@/hooks/use-system-settings';
import { useOrganizationModules } from '@/hooks/use-organization-modules';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { useAuth } from '@/contexts/AuthContext';
import { VimobLoader } from '@/components/shared/loading';
import { AccessValidationNotice } from './AccessValidationNotice';
import { Wrench } from 'lucide-react';
import { canManageOrganization } from '@/lib/access/organization';
import { DEFAULT_AUTHENTICATED_ROUTE } from '@/config/constants';
import { hasValidatedProtectedAppAccess } from '@/lib/auth/active-organization';
import { SUPER_ADMIN_HOME_ROUTE, shouldRedirectToSuperAdminHome } from '@/lib/auth/post-login-destination';
import { notificationsAPI } from '@/lib/api/notifications';
import {
  NOTIFICATION_ID_PARAM,
  NOTIFICATION_ORGANIZATION_PARAM,
  notificationLinkId,
} from '@/lib/notification-link';
import {
  clearPendingNotificationDestination,
  markPendingNotificationDestinationRetried,
  nextPendingNotificationStep,
  readPendingNotificationDestination,
} from '@/lib/pending-notification-destination';
import { setProtectedShellReady } from '@/lib/protected-shell-state';

const NOTIFICATION_CENTER_ROUTE = '/notifications';

const INITIAL_SIDEBAR_BOOT_FALLBACK_MS = 1400;
let hasCompletedInitialAppShellBoot = false;

interface AppLayoutProps {
  children: ReactNode;
  title?: string;
  belowHeader?: ReactNode;
  disableMainScroll?: boolean;
  borderless?: boolean;
}

function MaintenanceBanner() {
  const { data: settings } = useSystemSettings();
  const { activeOrganization, tenantContext, isSuperAdmin, userOrganizations } = useAuth();

  const activeOrganizationId = activeOrganization.organizationId;
  const activeMemberRole = userOrganizations.find((org) => org.organization_id === activeOrganizationId)?.member_role;
  const fallbackMemberRole = tenantContext && tenantContext.organizationId === activeOrganizationId
    ? tenantContext.memberRole
    : undefined;
  const isAdmin = canManageOrganization({ isSuperAdmin, memberRole: activeMemberRole || fallbackMemberRole });

  if (!settings?.maintenance_mode || isAdmin) return null;

  const message = settings.maintenance_message || 'O sistema está em manutenção. Por favor, aguarde.';

  return (
    <div className="flex w-full flex-shrink-0 items-center justify-center gap-3 bg-amber-500 px-4 py-2.5 text-white shadow-none">
      <Wrench className="h-4 w-4 shrink-0" />
      <span className="text-sm font-medium text-center">{message}</span>
    </div>
  );
}

function AppLayoutContent({ children, title, belowHeader, disableMainScroll = false, borderless = false }: AppLayoutProps) {
  const isMobile = useIsMobile();

  // Initialize native push notifications (only in Capacitor)
  usePushNotifications();

  // Daily reminder for users without phone number
  usePhoneReminder();
  useWhatsAppSound();
  useAuditFeed();

  return (
    <div className={cn("app-shell h-screen flex flex-col w-full overflow-hidden pt-[env(safe-area-inset-top)]", borderless && "app-layout-borderless")}>
      {/* Maintenance Banner — non-dismissible, shown before header */}
      <MaintenanceBanner />

      {/* Body: sidebar + content */}
      <div className="flex min-w-0 flex-1 overflow-hidden">
        {/* Desktop sidebar fixa */}
        {!isMobile && (
          <div className="hidden flex-shrink-0 md:block">
            <AppSidebar />
          </div>
        )}

        {/* Main content area */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Header com título e ações */}
          <AppHeader title={title} />

          {belowHeader}

          {/* Conteúdo da página */}
          <main data-main-scroll={disableMainScroll ? "locked" : "scroll"} className={cn(
            "app-main-content min-h-0 min-w-0 flex-1",
            disableMainScroll ? "overflow-hidden relative px-5 md:px-6 pt-2 md:pt-3" : "overflow-y-auto overflow-x-hidden px-5 md:px-6 pt-2 md:pt-3"
          )}>
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Navigation */}
      {isMobile && <MobileBottomNav />}

      {/* Presença da equipe, chat do WhatsApp e barramentos realtime */}
      <LeadRealtimeBus />
      <WhatsAppRealtimeBus />
      <OnlineUsersPanel />
      <FloatingChatButton />
      <FloatingChat />

      <WebPushPrompt />
      <SetupGuideDialog />
      <SetupGuideTour />
    </div>
  );
}

export function AppLayout({ children, title, belowHeader, disableMainScroll = false, borderless = false }: AppLayoutProps) {
  const {
    activeOrganization,
    organization,
    user,
    isSuperAdmin,
    impersonating,
    loading,
    authInitialized,
    organizationsLoaded,
    organizationsError,
    isInitializingOrg,
    profile,
    tenantContext,
    userOrganizations,
    switchOrganization,
  } = useAuth();
  const { isLoading: modulesLoading } = useOrganizationModules();
  const { isLoading: permissionsLoading } = useUserPermissions();
  const [initialShellReady, setInitialShellReady] = useState(hasCompletedInitialAppShellBoot);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const linkedOrganizationId = searchParams.get(NOTIFICATION_ORGANIZATION_PARAM);
  const linkedNotificationId = notificationLinkId(searchParams.get(NOTIFICATION_ID_PARAM));
  const readNotificationRef = useRef<string | null>(null);
  const linkedSwitchRef = useRef<string | null>(null);
  const searchQuery = searchParams.toString();
  const activeOrganizationId = activeOrganization.organizationId;
  const userId = user?.id ?? null;
  const canOpenLinkedOrganization = Boolean(linkedOrganizationId && userOrganizations.some((item) => (
    item.organization_id === linkedOrganizationId && item.is_active
  )));
  const isResolvingLinkedOrganization = Boolean(
    linkedOrganizationId
      && organizationsLoaded
      && activeOrganizationId !== linkedOrganizationId,
  );
  const allowRender = hasValidatedProtectedAppAccess({
    userId: user?.id ?? null,
    authInitialized,
    authLoading: loading,
    organizationsLoaded,
    organizationsError,
    isInitializingOrganization: isInitializingOrg,
    activeOrganization,
    organizationId: organization?.id ?? null,
    tenantOrganizationId: tenantContext?.organizationId ?? null,
    isSuperAdmin,
    isImpersonating: Boolean(impersonating),
    hasProfile: Boolean(profile),
  });
  const redirectToSuperAdminHome = allowRender && shouldRedirectToSuperAdminHome({
    pathname,
    isSuperAdmin,
    isImpersonating: Boolean(impersonating),
    hasActiveOrganization: activeOrganization.status === 'ready',
  });
  const hasSidebarTenantContext = Boolean(
    isSuperAdmin ||
      impersonating ||
      (activeOrganizationId && tenantContext?.organizationId === activeOrganizationId),
  );
  const sidebarBootReady =
    allowRender &&
    hasSidebarTenantContext &&
    !modulesLoading &&
    !permissionsLoading;

  useEffect(() => {
    if (!linkedOrganizationId) {
      linkedSwitchRef.current = null;
      return;
    }
    if (
      !organizationsLoaded
      || loading
      || isInitializingOrg
      || activeOrganizationId === linkedOrganizationId
    ) {
      return;
    }

    // One attempt per link. The switch itself changes the session state this
    // effect depends on, so a failure must neither be swallowed by the re-run
    // nor start another attempt: the person would stay on the loader forever.
    if (linkedSwitchRef.current === linkedOrganizationId) return;
    linkedSwitchRef.current = linkedOrganizationId;

    // The link names an organization this person cannot open (left it, or it
    // was deactivated). Say so and stay in the notification center instead of
    // dropping the person on the home page without a reason.
    if (!canOpenLinkedOrganization) {
      clearPendingNotificationDestination();
      toast.error('Você não faz mais parte da organização que enviou este aviso.');
      router.replace(NOTIFICATION_CENTER_ROUTE);
      return;
    }

    void switchOrganization(linkedOrganizationId).catch(() => {
      if (linkedSwitchRef.current !== linkedOrganizationId) return;
      clearPendingNotificationDestination();
      toast.error('Não foi possível abrir a organização deste aviso. Tente de novo.');
      router.replace(NOTIFICATION_CENTER_ROUTE);
    });
  }, [
    activeOrganizationId,
    canOpenLinkedOrganization,
    isInitializingOrg,
    linkedOrganizationId,
    loading,
    organizationsLoaded,
    router,
    switchOrganization,
  ]);

  useEffect(() => {
    if (allowRender || loading || !authInitialized || !organizationsLoaded || isInitializingOrg) return;
    // The link already says which organization to open and this person can
    // open it: the effect above is switching, so there is nothing to ask.
    if (canOpenLinkedOrganization && activeOrganizationId !== linkedOrganizationId) return;

    const currentPath = linkedOrganizationId && !canOpenLinkedOrganization
      // A link to an organization this person cannot open is not worth
      // returning to after the selection.
      ? NOTIFICATION_CENTER_ROUTE
      : pathname
        ? `${pathname}${searchQuery ? `?${searchQuery}` : ''}`
        : DEFAULT_AUTHENTICATED_ROUTE;
    // A tapped notification outlives this detour: selection returns to it.
    const redirectTo = readPendingNotificationDestination(userId)?.path ?? currentPath;
    const params = new URLSearchParams({ redirectTo });
    router.replace(`/select-organization?${params.toString()}`);
  }, [
    activeOrganizationId,
    allowRender,
    authInitialized,
    canOpenLinkedOrganization,
    isInitializingOrg,
    linkedOrganizationId,
    loading,
    organizationsLoaded,
    pathname,
    router,
    userId,
    // A screen may rewrite its query while access is lost. Redirect again so
    // that its navigation cannot strand the user on this loader.
    searchQuery,
  ]);

  useEffect(() => {
    if (redirectToSuperAdminHome) router.replace(SUPER_ADMIN_HOME_ROUTE);
  }, [redirectToSuperAdminHome, router]);

  const shellReady = allowRender && !isResolvingLinkedOrganization && !redirectToSuperAdminHome;

  useEffect(() => {
    setProtectedShellReady(shellReady);
    return () => setProtectedShellReady(false);
  }, [shellReady]);

  // The notification link did its job once its organization is open: mark the
  // notice as read and drop the parameters, so that a later manual change of
  // organization on this page is not undone by a stale link.
  useEffect(() => {
    if (!shellReady || (!linkedOrganizationId && !linkedNotificationId)) return;
    if (linkedOrganizationId && linkedOrganizationId !== activeOrganizationId) return;

    if (linkedNotificationId && readNotificationRef.current !== linkedNotificationId) {
      readNotificationRef.current = linkedNotificationId;
      void notificationsAPI.markRead(linkedNotificationId).then(() => {
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['unread-notifications-count'] });
      }).catch(() => undefined);
    }

    const params = new URLSearchParams(searchQuery);
    params.delete(NOTIFICATION_ORGANIZATION_PARAM);
    params.delete(NOTIFICATION_ID_PARAM);
    const query = params.toString();
    router.replace(`${pathname}${query ? `?${query}` : ''}`, { scroll: false });
  }, [
    activeOrganizationId,
    linkedNotificationId,
    linkedOrganizationId,
    pathname,
    queryClient,
    router,
    searchQuery,
    shellReady,
  ]);

  // A notification tapped while the app was still signing in or choosing the
  // organization: go to its destination now, once.
  useEffect(() => {
    if (!shellReady) return;
    const step = nextPendingNotificationStep(readPendingNotificationDestination(userId), pathname);
    if (step.kind === 'none') return;
    if (step.kind === 'navigate') {
      markPendingNotificationDestinationRetried(userId);
      router.replace(step.path);
      return;
    }
    clearPendingNotificationDestination();
  }, [pathname, router, shellReady, userId]);

  useEffect(() => {
    if (initialShellReady || !allowRender) return;

    if (sidebarBootReady) {
      const readyTimer = window.setTimeout(() => {
        hasCompletedInitialAppShellBoot = true;
        setInitialShellReady(true);
      }, 0);
      return () => window.clearTimeout(readyTimer);
    }

    const fallbackTimer = window.setTimeout(() => {
      hasCompletedInitialAppShellBoot = true;
      setInitialShellReady(true);
    }, INITIAL_SIDEBAR_BOOT_FALLBACK_MS);

    return () => window.clearTimeout(fallbackTimer);
  }, [allowRender, initialShellReady, sidebarBootReady]);

  if (!allowRender || isResolvingLinkedOrganization || redirectToSuperAdminHome) {
    return (
      <div className="h-screen flex items-center justify-center bg-background">
        <VimobLoader size="lg" label="Carregando ambiente..." />
      </div>
    );
  }

  if (!initialShellReady) {
    return (
      <div className="h-screen flex items-center justify-center bg-background">
        <VimobLoader size="lg" label="Preparando menu..." />
      </div>
    );
  }

  return (
    <>
      <AccessValidationNotice />
      <AppLayoutContent title={title} belowHeader={belowHeader} disableMainScroll={disableMainScroll} borderless={borderless}>
        {children}
      </AppLayoutContent>
    </>
  );
}
