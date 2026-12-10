import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { getLeadSearchCriteria, saveLeadSearchCriteria, type LeadSearchCriteria } from '@/lib/api/lead-search-criteria';

/** What the lead is looking for, as saved in the new-lead form or in the card. */
export function useLeadSearchCriteria(leadId: string | null | undefined, options: { enabled?: boolean } = {}) {
  const { activeOrganization, user } = useAuth();
  const organizationId = activeOrganization.organizationId;
  return useQuery({
    queryKey: ['lead-search-criteria', organizationId, user?.id, leadId],
    queryFn: ({ signal }) => getLeadSearchCriteria(organizationId as string, leadId as string, signal),
    enabled: (options.enabled ?? true) && Boolean(organizationId && user?.id && leadId),
    staleTime: 30_000,
    // An API older than this setting answers 404: the card then works as before, as a filter only.
    retry: false,
  });
}

export function useSaveLeadSearchCriteria(leadId: string | null | undefined) {
  const { activeOrganization, user } = useAuth();
  const organizationId = activeOrganization.organizationId;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (criteria: LeadSearchCriteria) => {
      if (!organizationId || !leadId) throw new Error('Lead indisponível.');
      return saveLeadSearchCriteria(organizationId, leadId, criteria);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(['lead-search-criteria', organizationId, user?.id, leadId], saved);
    },
  });
}
