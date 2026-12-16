'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createUUID } from '@/lib/client-id';
import type { LeadFeedbackCommand, LeadFeedbackKind } from '@/lib/validation/lead-feedback';
import type { LeadFeedbackMention, LeadFeedbackPendingAttachment } from '@/lib/lead-feedback-extras';

type SubmissionExtras = { attachmentIds?: string[]; mentions?: string[] };
const NO_ATTACHMENTS: LeadFeedbackPendingAttachment[] = [];
const NO_MENTIONS: LeadFeedbackMention[] = [];
const sameSet = (left: readonly string[] | undefined, right: readonly string[] | undefined) => {
  const a = [...(left ?? [])].sort(), b = [...(right ?? [])].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
};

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

  // Files recorded or chosen for the feedback and the colleagues picked with "@"
  // stay with the draft of this person, in memory only, like the text.
  const attachmentsKey = ['lead-feedback-attachments', organizationId, actorId, leadId] as const;
  const { data: attachments } = useQuery<LeadFeedbackPendingAttachment[]>({ queryKey: attachmentsKey, queryFn: () => NO_ATTACHMENTS,
    initialData: NO_ATTACHMENTS, enabled: false, gcTime: 30 * 60 * 1000 });
  const mentionsKey = ['lead-feedback-mentions', organizationId, actorId, leadId] as const;
  const { data: mentions } = useQuery<LeadFeedbackMention[]>({ queryKey: mentionsKey, queryFn: () => NO_MENTIONS,
    initialData: NO_MENTIONS, enabled: false, gcTime: 30 * 60 * 1000 });

  const getSubmission = (submitted: string, extras: SubmissionExtras = {}): LeadFeedbackCommand => {
    if (!organizationId || !leadId || !actorId) throw new Error('Confirme seu acesso antes de registrar o feedback.');
    const content = submitted.trim();
    const selectedKind = client.getQueryData<LeadFeedbackKind>(kindKey) ?? 'note';
    const pending = client.getQueryData<LeadFeedbackCommand | null>(commandKey);
    // The same words, type, files and mentions are the same command: a retry never repeats the feedback.
    if (pending?.content === content && (pending.kind ?? 'note') === selectedKind
      && sameSet(pending.attachmentIds, extras.attachmentIds) && sameSet(pending.mentions, extras.mentions)) return pending;
    const next: LeadFeedbackCommand = { commandId: createUUID(), content };
    if (selectedKind !== 'note') next.kind = selectedKind;
    if (extras.attachmentIds?.length) next.attachmentIds = [...extras.attachmentIds];
    if (extras.mentions?.length) next.mentions = [...extras.mentions];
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

  const updateAttachments = useCallback((change: (current: LeadFeedbackPendingAttachment[]) => LeadFeedbackPendingAttachment[]) => {
    if (!organizationId || !actorId || !leadId) return;
    client.setQueryData<LeadFeedbackPendingAttachment[]>(['lead-feedback-attachments', organizationId, actorId, leadId],
      (current) => change(current ?? NO_ATTACHMENTS));
  }, [client, organizationId, actorId, leadId]);

  const updateMentions = useCallback((change: (current: LeadFeedbackMention[]) => LeadFeedbackMention[]) => {
    if (!organizationId || !actorId || !leadId) return;
    client.setQueryData<LeadFeedbackMention[]>(['lead-feedback-mentions', organizationId, actorId, leadId],
      (current) => change(current ?? NO_MENTIONS));
  }, [client, organizationId, actorId, leadId]);

  const acknowledgeSavedDraft = useCallback((submitted: string, commandId?: string, submittedAttachmentKeys: readonly string[] = []) => {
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
      client.setQueryData(['lead-feedback-mentions', organizationId, actorId, leadId], NO_MENTIONS);
    }
    // The files that went with the saved feedback leave the draft; one added meanwhile stays.
    if ((!commandId || matchesCommand) && submittedAttachmentKeys.length > 0) {
      client.setQueryData<LeadFeedbackPendingAttachment[]>(['lead-feedback-attachments', organizationId, actorId, leadId],
        (current) => (current ?? NO_ATTACHMENTS).filter((attachment) => !submittedAttachmentKeys.includes(attachment.key)));
    }
    if (matchesCommand) {
      client.setQueryData(receiptKey, null);
    }
  }, [client, organizationId, leadId, actorId]);

  return { draft, updateDraft, kind, updateKind, acknowledgeSavedDraft, getSubmission,
    attachments: attachments ?? NO_ATTACHMENTS, updateAttachments, mentions: mentions ?? NO_MENTIONS, updateMentions };
}
