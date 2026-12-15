import type {
  StageMovementActivityEntry,
  StageMovementRule,
  StageMovementRuleChange,
  StageMovementScope,
  StageMovementTriggerKind,
} from '@/lib/api/stage-movement-rules';
import { STAGE_MOVEMENT_PIPELINE_TRIGGER_KINDS, STAGE_MOVEMENT_TRIGGER_TITLES, stageMovementTriggerTitle } from '@/lib/stage-movement-triggers';

export type MovementGroupId = 'contact' | 'agenda' | 'silence' | 'deal';

export type MovementTrigger = {
  kind: StageMovementTriggerKind;
  group: MovementGroupId;
  title: string;
  description: string;
};

/** Every trigger a column can react to, in the order the screen lists them. */
export const MOVEMENT_TRIGGERS: readonly MovementTrigger[] = [
  { kind: 'agent_contact', group: 'contact', title: STAGE_MOVEMENT_TRIGGER_TITLES.agent_contact, description: 'Mensagem no WhatsApp, ligação ou e-mail feitos por uma pessoa. Mensagem automática não conta.' },
  { kind: 'lead_message', group: 'contact', title: STAGE_MOVEMENT_TRIGGER_TITLES.lead_message, description: 'O lead enviou uma mensagem no WhatsApp.' },
  { kind: 'appointment_scheduled', group: 'agenda', title: STAGE_MOVEMENT_TRIGGER_TITLES.appointment_scheduled, description: 'Um compromisso de visita ou reunião foi criado na Agenda.' },
  { kind: 'appointment_completed', group: 'agenda', title: STAGE_MOVEMENT_TRIGGER_TITLES.appointment_completed, description: 'O compromisso foi concluído na Agenda.' },
  { kind: 'appointment_no_show', group: 'agenda', title: STAGE_MOVEMENT_TRIGGER_TITLES.appointment_no_show, description: 'O compromisso foi marcado como no-show na Agenda.' },
  { kind: 'appointment_cancelled', group: 'agenda', title: STAGE_MOVEMENT_TRIGGER_TITLES.appointment_cancelled, description: 'O compromisso foi cancelado na Agenda.' },
  { kind: 'lead_silent', group: 'silence', title: STAGE_MOVEMENT_TRIGGER_TITLES.lead_silent, description: 'O lead ficou nesta coluna pelo prazo abaixo sem enviar mensagem.' },
  { kind: 'deal_won', group: 'deal', title: STAGE_MOVEMENT_TRIGGER_TITLES.deal_won, description: 'O lead foi marcado como ganho, pelo card ou ao entrar em uma coluna de Ganho.' },
  { kind: 'deal_lost', group: 'deal', title: STAGE_MOVEMENT_TRIGGER_TITLES.deal_lost, description: 'O lead foi marcado como perdido, pelo card ou ao entrar em uma coluna de Perdido.' },
];

export const MOVEMENT_GROUPS: readonly { id: MovementGroupId; title: string; description: string }[] = [
  { id: 'contact', title: 'Contato', description: 'Quando o corretor fala com o lead ou o lead responde' },
  { id: 'agenda', title: 'Agenda', description: 'Quando uma visita ou reunião é marcada, feita, cancelada ou o cliente falta' },
  { id: 'silence', title: 'Tempo sem resposta', description: 'Quando o lead fica parado na coluna sem responder' },
  { id: 'deal', title: 'Ganho e perdido', description: 'Quando o lead que está nesta coluna é marcado como ganho ou como perdido' },
];

/** True for the triggers that act on a lead that is already won or lost. */
export function isDealTrigger(kind: StageMovementTriggerKind) {
  return kind === 'deal_won' || kind === 'deal_lost';
}

/**
 * The triggers a column offers. A Won or Lost column only reacts to the lead
 * being marked with its own result: nothing else happens to a closed lead there.
 */
