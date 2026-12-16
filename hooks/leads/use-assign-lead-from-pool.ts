'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { toast } from 'sonner';
import { leadsAPI } from '@/lib/api/leads';
import { VimobAPIError } from '@/lib/api/vimob-client';
import { canAssignFromLeadPool, type QueuePoolLead } from '@/lib/queue-pool';
import { applyScopedLeadStatusPatch, invalidateScopedLeadStatus } from '@/lib/pipeline-status-cache';
import { useLeadRequestScope, type LeadRequestOperation } from '@/hooks/leads/use-lead-request-scope';
import { notifyLeadRealtimeChange } from '@/contexts/LeadRealtimeBus';
import type { Lead } from '@/hooks/use-leads';

type Variables = { lead: QueuePoolLead & { updated_at?: string | null }; userId: string; userName?: string | null };
type Context = { operation: LeadRequestOperation };

/**
 * An administrator hands a lead that is waiting in the unassigned pool to a
 * person. The server checks again that the lead is still there and that the
 * actor may do it.
 */
export function useAssignLeadFromPool() {
  const client = useQueryClient();
  const scope = useLeadRequestScope();
  const contexts = useRef(new WeakMap<Variables, Context>());
  return useMutation<Lead, Error, Variables, Context>({
    mutationKey: ['lead-pool-assign'], retry: false,
    onMutate: (variables) => {
      const operation = scope.bind(variables);
      if (variables.lead.organization_id !== operation.organizationId || !canAssignFromLeadPool(variables.lead) || !variables.lead.updated_at) {
        throw new Error('Este lead não está mais no bolsão. Atualize os dados.');
      }
      const context = { operation };
      contexts.current.set(variables, context);
      return context;
    },
    mutationFn: async (variables) => {
      const context = contexts.current.get(variables);
      if (!context || !context.operation.isCurrent()) throw new Error('Seu acesso mudou. Abra o lead novamente.');
      const result = await leadsAPI.assignLead(variables.lead.id, variables.userId, context.operation.organizationId,
        context.operation.intent, variables.lead.updated_at ?? undefined);
      if (!result.data || result.data.id !== variables.lead.id || result.data.assigned_user_id !== variables.userId) {
        throw new Error('Não foi possível confirmar o novo responsável. Atualize os dados.');
      }
      return result.data as Lead;
    },
    onSuccess: (lead, variables, context) => {
      if (context.operation.canReconcileCapturedAccess()) invalidateScopedLeadStatus(client, context.operation.organizationId, variables.lead.id, true);
      if (!context.operation.isCurrent()) return;
      applyScopedLeadStatusPatch(client, context.operation.organizationId, variables.lead.id, lead, { authoritative: true });
      void client.invalidateQueries({ queryKey: ['lead-history-v2', variables.lead.id] });
      notifyLeadRealtimeChange({ organizationId: context.operation.organizationId, leadId: variables.lead.id, reason: 'lead.assigned' });
      toast.success(variables.userName ? `Lead passado para ${variables.userName}.` : 'Lead passado para o novo responsável.');
    },
    onError: (error, variables, context) => {
      const operation = context?.operation ?? scope.contextFor(variables);
      if (!operation?.isCurrent()) return;
      invalidateScopedLeadStatus(client, operation.organizationId, variables.lead.id, true);
      if (error instanceof VimobAPIError && error.status === 409) toast.info('O lead mudou ou saiu do bolsão. Os dados estão sendo atualizados.');
      else if (error instanceof VimobAPIError && (error.status === 0 || error.status === 408 || error.status >= 500)) toast.warning('Não foi possível confirmar o resultado. Confira o responsável antes de tentar de novo.');
      else toast.error(error.message);
    },
    onSettled: (_lead, _error, variables) => { scope.release(variables); },
  });
}
