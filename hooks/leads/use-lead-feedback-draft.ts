'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createUUID } from '@/lib/client-id';
import type { LeadFeedbackCommand, LeadFeedbackKind } from '@/lib/validation/lead-feedback';

// Lives in the existing access-scoped QueryClient, never in browser storage.
export function useLeadFeedbackDraft(organizationId: string | null, leadId: string | null, actorId?: string | null) {
  const client = useQueryClient();
  const { data: draft } = useQuery({
    queryKey: ['lead-feedback-draft', organizationId, leadId],
    queryFn: () => '',
    initialData: '',
    enabled: false,
    gcTime: 30 * 60 * 1000,
  });
  // Keep the type with the current actor's draft so reopening after a lost ACK
  // retries the same command, including the type recorded by the server.
  const kindKey = ['lead-feedback-kind', organizationId, actorId, leadId] as const;
  const { data: kind } = useQuery<LeadFeedbackKind>({
    queryKey: kindKey, queryFn: () => 'note',
    initialData: 'note', enabled: false, gcTime: 30 * 60 * 1000,
  });
  const commandKey = ['lead-feedback-command', organizationId, actorId, leadId] as const;
  useQuery<LeadFeedbackCommand | null>({ queryKey: commandKey, queryFn: () => null,
    initialData: null, enabled: false, gcTime: 30 * 60 * 1000 });

  const getSubmission = (submitted: string): LeadFeedbackCommand => {
    if (!organizationId || !leadId || !actorId) throw new Error('Confirme seu acesso antes de registrar o feedback.');
    const content = submitted.trim();
    const selectedKind = client.getQueryData<LeadFeedbackKind>(kindKey) ?? 'note';
    const pending = client.getQueryData<LeadFeedbackCommand | null>(commandKey);
    if (pending?.content === content && (pending.kind ?? 'note') === selectedKind) return pending;
    const next: LeadFeedbackCommand = { commandId: createUUID(), content };
    if (selectedKind !== 'note') next.kind = selectedKind;
    client.setQueryData(commandKey, next);
    return next;
  };

  const updateDraft = useCallback((value: string) => {
    if (!organizationId || !leadId) return;
    client.setQueryData(['lead-feedback-draft', organizationId, leadId], value);
  }, [client, organizationId, leadId]);

  const updateKind = useCallback((value: LeadFeedbackKind) => {
    if (!organizationId || !actorId || !leadId) return;
    client.setQueryData(['lead-feedback-kind', organizationId, actorId, leadId], value);
  }, [client, organizationId, actorId, leadId]);

  const acknowledgeSavedDraft = useCallback((submitted: string, commandId?: string) => {
    const key = ['lead-feedback-draft', organizationId, leadId];
    const savedKindKey = ['lead-feedback-kind', organizationId, actorId, leadId];
    const receiptKey = ['lead-feedback-command', organizationId, actorId, leadId];
    const pending = client.getQueryData<LeadFeedbackCommand | null>(receiptKey);
    const selectedKind = client.getQueryData<LeadFeedbackKind>(savedKindKey) ?? 'note';
    const matchesCommand = Boolean(commandId && pending?.commandId === commandId);
    // A completed request must not erase text or a type changed after submission.
    if (client.getQueryData<string>(key) === submitted
      && (!commandId || (matchesCommand && (pending?.kind ?? 'note') === selectedKind))) {
      client.setQueryData(key, '');
      client.setQueryData(savedKindKey, 'note');
    }
    if (matchesCommand) {
      client.setQueryData(receiptKey, null);
    }
  }, [client, organizationId, leadId, actorId]);

  return { draft, updateDraft, kind, updateKind, acknowledgeSavedDraft, getSubmission };
}