export function triggersForColumn(terminal: 'won' | 'lost' | null): readonly MovementTrigger[] {
  if (terminal === 'won') return MOVEMENT_TRIGGERS.filter((trigger) => trigger.kind === 'deal_won');
  if (terminal === 'lost') return MOVEMENT_TRIGGERS.filter((trigger) => trigger.kind === 'deal_lost');
  return MOVEMENT_TRIGGERS;
}

/** What a trigger means when the rule is of the whole pipeline, where "this column" does not exist. */
const PIPELINE_TRIGGER_DESCRIPTIONS: Partial<Record<StageMovementTriggerKind, string>> = {
  lead_silent: 'O lead ficou parado em uma coluna deste funil pelo prazo abaixo sem enviar mensagem.',
  deal_won: 'O lead foi marcado como ganho em qualquer coluna deste funil.',
  deal_lost: 'O lead foi marcado como perdido em qualquer coluna deste funil.',
};

const PIPELINE_GROUP_DESCRIPTIONS: Partial<Record<MovementGroupId, string>> = {
  silence: 'Quando o lead fica parado em qualquer coluna sem responder',
  deal: 'Quando um lead deste funil é marcado como ganho ou como perdido',
};

/**
 * The triggers a whole pipeline offers: the ones that mean the same in any
 * column. "O corretor fez contato" and "O lead respondeu" depend on where the
 * lead is, so they stay in the columns.
 */
export function triggersForPipeline(): readonly MovementTrigger[] {
  return MOVEMENT_TRIGGERS
    .filter((trigger) => STAGE_MOVEMENT_PIPELINE_TRIGGER_KINDS.includes(trigger.kind))
    .map((trigger) => ({ ...trigger, description: PIPELINE_TRIGGER_DESCRIPTIONS[trigger.kind] ?? trigger.description }));
}

/** The triggers of the screen in front of the manager: a column, or the whole pipeline. */
export function triggersForOptions(options: Pick<MovementOptions, 'terminal' | 'wholePipeline'>): readonly MovementTrigger[] {
  return options.wholePipeline ? triggersForPipeline() : triggersForColumn(options.terminal ?? null);
}

/** The groups of the screen, with the words of a pipeline when the rules are of the pipeline. */
export function movementGroups(wholePipeline: boolean): typeof MOVEMENT_GROUPS {
  if (!wholePipeline) return MOVEMENT_GROUPS;
  return MOVEMENT_GROUPS.map((group) => ({ ...group, description: PIPELINE_GROUP_DESCRIPTIONS[group.id] ?? group.description }));
}

function leadCount(count: number) {
  return count === 1 ? '1 lead' : `${count.toLocaleString('pt-BR')} leads`;
}

/**
 * How many leads a "lead without answering" rule would start watching, and how
 * fast it moves them. Null while the API has not said how many leads there are.
 */
export function silenceReach(openLeads: number | null | undefined, hourlyLimit: number | null | undefined, wholePipeline: boolean): string | null {
  if (openLeads === null || openLeads === undefined) return null;
  const where = wholePipeline ? 'Este funil tem' : 'Esta coluna tem';
  const pace = hourlyLimit ? ` A regra move no máximo ${hourlyLimit.toLocaleString('pt-BR')} leads por hora.` : '';
  if (openLeads === 0) return `${where} nenhum lead em andamento agora.${pace}`;
  return `${where} ${leadCount(openLeads)} em andamento agora. Quem ficar sem responder pelo prazo entra na regra.${pace}`;
}

/**
 * What to tell the manager in a column when the pipeline already has a rule
 * turned on for the trigger: that rule answers here until the column has its own.
 */
