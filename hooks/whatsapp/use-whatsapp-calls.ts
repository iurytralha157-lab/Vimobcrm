"use client";

import { useQuery } from "@tanstack/react-query";
import { whatsappCallsAPI, type WhatsAppCallScope } from "@/lib/api/whatsapp-calls";

export function whatsAppCallQueryScope(scope: WhatsAppCallScope | null) {
  return ["whatsapp-calls", scope?.organizationId, scope?.expectedUserId, scope?.expectedSessionId] as const;
}

export function useSessionWhatsAppCalls(sessionId: string | null, scope: WhatsAppCallScope | null, enabled: boolean) {
  return useQuery({
    queryKey: [...whatsAppCallQueryScope(scope), "session", sessionId],
    queryFn: ({ signal }) => {
      if (!sessionId || !scope) throw new Error("Sessão da ligação indisponível");
      return whatsappCallsAPI.listForSession(sessionId, scope, signal);
    },
    enabled: Boolean(enabled && sessionId && scope),
    staleTime: 1_500,
    refetchInterval: enabled ? 3_000 : false,
    refetchIntervalInBackground: false,
    retry: false,
  });
}
