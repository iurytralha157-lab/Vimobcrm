import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import {
  getLeadCustomFieldValues,
  listLeadCustomFieldDefinitions,
  saveLeadCustomFieldValues,
  type LeadCustomFieldValues,
} from '@/lib/api/lead-custom-fields';

/** Custom lead fields of the active organization. Empty when the account has none. */
export function useLeadCustomFieldDefinitions(options: { enabled?: boolean } = {}) {
  const { activeOrganization, user } = useAuth();
  const organizationId = activeOrganization.organizationId;
  return useQuery({
    queryKey: ['lead-custom-field-definitions', organizationId, user?.id],
    queryFn: ({ signal }) => listLeadCustomFieldDefinitions(organizationId as string, signal),
    enabled: (options.enabled ?? true) && Boolean(organizationId && user?.id),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export function useLeadCustomFieldValues(leadId: string | null | undefined, options: { enabled?: boolean } = {}) {
  const { activeOrganization, user } = useAuth();
  const organizationId = activeOrganization.organizationId;
  return useQuery({
    queryKey: ['lead-custom-field-values', organizationId, user?.id, leadId],
    queryFn: ({ signal }) => getLeadCustomFieldValues(organizationId as string, leadId as string, signal),
    enabled: (options.enabled ?? true) && Boolean(organizationId && user?.id && leadId),
    staleTime: 30_000,
  });
}

export function useSaveLeadCustomFieldValues(leadId: string | null | undefined) {
  const { activeOrganization, user } = useAuth();
  const organizationId = activeOrganization.organizationId;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: LeadCustomFieldValues) => {
      if (!organizationId || !leadId) throw new Error('Lead indisponível.');
      return saveLeadCustomFieldValues(organizationId, leadId, values);
    },
    onSuccess: (values) => {
      queryClient.setQueryData(['lead-custom-field-values', organizationId, user?.id, leadId], values);
    },
  });
}

const NO_DATE_FIELDS: { key: string; label: string }[] = [];

/** Date custom fields of the account, for the "Campos personalizados" filter. */
export function useLeadCustomDateFields(options: { enabled?: boolean } = {}) {
  const definitions = useLeadCustomFieldDefinitions(options);
  const fields = useMemo(
    () => definitions.data?.filter((definition) => definition.type === 'date').map(({ key, label }) => ({ key, label })) ?? NO_DATE_FIELDS,
    [definitions.data],
  );
  return { fields, isLoading: definitions.isLoading };
}
