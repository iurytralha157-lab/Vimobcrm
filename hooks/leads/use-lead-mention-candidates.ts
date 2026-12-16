'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { leadFeedbackAPI } from '@/lib/api/lead-feedback';
import { getGlobalSignOutSessionId } from '@/lib/auth/global-sign-out';

/**
 * Colleagues who can open the lead and so can be mentioned in its feedback.
 * Read only when the person starts a mention, and again after a minute: who
 * can see a lead changes with transfers and teams.
 */
export function useLeadMentionCandidates(leadId: string | null, enabled: boolean) {
  const { activeOrganization, user, session } = useAuth();
  const organizationId = activeOrganization.organizationId || null;
  const userId = user?.id || null;
  const sessionId = getGlobalSignOutSessionId(session);
  return useQuery({
    queryKey: ['lead-mention-candidates', organizationId, userId, leadId],
    enabled: Boolean(enabled && leadId && organizationId && userId && sessionId),
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: false,
    queryFn: ({ signal }) => {
      if (!leadId || !organizationId || !userId) throw new Error('Confirme seu acesso antes de mencionar alguém.');
      return leadFeedbackAPI.mentionCandidates(leadId, organizationId, { expectedUserId: userId, expectedSessionId: sessionId, signal });
    },
  });
}
