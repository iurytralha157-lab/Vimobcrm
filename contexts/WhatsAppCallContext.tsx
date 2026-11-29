"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WhatsAppCallDialog } from "@/components/features/whatsapp/calls/WhatsAppCallDialog";
import { WhatsAppCallHistoryDialog } from "@/components/features/whatsapp/calls/WhatsAppCallHistoryDialog";
import { WhatsAppRecordingDialog } from "@/components/features/whatsapp/calls/WhatsAppRecordingDialog";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganizationModules } from "@/hooks/use-organization-modules";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { useWhatsAppSessions } from "@/hooks/use-whatsapp-sessions";
import { useSessionWhatsAppCalls, whatsAppCallQueryScope } from "@/hooks/whatsapp/use-whatsapp-calls";
import { useWhatsAppCallAudio } from "@/hooks/whatsapp/use-whatsapp-call-audio";
import { getGlobalSignOutSessionId } from "@/lib/auth/global-sign-out";
import { whatsappCallsAPI, type WhatsAppCallScope } from "@/lib/api/whatsapp-calls";
import { isLocalReadOnlyMode } from "@/lib/local-read-only";
import { isWhatsAppCallSessionEnabled } from "@/lib/whatsapp-call-capabilities";
import { isWhatsAppCallMediaConfigured } from "@/lib/whatsapp-call-media-destination";
import type { WhatsAppCall, WhatsAppCallStart } from "@/lib/validation/whatsapp-calls";

const stateRank: Record<WhatsAppCall["state"], number> = {
  incoming: 0,
  outgoing: 0,
  ringing: 1,
  active: 2,
  end_pending: 3,
  reject_pending: 3,
  outcome_unknown: 4,
  rejected: 5,
  ended: 5,
  failed: 5,
};

type OutboundCall = WhatsAppCallStart & { conversationId: string; contactName: string };
type CallAction = "accept" | "reject" | "end";
type CallContext = {
  canUseSession: (sessionId: string) => boolean;
  canViewHistory: boolean;
  openForConversation: (draft: OutboundCall) => void;
  openHistory: () => void;
  openRecording: (callId: string) => void;
};

const disabledContext: CallContext = {
  canUseSession: () => false,
  canViewHistory: false,
  openForConversation: () => undefined,
  openHistory: () => undefined,
  openRecording: () => undefined,
};

const WhatsAppCallContext = createContext(disabledContext);

export function useWhatsAppCallContext() {
  return useContext(WhatsAppCallContext);
}

function isTerminal(call: WhatsAppCall | null) {
  return call !== null && stateRank[call.state] === 5;
}

function mergeCallSnapshot(current: WhatsAppCall, snapshot: WhatsAppCall) {
  const preferred = stateRank[snapshot.state] >= stateRank[current.state] ? snapshot : current;
  const answeredAt = preferred.answered_at ?? current.answered_at ?? snapshot.answered_at;
  return preferred.answered_at === answeredAt ? preferred : { ...preferred, answered_at: answeredAt };
}

function isCallAudioAvailable(call: WhatsAppCall) {
  return call.state === "active"
    || (call.direction === "outgoing" && call.state === "ringing" && call.answered_at !== null);
}

function formatCallError(cause: unknown) {
  return cause instanceof Error && cause.message ? cause.message : "Não foi possível executar a ação da ligação.";
}

export function WhatsAppCallProvider({ children }: { children: ReactNode }) {
  const { activeOrganization, profile, session, user } = useAuth();
  const organizationId = activeOrganization.organizationId;
  const userId = user?.id;
  const authSessionId = getGlobalSignOutSessionId(session);
  const enabled = Boolean(isWhatsAppCallMediaConfigured() && organizationId && userId
    && profile?.id === userId && profile?.organization_id === organizationId && authSessionId && !isLocalReadOnlyMode());
  if (!enabled || !organizationId || !userId || !authSessionId) return children;

  const scope = { organizationId, expectedUserId: userId, expectedSessionId: authSessionId };
  return (
    <ScopedWhatsAppCallProvider key={JSON.stringify(whatsAppCallQueryScope(scope))} scope={scope}>
      {children}
    </ScopedWhatsAppCallProvider>
  );
}