export function pipelineRuleHint(
  rule: Pick<StageMovementRule, 'is_enabled' | 'target_stage_name' | 'target_stage_id'> | undefined,
  columnRuleOn: boolean,
  /** The column on the screen: a rule of the pipeline never moves the leads that already are in its destination. */
  columnId?: string,
): string | null {
  if (!rule?.is_enabled) return null;
  if (columnId && rule.target_stage_id === columnId) {
    return 'O funil manda para esta coluna os leads de outras colunas quando isso acontece. Quem já está aqui não é movido por essa regra.';
  }
  const does = rule.target_stage_id && rule.target_stage_name ? `: mover para ${rule.target_stage_name}` : '';
  return columnRuleOn
    ? `O funil também tem regra para este gatilho${does}. Nesta coluna vale a regra daqui.`
    : `O funil tem uma regra ligada para este gatilho${does}. Ela já vale nesta coluna; se você ligar uma aqui, passa a valer a daqui.`;
}

export function movementTriggerTitle(kind: string) {
  return stageMovementTriggerTitle(kind) ?? 'Regra da coluna';
}

export type WaitUnit = 'minutes' | 'hours' | 'days';

export const WAIT_UNITS: readonly (readonly [WaitUnit, string])[] = [['minutes', 'minutos'], ['hours', 'horas'], ['days', 'dias']];

const UNIT_MINUTES: Record<WaitUnit, number> = { minutes: 1, hours: 60, days: 1440 };
export const MINIMUM_WAIT_MINUTES = 5;
export const MAXIMUM_WAIT_MINUTES = 365 * 1440;
export const LOST_REASON_MAX_LENGTH = 300;

/** The choice that means "warn whoever is responsible for the lead". */
export const NOTIFY_ASSIGNEE = 'assignee';

/**
 * What the manager is editing for one trigger of the column. Every action is
 * optional ('' means "not this one"); a rule that is on needs at least one.
 */
export type MovementDraft = {
  enabled: boolean;
  targetStageId: string;
  /** The person who receives the lead. */
  assignUserId: string;
  /** '' (nobody), NOTIFY_ASSIGNEE or the id of one person. */
  notify: string;
  automationId: string;
  waitValue: string;
  waitUnit: WaitUnit;
  lostReason: string;
};

export type MovementDrafts = Record<StageMovementTriggerKind, MovementDraft>;

export type MovementTarget = { id: string; name: string; isLost: boolean; isWon?: boolean };
export type MovementOption = { id: string; name: string };
/** Everything the actions of a rule can point to. */
export type MovementOptions = {
  targets: readonly MovementTarget[];
  people: readonly MovementOption[];
  automations: readonly MovementOption[];
  /** A Won or Lost column: leads never leave it on their own. */
  terminal?: 'won' | 'lost' | null;
  /** The rules are of the whole pipeline, not of one column. */
  wholePipeline?: boolean;
};

/**
 * The columns a trigger may send the lead to. A lead in progress never goes to
 * a Won column; a won lead never goes to a Lost column, nor a lost lead to a
 * Won one; and nothing leaves a Won or Lost column on its own.
 */
export function targetsForTrigger(kind: StageMovementTriggerKind, options: Pick<MovementOptions, 'targets' | 'terminal'>): readonly MovementTarget[] {
  if (options.terminal) return [];
  if (kind === 'deal_won') return options.targets.filter((target) => !target.isLost);
  return options.targets.filter((target) => !target.isWon);
}

/** A Lost or Won column says so in the list, unless its own name already does. */
export function targetOptionLabel(target: MovementTarget) {
  if (target.isLost && !/perdid/i.test(target.name)) return `${target.name} (Perdido)`;
  if (target.isWon && !/ganh/i.test(target.name)) return `${target.name} (Ganho)`;
  return target.name;
}

/** Shows the wait in the largest unit that keeps it a whole number (120 minutes reads "2 horas"). */
export function splitWait(minutes: number | null | undefined): { value: string; unit: WaitUnit } {
  if (!minutes || minutes < 1) return { value: '', unit: 'days' };
  if (minutes % 1440 === 0) return { value: String(minutes / 1440), unit: 'days' };
  if (minutes % 60 === 0) return { value: String(minutes / 60), unit: 'hours' };
  return { value: String(minutes), unit: 'minutes' };
}

