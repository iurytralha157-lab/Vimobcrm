import { z } from "zod";

const whatsappCallStateSchema = z.enum([
  "incoming",
  "outgoing",
  "ringing",
  "active",
  "end_pending",
  "reject_pending",
  "outcome_unknown",
  "rejected",
  "ended",
  "failed",
]);

export const whatsappCallIdSchema = z.string().uuid();

const whatsappCallSchema = z.object({
  id: whatsappCallIdSchema,
  organization_id: z.string().uuid(),
  session_id: z.string().uuid(),
  conversation_id: z.string().uuid().nullable(),
  lead_id: z.string().uuid().nullable(),
  operator_user_id: z.string().uuid().nullable(),
  provider_call_id: z.string().min(1),
  remote_jid: z.string().min(1),
  direction: z.enum(["incoming", "outgoing"]),
  state: whatsappCallStateSchema,
  offered_at: z.string().nullable(),
  answered_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  recording_status: z.string(),
  created_at: z.string(),
});

export const whatsappCallStartSchema = z.object({
  expectedSessionId: z.string().uuid(),
  expectedLeadId: z.string().uuid().nullable(),
  expectedRemoteJid: z.string().min(1).max(255),
});

export type WhatsAppCallStart = z.infer<typeof whatsappCallStartSchema>;

export const whatsappCallResponseSchema = z.object({ data: whatsappCallSchema });
export const whatsappCallListResponseSchema = z.object({ data: z.array(whatsappCallSchema) });
export const whatsappCallMediaTicketSchema = z.object({
  url: z.string().url().refine((url) => url.startsWith("wss://") || url.startsWith("ws://")),
  expires_at: z.string(),
});

const recordingURL = z.string().url().nullable();

export const whatsappCallRecordingResponseSchema = z.object({
  data: z.object({
    incoming_url: recordingURL,
    outgoing_url: recordingURL,
    expires_at: z.string(),
  }),
});

export type WhatsAppCall = z.infer<typeof whatsappCallSchema>;
