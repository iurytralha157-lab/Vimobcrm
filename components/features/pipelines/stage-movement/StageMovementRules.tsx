"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useSaveStageMovementRules, useStageMovementActivity, useStageMovementRules } from "@/hooks/pipelines/use-stage-movement-rules";
import { useAutomations } from "@/hooks/use-automations";
import { useOrganizationUsers } from "@/hooks/use-users";
import type { StageMovementRule, StageMovementScope, StageMovementTriggerKind } from "@/lib/api/stage-movement-rules";
import { cn } from "@/lib/utils";

import { StageSettingsActions } from "../stage-settings-footer";
import {
  LOST_REASON_MAX_LENGTH,
  NOTIFY_ASSIGNEE,
  WAIT_UNITS,
  activityLine,
  draftProblem,
  draftsFromRules,
  movementGroups,
  movementTriggerTitle,
  needsLostReason,
  pipelineRuleHint,
  planMovementChanges,
  ruleActivitySummary,
  silenceReach,
  skipReasonLabel,
  targetOptionLabel,
  targetsForTrigger,
  triggersForOptions,
  type DraftProblem,
  type MovementDraft,
  type MovementGroupId,
  type MovementOption,
  type MovementOptions,
  type MovementTarget,
  type MovementTrigger,
  type WaitUnit,
} from "./model";
import { B_SM, Badge, Field, IN, ROW, SELECT, SS, ST, Section, Svg, TEXT, ToggleRow, grid } from "./ui";

const GROUP_ICONS: Record<MovementGroupId, ReactNode> = {
  contact: <Svg><path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 20l1.2-5.4A8.4 8.4 0 1 1 21 11.5Z" /></Svg>,
  agenda: <Svg><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M8 2v4M16 2v4M3 10h18" /></Svg>,
  silence: <Svg><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>,
  deal: <Svg><path d="M8 4h8v4a4 4 0 0 1-8 0V4Z" /><path d="M8 5H5a3 3 0 0 0 3 4M16 5h3a3 3 0 0 1-3 4M12 12v4M9 20h6" /></Svg>,
};

const EMPTY_OPTIONS: readonly MovementOption[] = [];

type StageMovementRulesProps = Readonly<{
  /** The column these rules belong to, or the whole pipeline. */
  scope: StageMovementScope;
  /** For a column: its pipeline, so the screen can say when a rule of the pipeline already answers here. */
  pipelineId?: string;
  /** A Won or Lost column only reacts to its own result, and leads never leave it on their own. */
  terminal: "won" | "lost" | null;
  canView: boolean;
  canEdit: boolean;
  /** The person may list the automations of the account (module released and permission to see them). */
  canListAutomations: boolean;
  /** The account has the Automações module. Without it no rule may start an automation. */
  automationsReleased: boolean;
  /** The active columns of the same pipeline, Won and Lost included. */
  targets: readonly MovementTarget[];
  targetsLoading: boolean;
  onEditorStateChange: (state: { isDirty: boolean; isSaving: boolean }) => void;
}>;

const NO_PIPELINE: StageMovementScope = { kind: "pipeline", pipelineId: "" };

/**
 * The movement rules of a column (the Movimentação tab of its settings) or of
 * a whole pipeline: what happens to the leads, and what the CRM does then.
 */
