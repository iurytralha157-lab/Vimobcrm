"use client";

/**
 * IA do atendimento: the AI control center in the integration pop-up standard (Modelo 2).
 * Same data and actions as before (operation switch, WhatsApp connections, agents, routing rules,
 * test run and logs); every control saves through the existing AI endpoints.
 */

import { useMemo, useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";

import {
  B,
  B_P,
  B_SM,
  Badge,
  Field,
  IN,
  LBL,
  ROW,
  SELECT,
  SS,
  Section,
  Seg,
  Svg,
  TEXTAREA,
  Toggle,
  ToggleRow,
  grid,
  useConfirm,
} from "@/components/shared/settings-ui/settings-ui";
import { IntegrationDialogShell } from "@/components/features/integrations/integration-dialog/IntegrationDialogShell";
import { INTEGRATION_ICONS } from "@/components/features/integrations/integration-dialog/integration-icons";
import { useToast } from "@/hooks/use-toast";
import {
  useAIOrganizationAgents,
  useAIRoutingRules,
  useAISettings,
  useCreateAIOrganizationAgent,
  useCreateAIRoutingRule,
  useDeleteAIOrganizationAgent,
  useDeleteAIRoutingRule,
  useAIEvents,
  useUpdateAIOrganizationAgent,
  useUpdateAIRoutingRule,
  useUpdateAISettings,
} from "@/hooks/use-ai-control-center";
import { useAIMetrics } from "@/hooks/use-ai-metrics";
import { useOrganizationModules } from "@/hooks/use-organization-modules";
import { useToggleAIAutoReplySession, useWhatsAppSessions, type WhatsAppSession } from "@/hooks/use-whatsapp-sessions";
import { useAuth } from "@/contexts/AuthContext";
import {
  aiAPI,
  DEFAULT_AI_AGENT_CONFIG,
  type AIAgent,
  type AIAgentConfig,
  type AIAgentInput,
  type AIEvent,
  type AIMetricPoint,
  type AIRoutingConditions,
  type AIRoutingRule,
  type AIRoutingRuleInput,
} from "@/lib/api/ai";
import { cn } from "@/lib/utils";

type SessionSettings = {
  ai_auto_reply_enabled?: boolean;
  ai_auto_reply_agent_id?: string;
  ai_follow_up_enabled?: boolean;
  ai_follow_up_interval_days?: number;
  ai_follow_up_template?: string;
};

type AgentDraft = {
  id?: string;
  name: string;
  description: string;
  status: AIAgent["status"];
  type: string;
  prompt: string;
  model: string;
  temperature: number;
  allowedTools: string;
  handoffTargets: string;
  routingKeywords: string;
};

type RuleDraft = {
  id?: string;
  name: string;
  agentId: string;
  priority: number;
  isEnabled: boolean;
  action: AIRoutingRule["action"];
  sessionId: string;
  source: string;
  pipelineName: string;
  messageContains: string;
};

const followUpIntervals = [
  { label: "1 dia", value: 1 },
  { label: "3 dias", value: 3 },
  { label: "7 dias", value: 7 },
];

const followUpTemplates = [
  { key: "soft", label: "Leve", text: "Retoma sem pressão e pergunta se ainda faz sentido continuar." },
  { key: "property", label: "Imóvel", text: "Usa interesse do lead para sugerir opções ou detalhes relevantes." },
  { key: "visit", label: "Visita", text: "Conduz para agendamento quando o lead demonstrou interesse claro." },
];

const agentTypeOptions = [
  { value: "triage", label: "Triagem" },
  { value: "mcmv", label: "MCMV" },
  { value: "high_value", label: "Alto padrão" },
  { value: "launch", label: "Lançamentos" },
  { value: "rent", label: "Locação" },
  { value: "custom", label: "Personalizado" },
];

function emptyAgentDraft(): AgentDraft {
  return {
    name: "",
    description: "",
    status: "active",
    type: "custom",
    prompt: "",
    model: "gpt-4.1-mini",
    temperature: 0.3,
    allowedTools: "getLeadContext, searchProperties, classifyLeadIntent",
    handoffTargets: "",
    routingKeywords: "",
  };
}

function emptyRuleDraft(agentId = ""): RuleDraft {
  return {
    name: "",
    agentId,
    priority: 100,
    isEnabled: true,
    action: "route_to_agent",
    sessionId: "any",
    source: "",
    pipelineName: "",
    messageContains: "",
  };
}

function getSessionSettings(session?: WhatsAppSession | null): SessionSettings {
  const value = session?.advanced_settings;
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as SessionSettings;
}

function formatSessionName(session: WhatsAppSession) {
  return session.display_name || session.profile_name || session.phone_number || "Conexão WhatsApp";
}

function normalizePhone(value?: string | null) {
  if (!value) return "Número não informado";
  return value.replace(/:.*$/, "");
}

type AITab = "overview" | "connections" | "agents" | "routing" | "test" | "logs";

const AI_TABS: ReadonlyArray<{ id: AITab; label: string; tourId?: string }> = [
  { id: "overview", label: "Visão geral" },
  { id: "connections", label: "Conexões", tourId: "ai-tab-connections" },
  { id: "agents", label: "Agentes", tourId: "ai-tab-agents" },
  { id: "routing", label: "Roteamento", tourId: "ai-tab-routing" },
  { id: "test", label: "Teste", tourId: "ai-tab-test" },
  { id: "logs", label: "Registros" },
];

const AI_ICONS = {
  bot: <Svg><path d="M5 9a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM12 3v4M9 13h.01M15 13h.01M2 12v3M22 12v3" /></Svg>,
  route: <Svg><path d="M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 15V9a4 4 0 0 1 4-4h6M18 9v6a4 4 0 0 1-4 4H8" /></Svg>,
  test: <Svg><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3M7.5 14h9" /></Svg>,
  activity: <Svg><path d="M3 12h4l3-8 4 16 3-8h4" /></Svg>,
  sliders: <Svg><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4" /></Svg>,
  trash: <Svg size={14}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Svg>,
  plus: <Svg size={14}><path d="M12 5v14M5 12h14" /></Svg>,
} as const;

export function AIAssistantIntegrationDialog({ open, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const { activeOrganization, isSuperAdmin } = useAuth();
  const organizationId = activeOrganization.organizationId;
  const { toast } = useToast();
  const { hasModule } = useOrganizationModules();
  const { data: sessions = [], isLoading: sessionsLoading, isError: sessionsFailed, refetch: refetchSessions } = useWhatsAppSessions();
  const { data: metrics, isLoading: metricsLoading } = useAIMetrics();
  const { data: settings, isLoading: settingsLoading, isError: settingsFailed, refetch: refetchSettings } = useAISettings();
  const { data: agents = [], isLoading: agentsLoading, isError: agentsFailed, refetch: refetchAgents } = useAIOrganizationAgents();
  const { data: rules = [], isLoading: rulesLoading, isError: rulesFailed, refetch: refetchRules } = useAIRoutingRules();
  const { data: events = [], isLoading: eventsLoading, isError: eventsFailed, refetch: refetchEvents } = useAIEvents();
  const updateSettings = useUpdateAISettings();
  const createAgent = useCreateAIOrganizationAgent();
  const updateAgent = useUpdateAIOrganizationAgent();
  const deleteAgent = useDeleteAIOrganizationAgent();
  const createRule = useCreateAIRoutingRule();
  const updateRule = useUpdateAIRoutingRule();
  const deleteRule = useDeleteAIRoutingRule();
  const toggleAI = useToggleAIAutoReplySession();
  const confirm = useConfirm();
  const aiModuleEnabled = hasModule("ai_agent");

  const connectedSessions = useMemo(
    () => sessions.filter((session) => session.status === "connected" && session.is_active !== false),
    [sessions],
  );
  const activeSessions = useMemo(
    () => connectedSessions.filter((session) => getSessionSettings(session).ai_auto_reply_enabled),
    [connectedSessions],
  );

  const [tab, setTab] = useState<AITab>("overview");
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const selectedSession = connectedSessions.find((session) => session.id === selectedSessionId) || activeSessions[0] || connectedSessions[0];
  const selectedSettings = getSessionSettings(selectedSession);

  const [triagePrompt, setTriagePrompt] = useState("");
  const [triagePromptTouched, setTriagePromptTouched] = useState(false);
  const [agentDraft, setAgentDraft] = useState<AgentDraft>(() => emptyAgentDraft());
  const [ruleDraft, setRuleDraft] = useState<RuleDraft>(() => emptyRuleDraft());
  const [testMessage, setTestMessage] = useState("Oi, tenho interesse em um lançamento na planta. Pode me ajudar?");
  const [testAgentId, setTestAgentId] = useState("auto");
  const [testSessionId, setTestSessionId] = useState("none");
  const [limitDraft, setLimitDraft] = useState({ maxAgents: "", maxSessions: "", monthlyTokenLimit: "" });

  const effectiveTriagePrompt = triagePromptTouched ? triagePrompt : settings?.triagePrompt || "";
  const effectiveRuleAgentId = ruleDraft.agentId || agents[0]?.id || "";

  const testRun = useMutation({
    mutationFn: () =>
      aiAPI.run(
        {
          message: testMessage,
          agentId: testAgentId === "auto" ? undefined : testAgentId,
          sessionId: testSessionId === "none" ? undefined : testSessionId,
        },
        organizationId,
      ),
    onError: (error: Error) => {
      toast({ title: "Teste da IA falhou", description: error.message, variant: "destructive" });
    },
  });

  const updateSession = (session: WhatsAppSession, patch: Partial<SessionSettings>) => {
    const sessionSettings = getSessionSettings(session);
    toggleAI.mutate({
      sessionId: session.id,
      enabled: patch.ai_auto_reply_enabled ?? !!sessionSettings.ai_auto_reply_enabled,
      agentId: patch.ai_auto_reply_agent_id ?? sessionSettings.ai_auto_reply_agent_id,
      followUpEnabled: patch.ai_follow_up_enabled ?? sessionSettings.ai_follow_up_enabled,
      followUpIntervalDays: patch.ai_follow_up_interval_days ?? sessionSettings.ai_follow_up_interval_days ?? 3,
      followUpTemplate: patch.ai_follow_up_template ?? sessionSettings.ai_follow_up_template ?? "soft",
    });
  };

  const canCreateAgent = !!settings && settings.agentCount < settings.maxAgents;
  const operationalEnabled = !!settings?.isEnabled && aiModuleEnabled;
  const activeSessionLimitReached = !!settings && activeSessions.length >= settings.maxSessions;
  const triageDirty = triagePromptTouched && triagePrompt !== (settings?.triagePrompt || "");

  const saveTriagePrompt = () => {
    updateSettings.mutate({ triagePrompt: effectiveTriagePrompt }, { onSuccess: () => setTriagePromptTouched(false) });
  };

  const saveLimits = () => {
    if (!settings) return;
    updateSettings.mutate({
      maxAgents: Number(limitDraft.maxAgents || settings.maxAgents),
      maxSessions: Number(limitDraft.maxSessions || settings.maxSessions),
      monthlyTokenLimit: Number(limitDraft.monthlyTokenLimit || settings.monthlyTokenLimit),
    });
  };

  const saveAgent = () => {
    const input = buildAgentInput(agentDraft);
    if (!input.name || !input.config.prompt) {
      toast({ title: "Agente incompleto", description: "Informe nome e prompt antes de salvar.", variant: "destructive" });
      return;
    }
    if (agentDraft.id) {
      updateAgent.mutate({ id: agentDraft.id, input });
      return;
    }
    createAgent.mutate(input, {
      onSuccess: () => setAgentDraft(emptyAgentDraft()),
    });
  };

  const saveRule = () => {
    const input = buildRuleInput({ ...ruleDraft, agentId: effectiveRuleAgentId });
    if (!input.name || !input.agentId) {
      toast({ title: "Regra incompleta", description: "Escolha nome e agente da regra.", variant: "destructive" });
      return;
    }
    if (ruleDraft.id) {
      updateRule.mutate({ id: ruleDraft.id, input });
      return;
    }
    createRule.mutate(input, {
      onSuccess: () => setRuleDraft(emptyRuleDraft(agents[0]?.id || "")),
    });
  };

  const askDeleteAgent = (agent: AIAgent) =>
    confirm.ask({
      title: "Excluir agente?",
      text: `“${agent.name}” será removido da configuração da IA. Esta ação não pode ser desfeita.`,
      action: "Excluir",
      run: () =>
        deleteAgent.mutate(agent.id, {
          onSuccess: () => {
            if (agentDraft.id === agent.id) setAgentDraft(emptyAgentDraft());
          },
        }),
    });

  const askDeleteRule = (rule: AIRoutingRule) =>
    confirm.ask({
      title: "Excluir regra?",
      text: `“${rule.name}” será removida do roteamento da IA. Esta ação não pode ser desfeita.`,
      action: "Excluir",
      run: () =>
        deleteRule.mutate(rule.id, {
          onSuccess: () => {
            if (ruleDraft.id === rule.id) setRuleDraft(emptyRuleDraft(agents[0]?.id || ""));
          },
        }),
    });

  const toggleOperation = () => {
    if (settings?.isEnabled) {
      confirm.ask({
        title: "Pausar a operação da IA?",
        text: "A IA deixará de responder em todas as conexões desta organização até ser ativada novamente.",
        action: "Pausar IA",
        run: () => updateSettings.mutate({ isEnabled: false }),
      });
      return;
    }
    updateSettings.mutate({ isEnabled: true });
  };

  const criticalLoadFailed = settingsFailed || sessionsFailed || agentsFailed || rulesFailed;
  const badge = !aiModuleEnabled
    ? { tone: "g" as const, text: "Módulo bloqueado" }
    : settings?.isEnabled
      ? { tone: "ok" as const, text: "Ligada" }
      : { tone: "o" as const, text: "Pausada" };

  const metricValue = (value: number | undefined) => (metricsLoading ? "…" : value === undefined ? "—" : String(value));

  return (
    <IntegrationDialogShell
      open={open}
      onClose={onClose}
      tourId="ai-integration-dialog"
      idPrefix="ai"
      icon={INTEGRATION_ICONS.sparkle}
      title="IA do atendimento"
      subtitle="A IA responde no WhatsApp só nas conexões ligadas, com o agente e as regras definidos aqui."
      size="wide"
      badge={badge}
      headerActions={
        <div className="flex items-center gap-2 max-sm:hidden">
          <span className={SS}>{settings?.isEnabled ? "Operação ligada" : "Operação pausada"}</span>
          <Toggle
            on={!!settings?.isEnabled}
            label="Ativar ou pausar a operação da IA"
            disabled={!aiModuleEnabled || !settings || settingsLoading || settingsFailed || updateSettings.isPending}
            onClick={toggleOperation}
          />
        </div>
      }
      tabs={AI_TABS}
      activeTab={tab}
      onTabChange={(id) => setTab(id as AITab)}
      tabsTourId="ai-tabs"
    >
      <div data-tour="ai-overview" className="flex flex-col gap-[14px]">
        {criticalLoadFailed ? (
          <div className={cn(ROW, "bg-[#fff1ec] dark:bg-[#ff4529]/15")}>
            <span className="min-w-0 flex-1 text-[#b3330f] dark:text-[#ff8a73]">Não foi possível carregar toda a configuração da IA. Nenhuma alteração foi aplicada.</span>
            <button
              type="button"
              className={B_SM}
              onClick={() => void Promise.all([refetchSettings(), refetchSessions(), refetchAgents(), refetchRules()])}
            >
              Tentar novamente
            </button>
          </div>
        ) : null}

        <div data-tour="ai-metrics" style={grid(170)} className="max-[760px]:hidden">
          <Kpi label="Leads recebidos" value={metricValue(metrics?.leadsReceived)} help="últimos 30 dias" />
          <Kpi label="Atendidos pela IA" value={metricValue(metrics?.leadsAttended)} help={`${activeSessions.length} conexão(ões) ligada(s)`} />
          <Kpi label="Follow-up" value={metricValue(metrics?.followUpsActive)} help="retornos programados" />
          <Kpi label="Agentes" value={settings ? `${settings.agentCount}/${settings.maxAgents}` : "—"} help="limite do plano" />
        </div>

        {/* On the phone the header switch is hidden, so the operation switch lives here. */}
        <div className="sm:hidden">
          <ToggleRow
            title="Operação da IA"
            sub={settings?.isEnabled ? "Ligada: responde nas conexões liberadas" : "Pausada para todos os canais"}
            on={!!settings?.isEnabled}
            label="Ativar ou pausar a operação da IA"
            disabled={!aiModuleEnabled || !settings || settingsLoading || settingsFailed || updateSettings.isPending}
            onToggle={toggleOperation}
          />
        </div>

        {tab === "overview" ? (
          <>
            <div style={grid(360, 14)}>
              <Section icon={INTEGRATION_ICONS.chart} title="Atendimento da IA" sub="Últimos 14 dias">
                <AIMetricsChart series={metrics?.series || []} />
              </Section>
              <Section icon={INTEGRATION_ICONS.shield} title="Saúde da operação" sub="O que precisa estar certo para a IA responder">
                <div className="flex flex-col gap-[6px]">
                  <HealthRow label="Módulo de IA" ok={aiModuleEnabled} detail={aiModuleEnabled ? "Liberado para esta organização" : "Bloqueado no plano"} />
                  <HealthRow label="Operação da IA" ok={!!settings?.isEnabled} detail={settings?.isEnabled ? "Pode atender as conexões liberadas" : "Pausada para todos os canais"} />
                  <HealthRow label="WhatsApp ligado à IA" ok={activeSessions.length > 0} detail={`${activeSessions.length}/${settings?.maxSessions ?? 0} conexões atendidas`} />
                  <HealthRow label="Agente de triagem" ok={agents.some((agent) => agent.config.type === "triage" && agent.config.isDefault)} detail="Entrada padrão de qualquer conversa sem regra" />
                </div>
              </Section>
            </div>

            <Section
              icon={AI_ICONS.route}
              title="Prompt da triagem"
              sub="A triagem descobre interesse, urgência e contexto. Quando estiver claro, passa para o agente especialista."
              actions={
                <button type="button" className={cn(B_P, "h-7 text-[11px]", !triageDirty && "bg-[rgba(255,69,41,.5)] dark:bg-[rgba(255,69,41,.5)]")} onClick={saveTriagePrompt} disabled={!settings || settingsFailed || updateSettings.isPending}>
                  {updateSettings.isPending ? "Salvando…" : "Salvar triagem"}
                </button>
              }
            >
              <Field label="Instruções da triagem">
                {(id) => (
                  <textarea
                    id={id}
                    className={TEXTAREA}
                    style={{ height: 150 }}
                    value={effectiveTriagePrompt}
                    placeholder="Defina como a triagem deve descobrir o interesse do lead antes de chamar um especialista."
                    onChange={(event) => {
                      setTriagePromptTouched(true);
                      setTriagePrompt(event.target.value);
                    }}
                  />
                )}
              </Field>
            </Section>

            {isSuperAdmin ? (
              <Section icon={AI_ICONS.sliders} title="Limites do plano" sub="Só o Superadmin vê e altera estes números">
                <div className="grid gap-2.5 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end">
                  <Field label="Agentes">
                    {(id) => <input id={id} className={IN} type="number" min={1} value={limitDraft.maxAgents || settings?.maxAgents || ""} onChange={(event) => setLimitDraft((draft) => ({ ...draft, maxAgents: event.target.value }))} />}
                  </Field>
                  <Field label="Conexões com IA">
                    {(id) => <input id={id} className={IN} type="number" min={0} value={limitDraft.maxSessions || settings?.maxSessions || ""} onChange={(event) => setLimitDraft((draft) => ({ ...draft, maxSessions: event.target.value }))} />}
                  </Field>
                  <Field label="Tokens por mês">
                    {(id) => <input id={id} className={IN} type="number" min={0} value={limitDraft.monthlyTokenLimit || settings?.monthlyTokenLimit || ""} onChange={(event) => setLimitDraft((draft) => ({ ...draft, monthlyTokenLimit: event.target.value }))} />}
                  </Field>
                  <button type="button" className={B_P} onClick={saveLimits} disabled={!settings || updateSettings.isPending}>
                    Salvar limites
                  </button>
                </div>
              </Section>
            ) : null}
          </>
        ) : null}

        {tab === "connections" ? (
          <Section tourId="ai-connections" icon={INTEGRATION_ICONS.plug} title="Conexões que a IA pode atender" sub="Ligue a IA em cada WhatsApp e escolha o agente inicial e o follow-up">
            <div style={grid(320, 14)} className="items-start">
              <div className="flex flex-col gap-[6px]">
                {sessionsLoading ? <p className={SS}>Carregando conexões…</p> : null}
                {!sessionsLoading && !sessionsFailed && connectedSessions.length === 0 ? <p className={SS}>Nenhum WhatsApp conectado para entregar à IA.</p> : null}
                {connectedSessions.map((session) => {
                  const sessionSettings = getSessionSettings(session);
                  const enabled = !!sessionSettings.ai_auto_reply_enabled;
                  const disabledByLimit = !enabled && activeSessionLimitReached;
                  const selected = selectedSession?.id === session.id;
                  return (
                    <div key={session.id} className={cn(ROW, selected && "shadow-[inset_0_0_0_1px_#ff4529]")}>
                      <button type="button" className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left" aria-pressed={selected} onClick={() => setSelectedSessionId(session.id)}>
                        <span className="block truncate text-[12px]">{formatSessionName(session)}</span>
                        <span className={cn(SS, "block")}>
                          {normalizePhone(session.phone_number)} · {enabled ? "Atendendo" : "Parada"}
                          {disabledByLimit ? " · limite de conexões atingido" : ""}
                        </span>
                      </button>
                      <Toggle
                        on={enabled}
                        label={`IA em ${formatSessionName(session)}`}
                        disabled={!operationalEnabled || toggleAI.isPending || disabledByLimit}
                        onClick={() => updateSession(session, { ai_auto_reply_enabled: !enabled })}
                      />
                    </div>
                  );
                })}
                {!operationalEnabled && connectedSessions.length > 0 ? <p className={SS}>Ligue a operação da IA no topo para liberar as conexões.</p> : null}
              </div>

              <div className="flex flex-col gap-2.5 rounded-[6px] bg-white p-[11px] dark:bg-white/[.06]">
                <p className="m-0 text-[12px]">{selectedSession ? formatSessionName(selectedSession) : "Nenhuma conexão escolhida"}</p>
                <Field label="Agente inicial desta conexão">
                  {(id) => (
                    <select
                      id={id}
                      className={cn(SELECT, "bg-[#f4f5f6] dark:bg-white/[.04]")}
                      value={selectedSettings.ai_auto_reply_agent_id || "auto"}
                      disabled={!selectedSession || toggleAI.isPending}
                      onChange={(event) => selectedSession && updateSession(selectedSession, { ai_auto_reply_agent_id: event.target.value === "auto" ? "" : event.target.value })}
                    >
                      <option value="auto">Triagem automática</option>
                      {agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
                    </select>
                  )}
                </Field>
                <FollowUpControls
                  selectedSession={selectedSession}
                  selectedSettings={selectedSettings}
                  pending={toggleAI.isPending}
                  onUpdate={(patch) => selectedSession && updateSession(selectedSession, patch)}
                />
              </div>
            </div>
          </Section>
        ) : null}

        {tab === "agents" ? (
          <div data-tour="ai-agents" style={grid(340, 14)} className="items-start">
            <Section
              icon={AI_ICONS.bot}
              title="Agentes da organização"
              sub={settings ? `${settings.agentCount} de ${settings.maxAgents} agentes usados` : "Carregando limite…"}
              actions={
                <button type="button" className={B_SM} onClick={() => setAgentDraft(emptyAgentDraft())} disabled={!canCreateAgent}>
                  {AI_ICONS.plus}
                  Novo
                </button>
              }
            >
              <div className="flex flex-col gap-[6px]">
                {agentsLoading ? <p className={SS}>Carregando agentes…</p> : null}
                {!agentsLoading && !agentsFailed && agents.length === 0 ? <p className={SS}>Nenhum agente criado ainda.</p> : null}
                {agents.map((agent) => (
                  <AgentListItem key={agent.id} agent={agent} active={agentDraft.id === agent.id} onEdit={() => setAgentDraft(draftFromAgent(agent))} onDelete={() => askDeleteAgent(agent)} />
                ))}
              </div>
            </Section>

            <Section icon={INTEGRATION_ICONS.sparkle} title={agentDraft.id ? "Editar agente" : "Novo agente"} sub="Nome e prompt são obrigatórios">
              <div style={grid(200)}>
                <TextInput label="Nome" required value={agentDraft.name} placeholder="Especialista em lançamentos" onChange={(name) => setAgentDraft((draft) => ({ ...draft, name }))} />
                <SelectInput label="Tipo" value={agentDraft.type} options={agentTypeOptions.map((option) => [option.value, option.label] as const)} onChange={(type) => setAgentDraft((draft) => ({ ...draft, type }))} />
                <SelectInput
                  label="Situação"
                  value={agentDraft.status}
                  options={[["active", "Ativo"], ["paused", "Pausado"], ["draft", "Rascunho"]]}
                  onChange={(status) => setAgentDraft((draft) => ({ ...draft, status: status as AIAgent["status"] }))}
                />
                <TextInput label="Modelo" value={agentDraft.model} onChange={(model) => setAgentDraft((draft) => ({ ...draft, model }))} />
              </div>
              <TextInput label="Descrição" value={agentDraft.description} placeholder="Quando este agente deve assumir" onChange={(description) => setAgentDraft((draft) => ({ ...draft, description }))} />
              <Field label="Prompt do agente" required>
                {(id) => <textarea id={id} className={TEXTAREA} style={{ height: 140 }} value={agentDraft.prompt} onChange={(event) => setAgentDraft((draft) => ({ ...draft, prompt: event.target.value }))} />}
              </Field>
              <div style={grid(160)}>
                <TextInput label="Ferramentas" help="Separadas por vírgula" value={agentDraft.allowedTools} onChange={(allowedTools) => setAgentDraft((draft) => ({ ...draft, allowedTools }))} />
                <TextInput label="Passa para" help="Tipos de agente, por vírgula" value={agentDraft.handoffTargets} placeholder="mcmv, launch" onChange={(handoffTargets) => setAgentDraft((draft) => ({ ...draft, handoffTargets }))} />
                <TextInput label="Palavras-chave" help="Separadas por vírgula" value={agentDraft.routingKeywords} placeholder="planta, obra" onChange={(routingKeywords) => setAgentDraft((draft) => ({ ...draft, routingKeywords }))} />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={B_P} onClick={saveAgent} disabled={createAgent.isPending || updateAgent.isPending || (!agentDraft.id && !canCreateAgent)}>
                  {INTEGRATION_ICONS.check}
                  {createAgent.isPending || updateAgent.isPending ? "Salvando…" : "Salvar agente"}
                </button>
                <button type="button" className={B} onClick={() => setAgentDraft(emptyAgentDraft())}>Limpar</button>
              </div>
            </Section>
          </div>
        ) : null}

        {tab === "routing" ? (
          <div data-tour="ai-routing" style={grid(340, 14)} className="items-start">
            <Section icon={AI_ICONS.route} title="Ordem de roteamento" sub="A regra com menor número de prioridade é testada primeiro">
              <div className="flex flex-col gap-[6px]">
                {rulesLoading ? <p className={SS}>Carregando regras…</p> : null}
                {!rulesLoading && !rulesFailed && rules.length === 0 ? <p className={SS}>Nenhuma regra criada. Sem regra, a conversa cai na triagem padrão.</p> : null}
                {rules.map((rule) => (
                  <RuleListItem key={rule.id} rule={rule} active={ruleDraft.id === rule.id} onEdit={() => setRuleDraft(draftFromRule(rule))} onDelete={() => askDeleteRule(rule)} />
                ))}
              </div>
            </Section>

            <Section icon={INTEGRATION_ICONS.list} title={ruleDraft.id ? "Editar regra" : "Nova regra"} sub="Condições vazias valem para qualquer conversa">
              <div style={grid(200)}>
                <TextInput label="Nome da regra" required value={ruleDraft.name} placeholder="Lançamentos pelo WhatsApp comercial" onChange={(name) => setRuleDraft((draft) => ({ ...draft, name }))} />
                <Field label="Prioridade">
                  {(id) => <input id={id} className={IN} type="number" value={ruleDraft.priority} onChange={(event) => setRuleDraft((draft) => ({ ...draft, priority: Number(event.target.value) || 100 }))} />}
                </Field>
                <SelectInput
                  label="Agente"
                  required
                  value={effectiveRuleAgentId}
                  options={agents.length ? agents.map((agent) => [agent.id, agent.name] as const) : [["", "Crie um agente primeiro"] as const]}
                  onChange={(agentId) => setRuleDraft((draft) => ({ ...draft, agentId }))}
                />
                <SelectInput
                  label="Ação"
                  value={ruleDraft.action}
                  options={[["route_to_agent", "Atender com o agente"], ["handoff_to_agent", "Passar para o agente"], ["require_human", "Chamar um humano"], ["ignore", "Ignorar"]]}
                  onChange={(action) => setRuleDraft((draft) => ({ ...draft, action: action as AIRoutingRule["action"] }))}
                />
                <SelectInput
                  label="Conexão WhatsApp"
                  value={ruleDraft.sessionId}
                  options={[["any", "Qualquer conexão"] as const, ...connectedSessions.map((session) => [session.id, formatSessionName(session)] as const)]}
                  onChange={(sessionId) => setRuleDraft((draft) => ({ ...draft, sessionId }))}
                />
                <TextInput label="Origem" help="Separadas por vírgula" value={ruleDraft.source} placeholder="Meta Ads, WhatsApp, Webhook" onChange={(source) => setRuleDraft((draft) => ({ ...draft, source }))} />
                <TextInput label="Funil" help="Nome do funil, por vírgula" value={ruleDraft.pipelineName} placeholder="Lançamentos" onChange={(pipelineName) => setRuleDraft((draft) => ({ ...draft, pipelineName }))} />
                <TextInput label="Mensagem contém" help="Palavras, por vírgula" value={ruleDraft.messageContains} placeholder="planta, obra, financiamento" onChange={(messageContains) => setRuleDraft((draft) => ({ ...draft, messageContains }))} />
              </div>
              <ToggleRow
                title="Regra ativa"
                sub="Regras pausadas ficam salvas, mas não decidem o atendimento."
                on={ruleDraft.isEnabled}
                onToggle={() => setRuleDraft((draft) => ({ ...draft, isEnabled: !draft.isEnabled }))}
              />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={B_P} onClick={saveRule} disabled={createRule.isPending || updateRule.isPending || agents.length === 0}>
                  {INTEGRATION_ICONS.check}
                  {createRule.isPending || updateRule.isPending ? "Salvando…" : "Salvar regra"}
                </button>
                <button type="button" className={B} onClick={() => setRuleDraft(emptyRuleDraft(agents[0]?.id || ""))}>Limpar</button>
              </div>
            </Section>
          </div>
        ) : null}

        {tab === "test" ? (
          <Section tourId="ai-test" icon={AI_ICONS.test} title="Simular atendimento" sub="Testa a resposta da IA sem mandar nada no WhatsApp">
            <div style={grid(320, 14)} className="items-start">
              <div className="flex flex-col gap-2.5">
                <SelectInput
                  label="Conexão de referência"
                  value={testSessionId}
                  options={[["none", "Sem conexão específica"] as const, ...connectedSessions.map((session) => [session.id, formatSessionName(session)] as const)]}
                  onChange={setTestSessionId}
                />
                <SelectInput
                  label="Agente"
                  value={testAgentId}
                  options={[["auto", "Automático: regras + triagem"] as const, ...agents.map((agent) => [agent.id, agent.name] as const)]}
                  onChange={setTestAgentId}
                />
                <Field label="Mensagem do lead" required>
                  {(id) => <textarea id={id} className={TEXTAREA} style={{ height: 110 }} value={testMessage} onChange={(event) => setTestMessage(event.target.value)} />}
                </Field>
                <button type="button" className={B_P} onClick={() => testRun.mutate()} disabled={testRun.isPending || !testMessage.trim()}>
                  {AI_ICONS.test}
                  {testRun.isPending ? "Testando…" : "Testar resposta"}
                </button>
              </div>

              <div className="flex min-h-[160px] flex-col gap-2.5 rounded-[6px] bg-white p-[11px] dark:bg-white/[.06]">
                {!testRun.data ? <p className={SS}>A resposta do teste aparece aqui. Nada é enviado no WhatsApp.</p> : null}
                {testRun.data ? (
                  <>
                    <div className="flex flex-wrap items-center gap-[6px]">
                      <Badge tone="o">{testRun.data.agent?.name || "Roteamento"}</Badge>
                      <Badge tone="g" dot={false}>{testRun.data.mode}</Badge>
                      {testRun.data.handoff ? (
                        <Badge tone="g" dot={false}>
                          {testRun.data.handoff.fromAgent.name} → {testRun.data.handoff.toAgent.name}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="m-0 whitespace-pre-wrap rounded-[6px] bg-[#f4f5f6] p-[11px] text-[12px] leading-[1.5] dark:bg-white/[.04]">
                      {testRun.data.output || "Regra acionada sem resposta automática."}
                    </p>
                    {testRun.data.toolsUsed?.length ? (
                      <p className={SS}>Ferramentas usadas: {testRun.data.toolsUsed.map((tool) => tool.name).join(", ")}</p>
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>
          </Section>
        ) : null}

        {tab === "logs" ? (
          <Section
            icon={AI_ICONS.activity}
            title="Registros da IA"
            sub="Últimos atendimentos, follow-ups e falhas"
            actions={
              <button type="button" className={B_SM} onClick={() => void refetchEvents()} disabled={eventsLoading}>
                Atualizar
              </button>
            }
          >
            <div className="flex flex-col gap-[6px]">
              {eventsLoading ? <p className={SS}>Carregando registros…</p> : null}
              {eventsFailed ? <p className={SS}>Não foi possível carregar os registros. Use “Atualizar” para tentar de novo.</p> : null}
              {!eventsLoading && !eventsFailed && events.length === 0 ? <p className={SS}>Ainda não há eventos recentes da IA.</p> : null}
              {events.map((event) => <AIEventRow key={event.id} event={event} />)}
            </div>
          </Section>
        ) : null}
      </div>
      {confirm.dialog}
    </IntegrationDialogShell>
  );
}

function Kpi({ label, value, help }: Readonly<{ label: string; value: string; help: string }>) {
  return (
    <div className="flex flex-col gap-1 rounded-[8px] bg-[#f4f5f6] px-[14px] py-3 dark:bg-white/[.04]">
      <p className={LBL}>{label}</p>
      <p className="m-0 text-[15px] font-normal">{value}</p>
      <p className={SS}>{help}</p>
    </div>
  );
}

function TextInput({
  label,
  value,
  onChange,
  placeholder,
  help,
  required,
}: Readonly<{ label: string; value: string; onChange: (value: string) => void; placeholder?: string; help?: string; required?: boolean }>) {
  return (
    <Field label={label} help={help} required={required}>
      {(id) => <input id={id} className={IN} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />}
    </Field>
  );
}

function SelectInput({
  label,
  value,
  options,
  onChange,
  required,
}: Readonly<{ label: string; value: string; options: ReadonlyArray<readonly [string, string]>; onChange: (value: string) => void; required?: boolean }>) {
  return (
    <Field label={label} required={required}>
      {(id) => (
        <select id={id} className={SELECT} value={value} onChange={(event) => onChange(event.target.value)}>
          {options.map(([optionId, text]) => <option key={optionId} value={optionId}>{text}</option>)}
        </select>
      )}
    </Field>
  );
}

function FollowUpControls({
  selectedSession,
  selectedSettings,
  pending,
  onUpdate,
}: Readonly<{
  selectedSession?: WhatsAppSession;
  selectedSettings: SessionSettings;
  pending: boolean;
  onUpdate: (patch: Partial<SessionSettings>) => void;
}>) {
  const enabled = !!selectedSettings.ai_follow_up_enabled;
  const interval = String(selectedSettings.ai_follow_up_interval_days || 3);
  const template = selectedSettings.ai_follow_up_template || "soft";
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex min-h-[42px] items-center gap-[10px] rounded-[6px] bg-[#f4f5f6] px-[11px] py-2 dark:bg-white/[.04]">
        <div className="min-w-0 flex-1">
          <div>Follow-up automático</div>
          <div className={SS}>{selectedSettings.ai_auto_reply_enabled ? "Retoma a conversa quando o lead some" : "Ligue a IA nesta conexão primeiro"}</div>
        </div>
        <Toggle
          on={enabled}
          label="Follow-up automático"
          disabled={!selectedSession || !selectedSettings.ai_auto_reply_enabled || pending}
          onClick={() => onUpdate({ ai_follow_up_enabled: !enabled })}
        />
      </div>
      <Field label="Frequência">
        {() => (
          <Seg
            label="Frequência do follow-up"
            value={interval}
            options={followUpIntervals.map((item) => [String(item.value), item.label] as const)}
            disabled={!selectedSession || pending}
            onChange={(value) => onUpdate({ ai_follow_up_interval_days: Number(value) })}
          />
        )}
      </Field>
      <div className="flex flex-col gap-[6px]">
        <span className="text-[11px] text-[#5c5c5c] dark:text-[var(--app-text-secondary)]">Estilo da mensagem</span>
        {followUpTemplates.map((item) => {
          const active = template === item.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={active}
              disabled={!selectedSession || pending}
              onClick={() => onUpdate({ ai_follow_up_template: item.key })}
              className={cn(
                "flex cursor-pointer flex-col items-start gap-[2px] rounded-[6px] border-0 bg-[#f4f5f6] px-[11px] py-2 text-left text-[12px] font-light text-[#151515] disabled:cursor-not-allowed dark:bg-white/[.04] dark:text-[var(--app-text-primary)]",
                active && "shadow-[inset_0_0_0_1px_#ff4529]",
              )}
            >
              <span className="flex items-center gap-[6px]">
                {item.label}
                {active ? <Badge tone="o" dot={false}>Em uso</Badge> : null}
              </span>
              <span className={SS}>{item.text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function HealthRow({ label, ok, detail }: Readonly<{ label: string; ok: boolean; detail: string }>) {
  return (
    <div className={ROW}>
      <div className="min-w-0 flex-1">
        <div>{label}</div>
        <div className={SS}>{detail}</div>
      </div>
      <Badge tone={ok ? "ok" : "g"}>{ok ? "OK" : "Pendente"}</Badge>
    </div>
  );
}

function AIEventRow({ event }: Readonly<{ event: AIEvent }>) {
  const failed = event.status === "failed" || event.eventType.includes("failed");
  return (
    <div className={ROW}>
      <div className="min-w-0 flex-1">
        <div className="truncate">{eventLabel(event.eventType)}</div>
        <div className={cn(SS, "truncate")}>{payloadSummary(event.payload)}</div>
      </div>
      <Badge tone={failed ? "o" : "ok"}>{failed ? "Falha" : event.status || "OK"}</Badge>
      <span className={cn(SS, "shrink-0")}>{formatEventTime(event.createdAt)}</span>
    </div>
  );
}

function ListRow({
  title,
  sub,
  active,
  badges,
  onEdit,
  onDelete,
  deleteDisabled,
  deleteLabel,
}: Readonly<{ title: string; sub: string; active: boolean; badges: ReactNode; onEdit: () => void; onDelete: () => void; deleteDisabled?: boolean; deleteLabel: string }>) {
  return (
    <div className={cn(ROW, active && "shadow-[inset_0_0_0_1px_#ff4529]")}>
      <button type="button" className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left" onClick={onEdit} title="Editar">
        <span className="block truncate text-[12px]">{title}</span>
        <span className={cn(SS, "block truncate")}>{sub}</span>
      </button>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-[6px]">{badges}</div>
      <button type="button" className={cn(B, "h-7 w-7 bg-transparent px-0 text-[#666] dark:bg-transparent")} aria-label={deleteLabel} title={deleteLabel} disabled={deleteDisabled} onClick={onDelete}>
        {AI_ICONS.trash}
      </button>
    </div>
  );
}

function AgentListItem({ agent, active, onEdit, onDelete }: Readonly<{ agent: AIAgent; active: boolean; onEdit: () => void; onDelete: () => void }>) {
  const statusLabel = agent.status === "active" ? "Ativo" : agent.status === "paused" ? "Pausado" : "Rascunho";
  const isDefaultTriage = agent.config.isDefault && agent.config.type === "triage";
  return (
    <ListRow
      title={agent.name}
      sub={`${typeLabel(agent.config.type)}${agent.description ? ` · ${agent.description}` : ""}`}
      active={active}
      onEdit={onEdit}
      onDelete={onDelete}
      deleteDisabled={isDefaultTriage}
      deleteLabel={isDefaultTriage ? "A triagem padrão não pode ser excluída" : `Excluir ${agent.name}`}
      badges={
        <>
          {agent.config.isDefault ? <Badge tone="o" dot={false}>Padrão</Badge> : null}
          <Badge tone={agent.status === "active" ? "ok" : "g"}>{statusLabel}</Badge>
        </>
      }
    />
  );
}

function RuleListItem({ rule, active, onEdit, onDelete }: Readonly<{ rule: AIRoutingRule; active: boolean; onEdit: () => void; onDelete: () => void }>) {
  const chips = conditionChips(rule.conditions);
  return (
    <ListRow
      title={`#${rule.priority} · ${rule.name}`}
      sub={`${rule.agentName || "Agente"} · ${chips.length ? chips.join(" · ") : "Sem condições: vale para tudo"}`}
      active={active}
      onEdit={onEdit}
      onDelete={onDelete}
      deleteLabel={`Excluir ${rule.name}`}
      badges={<Badge tone={rule.isEnabled ? "ok" : "g"}>{rule.isEnabled ? "Ativa" : "Pausada"}</Badge>}
    />
  );
}

const CHART_COLORS = {
  received: "bg-[#ff4529]",
  attended: "bg-[rgba(255,69,41,.5)]",
  followUp: "bg-[#c9ced4] dark:bg-white/30",
} as const;

function AIMetricsChart({ series }: Readonly<{ series: AIMetricPoint[] }>) {
  const max = Math.max(1, ...series.flatMap((item) => [item.leadsReceived, item.leadsAttended, item.followUpsActive]));
  if (series.length === 0) {
    return <p className={SS}>Ainda não há dados da IA para este período.</p>;
  }
  return (
    <div className="flex flex-col gap-2.5 rounded-[6px] bg-white p-[11px] dark:bg-white/[.06]">
      <div className="flex flex-wrap gap-3">
        <Legend color={CHART_COLORS.received} label="Recebidos" />
        <Legend color={CHART_COLORS.attended} label="Atendidos" />
        <Legend color={CHART_COLORS.followUp} label="Follow-up" />
      </div>
      <div className="grid h-44 grid-cols-[repeat(14,minmax(0,1fr))] items-end gap-1.5 overflow-hidden">
        {series.map((item) => (
          <div key={item.date} className="flex min-w-0 flex-col items-center gap-1.5">
            <div className="flex h-36 w-full items-end justify-center gap-[2px]" title={`${item.label}: ${item.leadsReceived} recebidos, ${item.leadsAttended} atendidos, ${item.followUpsActive} follow-ups`}>
              <Bar value={item.leadsReceived} max={max} className={CHART_COLORS.received} />
              <Bar value={item.leadsAttended} max={max} className={CHART_COLORS.attended} />
              <Bar value={item.followUpsActive} max={max} className={CHART_COLORS.followUp} />
            </div>
            <span className="truncate text-[10px] text-[#666] dark:text-[var(--app-text-secondary)]">{item.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Bar({ value, max, className }: Readonly<{ value: number; max: number; className: string }>) {
  const height = value > 0 ? Math.max(8, Math.round((value / max) * 100)) : 3;
  return <div className={cn("w-full rounded-t-[3px]", className)} style={{ height: `${height}%`, opacity: value > 0 ? 1 : 0.25 }} />;
}

function Legend({ color, label }: Readonly<{ color: string; label: string }>) {
  return (
    <span className={cn(SS, "inline-flex items-center gap-[6px]")}>
      <span className={cn("h-2 w-2 rounded-[2px]", color)} />
      {label}
    </span>
  );
}

function draftFromAgent(agent: AIAgent): AgentDraft {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description || "",
    status: agent.status,
    type: agent.config.type || "custom",
    prompt: agent.config.prompt || "",
    model: agent.config.model || "gpt-4.1-mini",
    temperature: agent.config.temperature ?? 0.3,
    allowedTools: (agent.config.allowedTools || []).join(", "),
    handoffTargets: (agent.config.handoffTargets || []).join(", "),
    routingKeywords: (agent.config.routingKeywords || []).join(", "),
  };
}

function buildAgentInput(draft: AgentDraft): AIAgentInput {
  const config: AIAgentConfig = {
    ...DEFAULT_AI_AGENT_CONFIG,
    type: draft.type,
    prompt: draft.prompt,
    model: draft.model || "gpt-4.1-mini",
    temperature: Number(draft.temperature) || 0.3,
    allowedTools: parseList(draft.allowedTools),
    handoffTargets: parseList(draft.handoffTargets),
    routingKeywords: parseList(draft.routingKeywords),
    isDefault: false,
  };
  return {
    name: draft.name.trim(),
    description: draft.description.trim(),
    status: draft.status,
    config,
  };
}

function draftFromRule(rule: AIRoutingRule): RuleDraft {
  return {
    id: rule.id,
    name: rule.name,
    agentId: rule.agentId,
    priority: rule.priority,
    isEnabled: rule.isEnabled,
    action: rule.action,
    sessionId: rule.conditions.sessionIds?.[0] || "any",
    source: (rule.conditions.sources || []).join(", "),
    pipelineName: (rule.conditions.pipelineNames || []).join(", "),
    messageContains: (rule.conditions.messageContains || []).join(", "),
  };
}

function buildRuleInput(draft: RuleDraft): AIRoutingRuleInput {
  const conditions: AIRoutingConditions = {};
  if (draft.sessionId && draft.sessionId !== "any") conditions.sessionIds = [draft.sessionId];
  const sources = parseList(draft.source);
  const pipelineNames = parseList(draft.pipelineName);
  const messageContains = parseList(draft.messageContains);
  if (sources.length) conditions.sources = sources;
  if (pipelineNames.length) conditions.pipelineNames = pipelineNames;
  if (messageContains.length) conditions.messageContains = messageContains;
  return {
    agentId: draft.agentId,
    name: draft.name.trim(),
    priority: draft.priority,
    isEnabled: draft.isEnabled,
    action: draft.action,
    conditions,
  };
}

function parseList(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function conditionChips(conditions: AIRoutingConditions) {
  const chips: string[] = [];
  if (conditions.sessionIds?.length) chips.push("Conexão específica");
  if (conditions.sources?.length) chips.push(`Origem: ${conditions.sources.join(", ")}`);
  if (conditions.pipelineNames?.length) chips.push(`Funil: ${conditions.pipelineNames.join(", ")}`);
  if (conditions.messageContains?.length) chips.push(`Texto: ${conditions.messageContains.join(", ")}`);
  return chips;
}

function eventLabel(type: string) {
  const labels: Record<string, string> = {
    "ai.agent_run": "Atendimento executado",
    "ai.routing_skipped": "Roteamento pausou atendimento",
    ai_autoreply_skipped: "Resposta automática pulada",
    ai_autoreply_failed: "Falha ao gerar resposta",
    ai_autoreply_send_failed: "Falha ao enviar resposta",
    ai_followup_sent: "Follow-up enviado",
    ai_followup_failed: "Falha no follow-up",
  };
  return labels[type] || type.replaceAll("_", " ");
}

function payloadSummary(payload: Record<string, unknown>) {
  const parts = [
    stringPayload(payload, "reason"),
    stringPayload(payload, "error"),
    stringPayload(payload, "agentName"),
    stringPayload(payload, "template"),
    stringPayload(payload, "conversationId"),
  ].filter(Boolean);
  if (parts.length === 0) return "Evento registrado sem detalhes adicionais.";
  return parts.slice(0, 3).join(" | ");
}

function stringPayload(payload: Record<string, unknown>, key: string) {
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function formatEventTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function typeLabel(type: string) {
  return agentTypeOptions.find((option) => option.value === type)?.label || type || "Agente";
}