/** The wait in minutes, or null while the field is empty or not a whole number. */
export function waitMinutes(draft: Pick<MovementDraft, 'waitValue' | 'waitUnit'>): number | null {
  const text = draft.waitValue.trim();
  if (!/^\d{1,6}$/.test(text)) return null;
  const minutes = Number(text) * UNIT_MINUTES[draft.waitUnit];
  return Number.isSafeInteger(minutes) && minutes > 0 ? minutes : null;
}

export function draftFromRule(rule: StageMovementRule | undefined): MovementDraft {
  const wait = splitWait(rule?.wait_minutes);
  return {
    enabled: rule?.is_enabled ?? false,
    targetStageId: rule?.target_stage_id ?? '',
    assignUserId: rule?.assign_user_id ?? '',
    notify: rule?.notify_target === 'assignee' ? NOTIFY_ASSIGNEE : rule?.notify_target === 'user' ? rule.notify_user_id ?? '' : '',
    automationId: rule?.automation_id ?? '',
    waitValue: wait.value,
    waitUnit: wait.unit,
    lostReason: rule?.lost_reason ?? '',
  };
}

export function draftsFromRules(rules: readonly StageMovementRule[]): MovementDrafts {
  const byKind = new Map(rules.map((rule) => [rule.trigger_kind, rule]));
  return Object.fromEntries(MOVEMENT_TRIGGERS.map((trigger) => [trigger.kind, draftFromRule(byKind.get(trigger.kind))])) as MovementDrafts;
}

export type DraftProblem = { field: 'action' | 'target' | 'assign' | 'notify' | 'automation' | 'wait' | 'reason'; message: string };

/** True when a Lost destination needs its reason: a lost lead already carries its own. */
export function needsLostReason(kind: StageMovementTriggerKind, target: MovementTarget | undefined) {
  return Boolean(target?.isLost) && !isDealTrigger(kind);
}

/** What keeps a trigger from being saved, and in which field, in words for the manager. Null when it can be saved. */
export function draftProblem(kind: StageMovementTriggerKind, draft: MovementDraft, options: MovementOptions): DraftProblem | null {
  // A trigger that is off has nothing to check: turning off never depends on the form.
  if (!draft.enabled) return null;
  if (kind === 'lead_silent') {
    const minutes = waitMinutes(draft);
    if (minutes === null) return { field: 'wait', message: 'Informe o prazo em números inteiros.' };
    if (minutes < MINIMUM_WAIT_MINUTES) return { field: 'wait', message: 'O prazo mínimo é de 5 minutos.' };
    if (minutes > MAXIMUM_WAIT_MINUTES) return { field: 'wait', message: 'O prazo máximo é de 365 dias.' };
  }
  if (!draft.targetStageId && !draft.assignUserId && !draft.notify && !draft.automationId) {
    return { field: 'action', message: 'Escolha pelo menos uma ação: mover, transferir, avisar ou iniciar uma automação.' };
  }
  const target = targetsForTrigger(kind, options).find((item) => item.id === draft.targetStageId);
  if (draft.targetStageId && !target) return { field: 'target', message: 'Essa coluna não recebe mais leads desta regra. Escolha outra ou "Não mover".' };
  if (needsLostReason(kind, target) && !draft.lostReason.trim()) return { field: 'reason', message: 'Informe o motivo da perda.' };
  if (needsLostReason(kind, target) && draft.lostReason.trim().length > LOST_REASON_MAX_LENGTH) return { field: 'reason', message: 'O motivo da perda deve ter no máximo 300 caracteres.' };
  const known = (list: readonly MovementOption[], id: string) => list.some((item) => item.id === id);
  if (draft.assignUserId && !known(options.people, draft.assignUserId)) return { field: 'assign', message: 'Essa pessoa não está mais ativa na conta. Escolha outra.' };
  if (draft.notify && draft.notify !== NOTIFY_ASSIGNEE && !known(options.people, draft.notify)) return { field: 'notify', message: 'Essa pessoa não está mais ativa na conta. Escolha outra.' };
  if (draft.automationId && !known(options.automations, draft.automationId)) return { field: 'automation', message: 'Essa automação está desligada ou foi apagada. Escolha outra.' };
  return null;
}