export function StageMovementRules({ scope, pipelineId, terminal, canView, canEdit, canListAutomations, automationsReleased, targets, targetsLoading, onEditorStateChange }: StageMovementRulesProps) {
  const enabled = canView;
  const wholePipeline = scope.kind === "pipeline";
  const here = wholePipeline ? "deste funil" : "desta coluna";
  const rulesQuery = useStageMovementRules(scope, { enabled });
  const activityQuery = useStageMovementActivity(scope, { enabled });
  // In a column, the rules of its pipeline: they answer here where the column has none.
  const pipelineScope = useMemo<StageMovementScope>(() => (pipelineId ? { kind: "pipeline", pipelineId } : NO_PIPELINE), [pipelineId]);
  const pipelineRulesQuery = useStageMovementRules(pipelineScope, { enabled: enabled && !wholePipeline && Boolean(pipelineId) });
  const pipelineRuleByKind = useMemo(
    () => new Map((wholePipeline ? [] : pipelineRulesQuery.data?.rules ?? []).map((rule) => [rule.trigger_kind, rule])),
    [wholePipeline, pipelineRulesQuery.data],
  );
  const usersQuery = useOrganizationUsers({ enabled });
  const automationsQuery = useAutomations(enabled && canListAutomations);
  const people = useMemo(
    () => (usersQuery.data ?? EMPTY_OPTIONS).map((user) => ({ id: user.id, name: user.name || "Sem nome" })),
    [usersQuery.data],
  );
  const rules = rulesQuery.data?.rules;
  const runtimeAvailable = rulesQuery.data?.runtimeAvailable ?? false;
  const savedRules = useMemo(() => rules ?? [], [rules]);
  const automations = useMemo(() => {
    if (canListAutomations) {
      return (automationsQuery.data ?? []).filter((automation) => automation.is_active).map((automation) => ({ id: automation.id, name: automation.name }));
    }
    // Without the list, the automations already chosen in this column can only be kept or removed.
    const kept = new Map<string, string>();
    for (const rule of savedRules) {
      if (rule.automation_id && rule.automation_available) kept.set(rule.automation_id, rule.automation_name || "Automação");
    }
    return [...kept].map(([id, name]) => ({ id, name }));
  }, [canListAutomations, automationsQuery.data, savedRules]);
  const options = useMemo<MovementOptions>(() => ({ targets, people, automations, terminal, wholePipeline }), [targets, people, automations, terminal, wholePipeline]);
  const triggers = useMemo(() => triggersForOptions({ terminal, wholePipeline }), [terminal, wholePipeline]);
  const reach = silenceReach(rulesQuery.data?.openLeads, rulesQuery.data?.silentHourlyLimit, wholePipeline);
  const save = useSaveStageMovementRules(scope);
  // Only what the manager touched; everything else follows the saved rules.
  const [edits, setEdits] = useState<Partial<Record<StageMovementTriggerKind, MovementDraft>>>({});
  const [showProblems, setShowProblems] = useState(false);

  const ruleByKind = useMemo(() => new Map(savedRules.map((rule) => [rule.trigger_kind, rule])), [savedRules]);
  const drafts = useMemo(() => ({ ...draftsFromRules(savedRules), ...edits }), [savedRules, edits]);
  const changes = useMemo(() => planMovementChanges(scope, savedRules, drafts, options), [scope, savedRules, drafts, options]);
  const isDirty = changes.length > 0;
  const isSaving = save.isPending;

  useEffect(() => {
    onEditorStateChange({ isDirty, isSaving });
  }, [isDirty, isSaving, onEditorStateChange]);

  const update = (kind: StageMovementTriggerKind, patch: Partial<MovementDraft>) =>
    setEdits((current) => ({ ...current, [kind]: { ...drafts[kind], ...current[kind], ...patch } }));

  const handleSave = async () => {
    if (!canEdit || isSaving || !isDirty) return;
    const changed = new Set(changes.map((change) => change.kind));
    if (triggers.some(({ kind }) => changed.has(kind) && draftProblem(kind, drafts[kind], options))) {
      setShowProblems(true);
      toast.error("Revise os gatilhos marcados antes de salvar.");
      return;
    }
    try {
      const result = await save.mutateAsync(changes);
      const savedKinds = new Set(result.saved.map((rule) => rule.trigger_kind));
      setEdits((current) => Object.fromEntries(Object.entries(current).filter(([kind]) => !savedKinds.has(kind as StageMovementTriggerKind))));
      if (result.failed.length) {
        // The drafts that failed stay on the screen, each with its reason.
        for (const failure of result.failed) toast.error(`${movementTriggerTitle(failure.kind)}: ${failure.message}`);
        return;
      }
      setShowProblems(false);
      toast.success(wholePipeline
        ? (result.saved.length === 1 ? "Regra do funil salva." : "Regras do funil salvas.")
        : (result.saved.length === 1 ? "Regra da coluna salva." : "Regras da coluna salvas."));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar. Suas alterações continuam na tela.");
    }
  };

  if (!canView) {
    return (
      <>
        <StateBlock title="Sem acesso" text={`Você não tem permissão para ver as regras de movimentação ${here}.`} />
        <StageSettingsActions cancelLabel="Fechar" />
      </>
    );
  }
  if (rulesQuery.isPending || targetsLoading) {
    return (
      <>
        <StateBlock title="Carregando as regras" text={wholePipeline ? "Buscando o que este funil faz hoje." : "Buscando o que esta coluna faz hoje."} />
        <StageSettingsActions cancelLabel="Fechar" />
      </>
    );
  }
  if (rulesQuery.isError) {
    return (
      <>
        <StateBlock
          title="Não foi possível carregar"
          text={`As regras ${here} não puderam ser lidas. Nada foi alterado.`}
          action={<button type="button" className={B_SM} onClick={() => void rulesQuery.refetch()}>Tentar de novo</button>}
        />
        <StageSettingsActions cancelLabel="Fechar" />
      </>
    );
  }

  return (
    <>
      <div className={cn("flex flex-col gap-[14px] text-[12px] font-light leading-[normal]", TEXT)}>
        <div>
          <p className={ST}>Movimentação automática</p>
          <p className={SS}>
            {wholePipeline
              ? `Vale para o lead em qualquer coluna deste funil: quando acontece o que você ligar abaixo, o CRM faz o que você escolher (${automationsReleased ? "mover, transferir, avisar ou iniciar uma automação" : "mover, transferir ou avisar"}). Se a coluna em que o lead está tiver regra própria ligada para o mesmo gatilho, vale a da coluna. O lead que já está na coluna de destino não é movido. Só conta o que acontecer depois de a regra ser ligada.`
              : null}
            {wholePipeline ? null : terminal
              ? `Quando um lead é marcado como ${terminal === "won" ? "ganho" : "perdido"} nesta coluna, o CRM faz o que você escolher abaixo: ${automationsReleased ? "transferir, avisar ou iniciar uma automação" : "transferir ou avisar"}. Sair desta coluna continua sendo feito por uma pessoa.`
              : `Quando acontece o que você ligar abaixo com um lead desta coluna, o CRM faz o que você escolher: ${automationsReleased ? "mover, transferir, avisar ou iniciar uma automação" : "mover, transferir ou avisar"}. Só conta o que acontecer depois de a regra ser ligada.`}
          </p>
        </div>
        {!runtimeAvailable ? (
          <div className={cn(ROW, "bg-[#f4f5f6] dark:bg-white/[.04]")} role="status">
            <Badge tone="o">Indisponível</Badge>
            <span className={SS}>Este ambiente não está processando as regras agora. Dá para desligar uma regra, mas não para ligar.</span>
          </div>
        ) : null}
        {movementGroups(wholePipeline).filter((group) => triggers.some((trigger) => trigger.group === group.id)).map((group) => (
          <Section key={group.id} icon={GROUP_ICONS[group.id]} title={group.title} sub={group.description}>
            {triggers.filter((trigger) => trigger.group === group.id).map((trigger) => (
              <TriggerBlock
                key={trigger.kind}
                trigger={trigger}
                draft={drafts[trigger.kind]}
                rule={ruleByKind.get(trigger.kind)}
                options={options}
                optionsLoading={usersQuery.isPending || (canListAutomations && automationsQuery.isPending)}
                canListAutomations={canListAutomations}
                automationsReleased={automationsReleased}
                disabled={!canEdit || isSaving}
                canTurnOn={runtimeAvailable}
                problem={showProblems ? draftProblem(trigger.kind, drafts[trigger.kind], options) : null}
                reach={trigger.kind === "lead_silent" ? reach : null}
                pipelineHint={pipelineRuleHint(pipelineRuleByKind.get(trigger.kind), drafts[trigger.kind].enabled, scope.kind === "stage" ? scope.stageId : undefined)}
                onChange={(patch) => update(trigger.kind, patch)}
              />
            ))}
          </Section>
        ))}
        <Section
          icon={<Svg><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></Svg>}
          title="Últimas ações"
          sub={wholePipeline ? "O que as regras deste funil fizeram, do mais recente para o mais antigo" : "O que foi feito com os leads desta coluna, do mais recente para o mais antigo"}
          actions={<button type="button" className={B_SM} disabled={activityQuery.isFetching} onClick={() => void activityQuery.refetch()}>{activityQuery.isFetching ? "Atualizando…" : "Atualizar"}</button>}
        >
          {activityQuery.isError ? (
            <p className={SS} role="alert">Não foi possível carregar as últimas ações.</p>
          ) : !activityQuery.data?.length ? (
            <p className={SS}>{activityQuery.isPending ? "Carregando…" : `Nenhuma regra ${here} foi aplicada ainda.`}</p>
          ) : (
            activityQuery.data.map((entry) => (
              <div key={entry.id} className={ROW}>
                <div className="min-w-0 flex-1">
                  <div className="truncate">{entry.lead_name || "Lead"}</div>
                  <div className={SS}>
                    {activityLine(entry)}
                    {entry.outcome === "skipped" ? ` · ${skipReasonLabel(entry.reason)}` : ""}
                  </div>
                </div>
                {entry.outcome === "moved" ? <Badge tone="ok">{entry.to_stage_id ? "Movido" : "Feito"}</Badge> : <Badge tone="g">Não feito</Badge>}
              </div>
            ))
          )}
        </Section>
      </div>
      <StageSettingsActions
        status={canEdit ? (isDirty ? "Alterações ainda não salvas" : "Tudo salvo") : null}
        cancelLabel={canEdit ? "Cancelar" : "Fechar"}
        cancelDisabled={isSaving}
        primary={canEdit ? { label: "Salvar", onClick: () => void handleSave(), loading: isSaving, disabled: isSaving || !isDirty } : undefined}
      />
    </>
  );
}