function ScopedWhatsAppCallProvider({ children, scope }: { children: ReactNode; scope: WhatsAppCallScope }) {
  const { organizationId, expectedUserId: userId } = scope;
  const queryClient = useQueryClient();
  const { hasPermission } = useUserPermissions();
  const { hasModule } = useOrganizationModules();
  const hasWhatsApp = hasModule("whatsapp");
  const canOperate = hasWhatsApp && hasPermission("whatsapp_operate");
  const canView = hasWhatsApp && (hasPermission("whatsapp_view") || canOperate);
  const sessions = useWhatsAppSessions({ enabled: canView, live: true });
  const featureSessions = useMemo(() => sessions.data?.filter((entry) =>
    entry.organization_id === organizationId && isWhatsAppCallSessionEnabled(entry, userId)) ?? [],
  [organizationId, sessions.data, userId]);
  const enabledSessionIds = useMemo(() => new Set(featureSessions
    .filter((entry) => entry.status === "connected")
    .map((entry) => entry.id)), [featureSessions]);
  const canUseSession = useCallback((sessionId: string) =>
    canOperate && !sessions.isError && enabledSessionIds.has(sessionId), [canOperate, enabledSessionIds, sessions.isError]);
  const canViewHistory = canView && !sessions.isError && featureSessions.length > 0;

  const { connect: connectAudio, stop: stopAudio, status: audioStatus, error: audioError } = useWhatsAppCallAudio();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [recordingCallId, setRecordingCallId] = useState<string | null>(null);
  const [draft, setDraft] = useState<OutboundCall | null>(null);
  const [selectedCall, setSelectedCall] = useState<WhatsAppCall | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const lifetimeRef = useRef(0);
  const ignoredCallIds = useRef(new Set<string>());
  const autoConnectCallId = useRef<string | null>(null);

  useEffect(() => () => { lifetimeRef.current += 1; }, []);

  const queryScope = whatsAppCallQueryScope(scope);
  const activeQuery = useQuery({
    queryKey: [...queryScope, "active"],
    queryFn: ({ signal }) => whatsappCallsAPI.listActive(scope, signal),
    enabled: canOperate && !sessions.isError && enabledSessionIds.size > 0,
    refetchInterval: 3_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 1_500,
    retry: false,
  });
  const selectedCallId = selectedCall?.id;
  const callSessionId = selectedCall?.session_id ?? null;
  const mayControlSession = Boolean(callSessionId && canUseSession(callSessionId));
  const sessionCalls = useSessionWhatsAppCalls(
    callSessionId, scope, Boolean(mayControlSession && selectedCall && (!isTerminal(selectedCall) || dialogOpen)),
  ).data;

  const activeCalls = useMemo(() => (activeQuery.data ?? []).filter((call) =>
    call.organization_id === organizationId && canUseSession(call.session_id)),
  [activeQuery.data, organizationId, canUseSession]);

  useEffect(() => {
    if (!selectedCallId || !mayControlSession) return;
    const fromSession = sessionCalls?.find((call) => call.id === selectedCallId && call.organization_id === organizationId);
    const fromActive = activeCalls.find((call) => call.id === selectedCallId);
    if (!fromActive && !fromSession) return;

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setSelectedCall((current) => {
        if (current?.id !== selectedCallId) return current;
        const latest = fromActive ? mergeCallSnapshot(current, fromActive) : current;
        return fromSession ? mergeCallSnapshot(latest, fromSession) : latest;
      });
    });
    return () => { cancelled = true; };
  }, [activeCalls, mayControlSession, organizationId, selectedCallId, sessionCalls]);

  useEffect(() => {
    if (!selectedCall || !isCallAudioAvailable(selectedCall) || selectedCall.operator_user_id !== userId || !mayControlSession) {
      stopAudio();
      return;
    }
    if (autoConnectCallId.current !== selectedCall.id) return;
    autoConnectCallId.current = null;
    void connectAudio(selectedCall.id, scope).catch(() => undefined);
  }, [connectAudio, mayControlSession, scope, selectedCall, stopAudio, userId]);

  useEffect(() => {
    if ((selectedCall && !isTerminal(selectedCall)) || draft || busyRef.current) return;
    const incoming = activeCalls.find((call) => !ignoredCallIds.current.has(call.id)
      && call.direction === "incoming" && (call.state === "incoming" || call.state === "ringing")
      && (call.operator_user_id === null || call.operator_user_id === userId));
    const resumed = activeCalls.find((call) => !ignoredCallIds.current.has(call.id)
      && call.operator_user_id === userId && (call.state === "outgoing" || call.state === "ringing" || call.state === "active"));
    const call = incoming ?? resumed;
    if (!call) return;

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || busyRef.current) return;
      ignoredCallIds.current.add(call.id);
      setSelectedCall(call);
      setActionError(null);
      setDialogOpen(true);
    });
    return () => { cancelled = true; };
  }, [activeCalls, draft, selectedCall, userId]);

  const runAction = async (operation: (isCurrent: () => boolean) => Promise<void>) => {
    if (busyRef.current) return;
    const lifetime = lifetimeRef.current;
    const isCurrent = () => lifetime === lifetimeRef.current;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      await operation(isCurrent);
    } catch (cause) {
      if (isCurrent()) setActionError(formatCallError(cause));
    } finally {
      if (isCurrent()) {
        busyRef.current = false;
        setBusy(false);
        void queryClient.invalidateQueries({ queryKey: queryScope });
      }
    }
  };

  const openForConversation = (nextDraft: OutboundCall) => {
    if (!canUseSession(nextDraft.expectedSessionId)) return;
    if (!busyRef.current && (!selectedCall || isTerminal(selectedCall))) {
      setSelectedCall(null);
      setDraft(nextDraft);
      setActionError(null);
    }
    setDialogOpen(true);
  };

  const start = () => {
    if (!draft || !canUseSession(draft.expectedSessionId)) return;
    void runAction(async (isCurrent) => {
      const call = await whatsappCallsAPI.start(draft.conversationId, draft, scope);
      if (!isCurrent()) return;
      if (call.organization_id !== organizationId || call.session_id !== draft.expectedSessionId
        || call.conversation_id !== draft.conversationId || call.lead_id !== draft.expectedLeadId || call.operator_user_id !== userId) {
        throw new Error("A chamada não corresponde a esta conversa.");
      }
      autoConnectCallId.current = call.id;
      setSelectedCall(call);
    });
  };

  const command = (action: CallAction) => {
    if (!selectedCall || !mayControlSession) return;
    const call = selectedCall;
    const incoming = call.direction === "incoming" && (call.state === "incoming" || call.state === "ringing");
    if (action === "end") {
      if (call.operator_user_id !== userId || isTerminal(call) || incoming) return;
    } else if (!incoming || call.operator_user_id !== null && call.operator_user_id !== userId) {
      return;
    }
    void runAction(async (isCurrent) => {
      const updated = await whatsappCallsAPI.command(call.id, action, scope);
      if (!isCurrent()) return;
      if (updated.id !== call.id || updated.organization_id !== organizationId || updated.session_id !== call.session_id) {
        throw new Error("A resposta não corresponde a esta chamada.");
      }
      if (action === "accept") {
        if (updated.operator_user_id !== userId) throw new Error("Outro operador assumiu a ligação.");
        autoConnectCallId.current = updated.id;
      }
      setSelectedCall((current) => current?.id === updated.id ? mergeCallSnapshot(current, updated) : updated);
    });
  };

  const reconnect = () => {
    if (selectedCall && isCallAudioAvailable(selectedCall) && mayControlSession && selectedCall.operator_user_id === userId) {
      void connectAudio(selectedCall.id, scope).catch(() => undefined);
    }
  };

  const closeDialog = (open: boolean) => {
    setDialogOpen(open);
    if (open || busyRef.current) return;
    if (selectedCall?.state === "outcome_unknown") {
      ignoredCallIds.current.add(selectedCall.id);
      autoConnectCallId.current = null;
      stopAudio();
      setSelectedCall(null);
    }
    if (!selectedCall || isTerminal(selectedCall) || selectedCall.state === "outcome_unknown") setDraft(null);
  };

  const openRecording = (callId: string) => {
    if (canViewHistory) setRecordingCallId(callId);
  };

  const draftEnabled = Boolean(draft && canUseSession(draft.expectedSessionId));
  const currentCall = mayControlSession && !isTerminal(selectedCall) ? selectedCall : null;
  const lastCall = mayControlSession && isTerminal(selectedCall) ? selectedCall : null;
  const contactName = draft?.conversationId === selectedCall?.conversation_id || !selectedCall
    ? draft?.contactName ?? "Contato"
    : selectedCall.remote_jid.split("@")[0] || "Contato";
  const context = { canUseSession, canViewHistory, openForConversation, openHistory: () => setHistoryOpen(true), openRecording };

  return (
    <WhatsAppCallContext.Provider value={context}>
      {children}
      {!dialogOpen && currentCall && (
        <Button type="button" variant="outline" className="fixed bottom-5 right-5 z-[60] shadow-lg" onClick={() => setDialogOpen(true)}>
          <Phone className="mr-2 h-4 w-4" aria-hidden="true" /> Ligação pelo WhatsApp
        </Button>
      )}
      <WhatsAppCallDialog
        open={dialogOpen && Boolean(currentCall || lastCall || draftEnabled)}
        onOpenChange={closeDialog}
        contactName={contactName}
        call={currentCall}
        lastCall={lastCall}
        busy={busy}
        canStart={draftEnabled && !lastCall}
        audioStatus={audioStatus}
        audioError={actionError || audioError}
        canControlCall={Boolean(currentCall && currentCall.operator_user_id === userId)}
        canConnectAudio={Boolean(currentCall && currentCall.operator_user_id === userId && isCallAudioAvailable(currentCall))}
        canAnswerCall={Boolean(currentCall && (currentCall.operator_user_id === null || currentCall.operator_user_id === userId))}
        onStart={start}
        onAccept={() => command("accept")}
        onReject={() => command("reject")}
        onEnd={() => command("end")}
        onDismissUnknown={() => closeDialog(false)}
        onReconnectAudio={reconnect}
        onPlayRecording={openRecording}
      />
      <WhatsAppCallHistoryDialog scope={scope} open={canViewHistory && historyOpen} onOpenChange={setHistoryOpen}
        onPlayRecording={openRecording} />
      <WhatsAppRecordingDialog scope={scope} callId={canViewHistory ? recordingCallId : null}
        onOpenChange={(open) => { if (!open) setRecordingCallId(null); }} />
    </WhatsAppCallContext.Provider>
  );
}