function ruleFields(kind: StageMovementTriggerKind, draft: MovementDraft, options: MovementOptions) {
  const target = targetsForTrigger(kind, options).find((item) => item.id === draft.targetStageId);
  return {
    target_stage_id: draft.targetStageId || null,
    assign_user_id: draft.assignUserId || null,
    notify_target: draft.notify ? (draft.notify === NOTIFY_ASSIGNEE ? 'assignee' as const : 'user' as const) : null,
    notify_user_id: draft.notify && draft.notify !== NOTIFY_ASSIGNEE ? draft.notify : null,
    automation_id: draft.automationId || null,
    wait_minutes: kind === 'lead_silent' ? waitMinutes(draft) : null,
    // The reason only exists for a Lost destination of a lead in progress; elsewhere it is dropped.
    lost_reason: needsLostReason(kind, target) && draft.lostReason.trim() ? draft.lostReason.trim() : null,
    is_enabled: draft.enabled,
  };
}

/**
 * What saving would send, one request per trigger that differs from the saved rule.
 * A trigger that is off and has no saved rule sends nothing: there is no rule to create.
 * A saved rule that is turned off keeps its actions, so turning it on again restores them.
 */
export function planMovementChanges(
  /** The column (its id) or the scope the rules belong to. */
  owner: string | StageMovementScope,
  rules: readonly StageMovementRule[],
  drafts: MovementDrafts,
  options: MovementOptions,
): StageMovementRuleChange[] {
  const scope: StageMovementScope = typeof owner === 'string' ? { kind: 'stage', stageId: owner } : owner;
  const scoped: MovementOptions = { ...options, wholePipeline: scope.kind === 'pipeline' };
  const byKind = new Map(rules.map((rule) => [rule.trigger_kind, rule]));
  const changes: StageMovementRuleChange[] = [];
  for (const { kind } of triggersForOptions(scoped)) {
    const draft = drafts[kind];
    const rule = byKind.get(kind);
    if (!rule) {
      if (draft.enabled) {
        const fields = { trigger_kind: kind, ...ruleFields(kind, draft, options) };
        changes.push({ type: 'create', kind, input: scope.kind === 'stage' ? { stage_id: scope.stageId, ...fields } : { pipeline_id: scope.pipelineId, ...fields } });
      }
      continue;
    }
    if (!draft.enabled) {
      // Turning off never depends on the rest of the form being valid.
      if (rule.is_enabled) {
        changes.push({ type: 'update', kind, ruleId: rule.id, input: {
          target_stage_id: rule.target_stage_id, assign_user_id: rule.assign_user_id, notify_target: rule.notify_target,
          notify_user_id: rule.notify_target === 'user' ? rule.notify_user_id : null, automation_id: rule.automation_id,
          wait_minutes: rule.wait_minutes, lost_reason: rule.lost_reason, is_enabled: false, expected_revision: rule.revision,
        } });
      }
      continue;
    }
    const fields = ruleFields(kind, draft, options);
    const savedNotifyUser = rule.notify_target === 'user' ? rule.notify_user_id : null;
    if (!rule.is_enabled || fields.target_stage_id !== rule.target_stage_id || fields.assign_user_id !== rule.assign_user_id
      || fields.notify_target !== rule.notify_target || fields.notify_user_id !== savedNotifyUser || fields.automation_id !== rule.automation_id
      || fields.wait_minutes !== rule.wait_minutes || fields.lost_reason !== (rule.lost_reason ?? null)) {
      changes.push({ type: 'update', kind, ruleId: rule.id, input: { ...fields, expected_revision: rule.revision } });
    }
  }
  return changes;
}