function StateBlock({ title, text, action }: Readonly<{ title: string; text: string; action?: ReactNode }>) {
  return (
    <div className={cn("flex flex-col items-center gap-[10px] rounded-[8px] bg-[#f4f5f6] px-4 py-8 text-center text-[12px] font-light dark:bg-white/[.04]", TEXT)}>
      <span className="flex h-[34px] w-[34px] items-center justify-center rounded-[6px] bg-[rgba(255,69,41,.5)] text-white">
        <Svg><path d="M5 12h14M13 6l6 6-6 6" /></Svg>
      </span>
      <p className="m-0 text-[14px] font-normal">{title}</p>
      <p className={cn(SS, "max-w-[340px]")}>{text}</p>
      {action}
    </div>
  );
}

function TriggerBlock({
  trigger, draft, rule, options, optionsLoading, canListAutomations, automationsReleased, disabled, canTurnOn, problem, reach, pipelineHint, onChange,
}: Readonly<{
  trigger: MovementTrigger;
  draft: MovementDraft;
  rule: StageMovementRule | undefined;
  options: MovementOptions;
  /** The lists of people and automations are still arriving. */
  optionsLoading: boolean;
  canListAutomations: boolean;
  automationsReleased: boolean;
  disabled: boolean;
  /** False where the rules are not being processed: a rule can only be turned off there. */
  canTurnOn: boolean;
  problem: DraftProblem | null;
  /** For the time rule: how many leads it would watch, and how fast it moves them. */
  reach: string | null;
  /** In a column: the rule of the pipeline that already answers for this trigger. */
  pipelineHint: string | null;
  onChange: (patch: Partial<MovementDraft>) => void;
}>) {
  const targets = targetsForTrigger(trigger.kind, options);
  const target = targets.find((item) => item.id === draft.targetStageId);
  // A saved choice that is no longer offered (archived column, inactive person, automation turned off).
  const targetGone = Boolean(draft.targetStageId) && !target;
  const gone = (list: readonly MovementOption[], id: string) => Boolean(id) && !optionsLoading && !list.some((item) => item.id === id);
  const assignGone = gone(options.people, draft.assignUserId);
  const notifyGone = draft.notify !== NOTIFY_ASSIGNEE && gone(options.people, draft.notify);
  const automationGone = gone(options.automations, draft.automationId);
  // A choice that is no longer offered stays in its list, marked, so that it can be seen and removed.
  const stale = (isGone: boolean, value: string, savedValue: string | null | undefined, savedName: string | undefined, fallback: string) =>
    (isGone ? { value, label: `${(savedValue === value && savedName) || fallback} (indisponível)` } : undefined);
  const summary = ruleActivitySummary(rule);
  const problemOf = (field: DraftProblem["field"]) => (problem?.field === field ? problem.message : null);
  const unavailable = rule?.is_enabled && draft.enabled
    ? (!rule.target_available ? "Destino indisponível" : !rule.assign_user_available || !rule.notify_user_available ? "Pessoa indisponível" : !rule.automation_available ? "Automação desligada" : null)
    : null;
  const waitProblem = problemOf("wait");
  const reasonProblem = problemOf("reason");
  const actionProblem = problemOf("action");
  return (
    <div className="flex flex-col gap-[6px]" data-movement-trigger={trigger.kind}>
      <ToggleRow
        title={trigger.title}
        sub={trigger.description}
        on={draft.enabled}
        disabled={disabled || (!draft.enabled && !canTurnOn)}
        onToggle={() => onChange({ enabled: !draft.enabled })}
        trailing={unavailable ? <Badge tone="o">{unavailable}</Badge> : null}
      />
      {pipelineHint ? <p className={SS} data-movement-pipeline-hint={trigger.kind}>{pipelineHint}</p> : null}
      {draft.enabled ? (
        <>
          {trigger.kind === "lead_silent" ? (
            <Field label="Depois de" required error={waitProblem} help={`De 5 minutos a 365 dias, contados da entrada do lead na coluna ou de quando a regra foi ligada.${reach ? ` ${reach}` : ""}`}>
              {(id, errorId) => (
                <div className="flex gap-[6px]">
                  <input id={id} className={cn(IN, "w-[88px] shrink-0")} inputMode="numeric" maxLength={6} value={draft.waitValue} disabled={disabled} placeholder="3"
                    aria-invalid={waitProblem ? true : undefined} aria-describedby={errorId}
                    onChange={(event) => onChange({ waitValue: event.target.value.replace(/\D/g, "") })} />
                  <select className={SELECT} aria-label="Unidade do prazo" value={draft.waitUnit} disabled={disabled} onChange={(event) => onChange({ waitUnit: event.target.value as WaitUnit })}>
                    {WAIT_UNITS.map(([unit, text]) => <option key={unit} value={unit}>{text}</option>)}
                  </select>
                </div>
              )}
            </Field>
          ) : null}
          <div style={grid(190)} role="group" aria-label={`O que fazer: ${trigger.title}`}>
            {options.terminal ? null : (
              <ActionSelect label="Mover para" none="Não mover" value={draft.targetStageId} disabled={disabled}
                stale={stale(targetGone, draft.targetStageId, rule?.target_stage_id, rule?.target_stage_name, "Coluna")}
                error={problemOf("target")} help={targetGone ? "A coluna que estava escolhida não recebe mais leads desta regra." : undefined}
                onChange={(value) => onChange({ targetStageId: value })}>
                {targets.map((item) => <option key={item.id} value={item.id}>{targetOptionLabel(item)}</option>)}
              </ActionSelect>
            )}
            <ActionSelect label="Transferir para" none="Não transferir" value={draft.assignUserId} disabled={disabled}
              stale={stale(assignGone, draft.assignUserId, rule?.assign_user_id, rule?.assign_user_name, "Pessoa")}
              error={problemOf("assign")} help={assignGone ? "A pessoa que estava escolhida não está mais ativa." : undefined}
              onChange={(value) => onChange({ assignUserId: value })}>
              {options.people.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </ActionSelect>
            <ActionSelect label="Avisar" none="Ninguém" value={draft.notify} disabled={disabled}
              stale={stale(notifyGone, draft.notify, rule?.notify_user_id, rule?.notify_user_name, "Pessoa")}
              error={problemOf("notify")} help={notifyGone ? "A pessoa que estava escolhida não está mais ativa." : undefined}
              onChange={(value) => onChange({ notify: value })}>
              <option value={NOTIFY_ASSIGNEE}>Responsável pelo lead</option>
              {options.people.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </ActionSelect>
            {/* Offered to who can list the automations; a choice saved before stays visible so it can be removed. */}
            {canListAutomations || draft.automationId ? (
              <ActionSelect label="Iniciar automação" none="Nenhuma" value={draft.automationId} disabled={disabled}
                stale={stale(automationGone, draft.automationId, rule?.automation_id, rule?.automation_name, "Automação")}
                error={problemOf("automation")}
                help={automationGone
                  ? (automationsReleased ? "A automação que estava escolhida está desligada ou foi apagada." : "Iniciar automação depende do módulo Automações, que não está liberado para esta organização.")
                  : undefined}
                onChange={(value) => onChange({ automationId: value })}>
                {options.automations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </ActionSelect>
            ) : null}
          </div>
          {actionProblem ? <p className="m-0 text-[10px] text-[#d6331a]" role="alert">{actionProblem}</p> : null}
          {needsLostReason(trigger.kind, target) ? (
            <Field label="Motivo da perda" required error={reasonProblem} help="Gravado no lead quando ele for movido.">
              {(id, errorId) => (
                <input id={id} className={IN} value={draft.lostReason} maxLength={LOST_REASON_MAX_LENGTH} disabled={disabled} placeholder="Sem resposta"
                  aria-invalid={reasonProblem ? true : undefined} aria-describedby={errorId}
                  onChange={(event) => onChange({ lostReason: event.target.value })} />
              )}
            </Field>
          ) : null}
          {summary ? <p className={SS}>{summary}</p> : null}
        </>
      ) : null}
    </div>
  );
}

/** One optional action of a rule. The first choice always means "this rule does not do that". */
function ActionSelect({ label, none, value, stale, disabled, error, help, onChange, children }: Readonly<{
  label: string;
  none: string;
  value: string;
  /** The saved choice when it is no longer offered. */
  stale?: { value: string; label: string };
  disabled: boolean;
  error: string | null;
  help?: string;
  onChange: (value: string) => void;
  children: ReactNode;
}>) {
  return (
    <Field label={label} error={error} help={help}>
      {(id, errorId) => (
        <select id={id} className={SELECT} value={value} disabled={disabled} aria-invalid={error ? true : undefined} aria-describedby={errorId}
          onChange={(event) => onChange(event.target.value)}>
          <option value="">{none}</option>
          {stale ? <option value={stale.value}>{stale.label}</option> : null}
          {children}
        </select>
      )}
    </Field>
  );
}
