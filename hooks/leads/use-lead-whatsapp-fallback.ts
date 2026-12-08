'use client';

import { useAuth } from '@/contexts/AuthContext';
import { useAccessibleSessions } from '@/hooks/use-accessible-sessions';
import { useOrganizationModules } from '@/hooks/use-organization-modules';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { resolveLeadWhatsAppFallback } from '@/lib/lead-whatsapp-fallback';
import { isLocalReadOnlyMode } from '@/lib/local-read-only';
import { normalizePhoneToE164 } from '@/lib/phone-utils';

export function useLeadWhatsAppFallback(phone: string | null | undefined, enabled: boolean) {
  const { activeOrganization, profile } = useAuth();
  const { hasModule, isLoading: modulesLoading } = useOrganizationModules();
  const { hasPermission, isLoading: permissionsLoading } = useUserPermissions();
  const canContact = enabled && Boolean(normalizePhoneToE164(phone))
    && activeOrganization.status === 'ready'
    && Boolean(profile?.id && profile.organization_id === activeOrganization.organizationId)
    && !modulesLoading && !permissionsLoading && hasModule('whatsapp')
    && hasPermission('whatsapp_view') && hasPermission('whatsapp_operate') && !isLocalReadOnlyMode();
  const sessions = useAccessibleSessions({ enabled: canContact, live: true, retry: false });
  const verified = sessions.isSuccess && sessions.isFetchedAfterMount
    && sessions.fetchStatus === 'idle' && !sessions.isPlaceholderData;

  return resolveLeadWhatsAppFallback(phone, canContact, verified, sessions.data);
}