/** Why a rule was not applied to a lead, in words for the manager. */
export function skipReasonLabel(reason: string | null | undefined) {
  switch (reason) {
    case 'lead_changed': return 'O lead já tinha saído da coluna';
    case 'actor_forbidden': return 'Quem ligou a regra perdeu o acesso';
    case 'target_unavailable': return 'A coluna de destino está indisponível';
    case 'lost_reason_required': return 'Falta o motivo da perda';
    case 'rate_limited': return 'Muitas ações seguidas no mesmo lead';
    case 'status_would_change': return 'O movimento mudaria o resultado do negócio';
    case 'assignee_unavailable': return 'A pessoa que receberia o lead não está mais ativa';
    case 'lead_in_pool': return 'O lead está no bolsão ou em uma fila que não permite transferir';
    case 'assign_refused':
    case 'assign_unavailable': return 'A transferência não foi aceita';
    case 'no_action': return 'A regra não tem nenhuma ação disponível';
    case 'move_refused': return 'O quadro recusou o movimento';
    default: return problemLabel(reason) ?? 'A regra não pôde ser aplicada';
  }
}

/** Why one complementary action (warning, automation) did not happen. Null for a reason this version does not know. */
export function problemLabel(problem: string | null | undefined): string | null {
  switch (problem) {
    case 'notify_no_assignee': return 'sem aviso: o lead não tem responsável';
    case 'notify_recipient_unavailable': return 'sem aviso: a pessoa não está mais ativa';
    case 'notify_failed': return 'o aviso não pôde ser gravado';
    case 'automation_unavailable': return 'a automação está desligada';
    case 'automation_already_running': return 'a automação já estava em andamento para este lead';
    case 'automation_runtime_unavailable': return 'as automações não estão rodando neste ambiente';
    case 'automation_failed': return 'a automação não pôde ser iniciada';
    default: return null;
  }
}

/** "há 5 min", "há 2 h", "há 3 dias"; older than a month shows the date. */
export function relativeTime(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return '';
  const minutes = Math.max(0, Math.floor((now.getTime() - then.getTime()) / 60_000));
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days <= 30) return `há ${days} ${days === 1 ? 'dia' : 'dias'}`;
  return then.toLocaleDateString('pt-BR');
}

/** One line under a saved rule: how much it already did. Empty before the first time. */
export function ruleActivitySummary(rule: StageMovementRule | undefined, now: Date = new Date()): string {
  if (!rule || rule.moved_count < 1) return '';
  const leads = rule.target_stage_id
    ? `${rule.moved_count} ${rule.moved_count === 1 ? 'lead movido' : 'leads movidos'}`
    : `aplicada a ${rule.moved_count} ${rule.moved_count === 1 ? 'lead' : 'leads'}`;
  const last = relativeTime(rule.last_moved_at, now);
  return last ? `${leads} · último ${last}` : leads;
}

/** What a rule did to a lead, action by action: "→ Perdido · transferido para Ana · aviso para Carla". */
export function activityActions(entry: StageMovementActivityEntry): string[] {
  const details = entry.details ?? {};
  const parts: string[] = [];
  if (entry.to_stage_id || entry.to_stage_name) parts.push(`→ ${entry.to_stage_name || 'outra coluna'}`);
  if (entry.outcome !== 'moved') return parts;
  if (details.assigned_user_name) parts.push(`transferido para ${details.assigned_user_name}`);
  if (details.notified_names?.length) parts.push(`aviso para ${details.notified_names.join(', ')}`);
  if (details.execution_id) parts.push(`automação ${details.automation_name || ''} iniciada`.replace('  ', ' '));
  for (const problem of details.problems ?? []) {
    const label = problemLabel(problem);
    if (label) parts.push(label);
  }
  return parts;
}

export function activityLine(entry: StageMovementActivityEntry, now: Date = new Date()): string {
  return [movementTriggerTitle(entry.trigger_kind), ...activityActions(entry), relativeTime(entry.created_at, now)].join(' · ').replace(' · → ', ' → ');
}
