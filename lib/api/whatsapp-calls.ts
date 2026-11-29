import { vimobAPIRequest } from "@/lib/api/vimob-client";
import {
  whatsappCallListResponseSchema,
  whatsappCallMediaTicketSchema,
  whatsappCallRecordingResponseSchema,
  whatsappCallResponseSchema,
  whatsappCallStartSchema,
  type WhatsAppCallStart,
} from "@/lib/validation/whatsapp-calls";

export type WhatsAppCallScope = {
  organizationId: string;
  expectedUserId: string;
  expectedSessionId: string;
};

const segment = (value: string) => encodeURIComponent(value);
const loopbackHosts = new Set(["localhost", "127.0.0.1"]);

function requireRecordingDestination(value: string | null) {
  if (!value) return;
  const url = new URL(value);
  if (!url.username && !url.password) {
    if (url.protocol === "https:") return;
    const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (url.protocol === "http:" && typeof window !== "undefined" && window.location.protocol === "http:"
      && loopbackHosts.has(window.location.hostname) && loopbackHosts.has(url.hostname)
      && projectUrl && new URL(projectUrl).origin === url.origin
      && url.pathname.startsWith("/storage/v1/object/sign/whatsapp-call-recordings/")) return;
  }
  throw new Error("Endereço de gravação inválido");
}

export const whatsappCallsAPI = {
  async listHistory(scope: WhatsAppCallScope, before?: { at: string; id: string }, signal?: AbortSignal) {
    const response = await vimobAPIRequest<unknown>("/v1/whatsapp/calls", {
      ...scope,
      signal,
      query: { limit: 50, before_at: before?.at, before_id: before?.id },
    });
    return whatsappCallListResponseSchema.parse(response).data;
  },

  async listActive(scope: WhatsAppCallScope, signal?: AbortSignal) {
    const response = await vimobAPIRequest<unknown>("/v1/whatsapp/calls/active", { ...scope, signal });
    return whatsappCallListResponseSchema.parse(response).data;
  },

  async listForSession(sessionId: string, scope: WhatsAppCallScope, signal?: AbortSignal) {
    const response = await vimobAPIRequest<unknown>(
      `/v1/whatsapp/sessions/${segment(sessionId)}/calls`,
      { ...scope, signal, query: { limit: 50 } },
    );
    return whatsappCallListResponseSchema.parse(response).data;
  },

  async start(conversationId: string, input: WhatsAppCallStart, scope: WhatsAppCallScope) {
    const response = await vimobAPIRequest<unknown>(
      `/v1/whatsapp/conversations/${segment(conversationId)}/calls`,
      { ...scope, method: "POST", body: whatsappCallStartSchema.parse(input), retry: false },
    );
    return whatsappCallResponseSchema.parse(response).data;
  },

  async command(callId: string, action: "accept" | "reject" | "end", scope: WhatsAppCallScope) {
    const response = await vimobAPIRequest<unknown>(
      `/v1/whatsapp/calls/${segment(callId)}/${action}`,
      { ...scope, method: "POST", body: {}, retry: false },
    );
    return whatsappCallResponseSchema.parse(response).data;
  },

  async mediaTicket(callId: string, scope: WhatsAppCallScope, signal: AbortSignal) {
    const response = await vimobAPIRequest<unknown>(
      `/v1/whatsapp/calls/${segment(callId)}/media-ticket`,
      { ...scope, signal, method: "POST", body: {}, retry: false, skipTelemetry: true },
    );
    return whatsappCallMediaTicketSchema.parse(response);
  },

  async recordingURLs(callId: string, scope: WhatsAppCallScope, signal?: AbortSignal) {
    const response = await vimobAPIRequest<unknown>(
      `/v1/whatsapp/calls/${segment(callId)}/recording`,
      { ...scope, signal, skipTelemetry: true },
    );
    const recording = whatsappCallRecordingResponseSchema.parse(response).data;
    requireRecordingDestination(recording.incoming_url);
    requireRecordingDestination(recording.outgoing_url);
    return recording;
  },
};
