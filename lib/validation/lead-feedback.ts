import { z } from 'zod';
import { apiEnvelopeSchema, timestampSchema, uuidSchema } from '@/lib/validation/common';

export const leadFeedbackKindSchema = z.enum(['note', 'call', 'message']);

/** What the API accepts with one feedback. */
export const LEAD_FEEDBACK_MAX_ATTACHMENTS = 6;
export const LEAD_FEEDBACK_MAX_MENTIONS = 10;

export const leadFeedbackCommandSchema = z.object({
  commandId: uuidSchema,
  content: z.string().trim().refine(value => Array.from(value).length <= 2000,
    'Use até 2.000 caracteres no feedback.'),
  kind: leadFeedbackKindSchema.optional(),
  /** Lead attachments (recorded audio, images) already uploaded that belong to this feedback. */
  attachmentIds: z.array(uuidSchema).min(1).max(LEAD_FEEDBACK_MAX_ATTACHMENTS).optional(),
  /** Colleagues named in the text; each one is warned and must be able to open the lead. */
  mentions: z.array(uuidSchema).min(1).max(LEAD_FEEDBACK_MAX_MENTIONS).optional(),
}).strict().refine(command => command.content.length > 0 || (command.attachmentIds?.length ?? 0) > 0,
  'Escreva o feedback ou anexe um áudio ou uma imagem.');

export const leadMentionCandidateSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  avatar_url: z.string().nullable(),
});
export const leadMentionCandidatesResponseSchema = apiEnvelopeSchema(z.array(leadMentionCandidateSchema));

export const leadFeedbackReceiptSchema = z.object({
  commandId: uuidSchema,
  leadId: uuidSchema,
  activityId: uuidSchema,
  recordedAt: timestampSchema,
});

export const leadFeedbackResponseSchema = apiEnvelopeSchema(leadFeedbackReceiptSchema);
export type LeadFeedbackKind = z.infer<typeof leadFeedbackKindSchema>;
export type LeadFeedbackCommand = z.infer<typeof leadFeedbackCommandSchema>;
export type LeadFeedbackReceipt = z.infer<typeof leadFeedbackReceiptSchema>;
export type LeadMentionCandidate = z.infer<typeof leadMentionCandidateSchema>;
