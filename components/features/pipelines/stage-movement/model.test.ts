import assert from 'node:assert/strict';
import test from 'node:test';
import type { StageMovementActivityEntry, StageMovementRule } from '@/lib/api/stage-movement-rules';
import {
  MOVEMENT_GROUPS,
  MOVEMENT_TRIGGERS,
  NOTIFY_ASSIGNEE,
  activityLine,
  draftFromRule,
  draftProblem,
  draftsFromRules,
  movementGroups,
  pipelineRuleHint,
  planMovementChanges,
  relativeTime,
  ruleActivitySummary,
  silenceReach,
  skipReasonLabel,
  splitWait,
  targetOptionLabel,
  targetsForTrigger,
  triggersForColumn,
  triggersForOptions,
  triggersForPipeline,
  waitMinutes,
  type MovementDraft,
  type MovementOptions,
  type MovementTarget,
} from './model';

const stage = '11111111-1111-4111-8111-111111111111';
const attending = '22222222-2222-4222-8222-222222222222';
const followUp = '33333333-3333-4333-8333-333333333333';
const lost = '44444444-4444-4444-8444-444444444444';
const won = '77777777-7777-4777-8777-777777777777';
const ana = '88888888-8888-4888-8888-888888888888';
const flow = '99999999-9999-4999-8999-999999999990';
const columns: MovementTarget[] = [
  { id: attending, name: 'Atendimento', isLost: false },
  { id: followUp, name: 'Follow-up', isLost: false },
  { id: lost, name: 'Perdido', isLost: true },
  { id: won, name: 'Ganho', isLost: false, isWon: true },
];
const targets: MovementOptions = { targets: columns, people: [{ id: ana, name: 'Ana' }], automations: [{ id: flow, name: 'Pós-venda' }], terminal: null };
const noActions = { assign_user_id: null, notify_target: null, notify_user_id: null, automation_id: null };
const rule = (overrides: Partial<StageMovementRule> = {}): StageMovementRule => ({
  id: '55555555-5555-4555-8555-555555555555', organization_id: '66666666-6666-4666-8666-666666666666', stage_id: stage, pipeline_id: null,
  trigger_kind: 'agent_contact', target_stage_id: attending, target_stage_name: 'Atendimento', target_is_lost: false, target_available: true,
  assign_user_id: null, assign_user_name: '', assign_user_available: true, notify_target: null, notify_user_id: null, notify_user_name: '',
  notify_user_available: true, automation_id: null, automation_name: '', automation_available: true,
  wait_minutes: null, lost_reason: null, is_enabled: true, activated_at: '2026-12-15T12:00:00Z', revision: 3, moved_count: 0, last_moved_at: null,
  created_at: '2026-12-15T12:00:00Z', updated_at: '2026-12-15T12:00:00Z', ...overrides,
});
const draft = (overrides: Partial<MovementDraft> = {}): MovementDraft => ({ enabled: true, targetStageId: attending, assignUserId: '', notify: '', automationId: '', waitValue: '', waitUnit: 'days', lostReason: '', ...overrides });

test('every trigger belongs to a listed group and appears once', () => {
  const groups = new Set(MOVEMENT_GROUPS.map((group) => group.id));
  assert.equal(new Set(MOVEMENT_TRIGGERS.map((trigger) => trigger.kind)).size, MOVEMENT_TRIGGERS.length);
  for (const trigger of MOVEMENT_TRIGGERS) assert.ok(groups.has(trigger.group), trigger.kind);
});

test('a Lost destination says so unless its name already does', () => {
  assert.equal(targetOptionLabel({ id: lost, name: 'Perdido', isLost: true }), 'Perdido');
  assert.equal(targetOptionLabel({ id: lost, name: 'Leads perdidos', isLost: true }), 'Leads perdidos');
  assert.equal(targetOptionLabel({ id: lost, name: 'Descarte', isLost: true }), 'Descarte (Perdido)');
  assert.equal(targetOptionLabel({ id: attending, name: 'Atendimento', isLost: false }), 'Atendimento');
});

test('the wait reads in the largest whole unit and converts back to the same minutes', () => {
  assert.deepEqual(splitWait(4320), { value: '3', unit: 'days' });
  assert.deepEqual(splitWait(120), { value: '2', unit: 'hours' });
  assert.deepEqual(splitWait(90), { value: '90', unit: 'minutes' });
  assert.deepEqual(splitWait(null), { value: '', unit: 'days' });
  for (const minutes of [5, 90, 120, 1440, 43200, 525600]) {
    const split = splitWait(minutes);
    assert.equal(waitMinutes({ waitValue: split.value, waitUnit: split.unit }), minutes);
  }
  for (const value of ['', ' ', '1,5', '-3', 'abc', '0']) assert.equal(waitMinutes({ waitValue: value, waitUnit: 'days' }), null, JSON.stringify(value));
});

test('a draft starts from the saved rule, and from "off" when there is none', () => {
  assert.deepEqual(draftFromRule(undefined), { enabled: false, targetStageId: '', assignUserId: '', notify: '', automationId: '', waitValue: '', waitUnit: 'days', lostReason: '' });
  assert.deepEqual(draftFromRule(rule({ trigger_kind: 'lead_silent', wait_minutes: 2880, target_stage_id: lost, lost_reason: 'Sem resposta' })),
    { enabled: true, targetStageId: lost, assignUserId: '', notify: '', automationId: '', waitValue: '2', waitUnit: 'days', lostReason: 'Sem resposta' });
  // A rule that only hands over and warns has no destination.
  assert.deepEqual(draftFromRule(rule({ trigger_kind: 'deal_lost', target_stage_id: null, assign_user_id: ana, notify_target: 'assignee', automation_id: flow })),
    { enabled: true, targetStageId: '', assignUserId: ana, notify: NOTIFY_ASSIGNEE, automationId: flow, waitValue: '', waitUnit: 'days', lostReason: '' });
  assert.equal(draftFromRule(rule({ notify_target: 'user', notify_user_id: ana })).notify, ana);
  const drafts = draftsFromRules([rule()]);
  assert.equal(drafts.agent_contact.enabled, true);
  assert.equal(drafts.lead_message.enabled, false);
  assert.equal(Object.keys(drafts).length, MOVEMENT_TRIGGERS.length);
});

test('each problem names the field the manager has to fix', () => {
  assert.equal(draftProblem('agent_contact', draft({ enabled: false, targetStageId: '' }), targets), null);
  assert.equal(draftProblem('agent_contact', draft(), targets), null);
  // A rule that is on does at least one thing; which one is up to the manager.
  assert.equal(draftProblem('agent_contact', draft({ targetStageId: '' }), targets)?.field, 'action');
  assert.equal(draftProblem('agent_contact', draft({ targetStageId: '', notify: NOTIFY_ASSIGNEE }), targets), null);
  assert.equal(draftProblem('deal_lost', draft({ targetStageId: '', assignUserId: ana }), targets), null);
  // A destination that was archived, or a Won column for a lead in progress, is not accepted.
  assert.equal(draftProblem('agent_contact', draft({ targetStageId: '99999999-9999-4999-8999-999999999999' }), targets)?.field, 'target');
  assert.equal(draftProblem('agent_contact', draft({ targetStageId: won }), targets)?.field, 'target');
  // A person or automation that left the lists has to be chosen again.
  assert.equal(draftProblem('agent_contact', draft({ assignUserId: flow }), targets)?.field, 'assign');
  assert.equal(draftProblem('agent_contact', draft({ notify: flow }), targets)?.field, 'notify');
  assert.equal(draftProblem('agent_contact', draft({ automationId: ana }), targets)?.field, 'automation');
  assert.equal(draftProblem('lead_silent', draft({ waitValue: '' }), targets)?.field, 'wait');
  assert.equal(draftProblem('lead_silent', draft({ waitValue: '4', waitUnit: 'minutes' }), targets)?.message, 'O prazo mínimo é de 5 minutos.');
  assert.equal(draftProblem('lead_silent', draft({ waitValue: '366', waitUnit: 'days' }), targets)?.message, 'O prazo máximo é de 365 dias.');
  assert.equal(draftProblem('lead_silent', draft({ waitValue: '5', waitUnit: 'minutes' }), targets), null);
  assert.equal(draftProblem('agent_contact', draft({ targetStageId: lost }), targets)?.field, 'reason');
  assert.equal(draftProblem('agent_contact', draft({ targetStageId: lost, lostReason: 'Sem resposta' }), targets), null);
  // A reason typed for a column that is not Lost is ignored, not refused.
  assert.equal(draftProblem('agent_contact', draft({ lostReason: 'x'.repeat(400) }), targets), null);
});

test('saving sends one request per trigger that really changed', () => {
  const saved = [rule()];
  const unchanged = draftsFromRules(saved);
  assert.deepEqual(planMovementChanges(stage, saved, unchanged, targets), []);

  // A trigger turned on for the first time is created.
  const created = planMovementChanges(stage, saved, { ...unchanged, lead_message: draft({ targetStageId: followUp }) }, targets);
  assert.deepEqual(created, [{ type: 'create', kind: 'lead_message', input: { stage_id: stage, trigger_kind: 'lead_message', target_stage_id: followUp, ...noActions, wait_minutes: null, lost_reason: null, is_enabled: true } }]);

  // A trigger that is off and was never saved creates nothing, whatever was typed.
  assert.deepEqual(planMovementChanges(stage, saved, { ...unchanged, lead_message: draft({ enabled: false, targetStageId: followUp }) }, targets), []);

  // Changing the destination updates with the revision that was read.
  assert.deepEqual(planMovementChanges(stage, saved, { ...unchanged, agent_contact: draft({ targetStageId: followUp }) }, targets),
    [{ type: 'update', kind: 'agent_contact', ruleId: saved[0].id, input: { target_stage_id: followUp, ...noActions, wait_minutes: null, lost_reason: null, is_enabled: true, expected_revision: 3 } }]);

  // Turning off keeps what was saved, so turning on again restores it, even if the form was left invalid.
  assert.deepEqual(planMovementChanges(stage, saved, { ...unchanged, agent_contact: draft({ enabled: false, targetStageId: '' }) }, targets),
    [{ type: 'update', kind: 'agent_contact', ruleId: saved[0].id, input: { target_stage_id: attending, ...noActions, wait_minutes: null, lost_reason: null, is_enabled: false, expected_revision: 3 } }]);

  // Turning a saved, disabled rule back on is a change even with the same destination.
  const disabled = [rule({ is_enabled: false })];
  assert.equal(planMovementChanges(stage, disabled, { ...draftsFromRules(disabled), agent_contact: draft() }, targets).length, 1);
  assert.deepEqual(planMovementChanges(stage, disabled, draftsFromRules(disabled), targets), []);
});

test('silence and Lost destinations carry their own fields', () => {
  const silent = planMovementChanges(stage, [], { ...draftsFromRules([]), lead_silent: draft({ targetStageId: lost, waitValue: '30', waitUnit: 'days', lostReason: '  Sem resposta  ' }) }, targets);
  assert.deepEqual(silent, [{ type: 'create', kind: 'lead_silent', input: { stage_id: stage, trigger_kind: 'lead_silent', target_stage_id: lost, ...noActions, wait_minutes: 43200, lost_reason: 'Sem resposta', is_enabled: true } }]);
  // The reason is dropped when the destination is not a Lost column; the wait when the trigger is not silence.
  const contact = planMovementChanges(stage, [], { ...draftsFromRules([]), agent_contact: draft({ waitValue: '3', lostReason: 'Sem resposta' }) }, targets);
  assert.deepEqual(contact[0].input, { stage_id: stage, trigger_kind: 'agent_contact', target_stage_id: attending, ...noActions, wait_minutes: null, lost_reason: null, is_enabled: true });
  // Changing only the wait of a saved silence rule is a change.
  const saved = [rule({ trigger_kind: 'lead_silent', wait_minutes: 4320, target_stage_id: followUp })];
  const changed = planMovementChanges(stage, saved, { ...draftsFromRules(saved), lead_silent: draft({ targetStageId: followUp, waitValue: '5', waitUnit: 'days' }) }, targets);
  assert.equal(changed.length, 1);
  assert.equal(changed[0].input.wait_minutes, 7200);
});

test('won and lost triggers put a closed lead in its place and never change its result', () => {
  // A lead in progress never goes to Won; a won lead never goes to Lost, nor a lost lead to Won.
  assert.deepEqual(targetsForTrigger('agent_contact', targets).map((item) => item.name), ['Atendimento', 'Follow-up', 'Perdido']);
  assert.deepEqual(targetsForTrigger('deal_won', targets).map((item) => item.name), ['Atendimento', 'Follow-up', 'Ganho']);
  assert.deepEqual(targetsForTrigger('deal_lost', targets).map((item) => item.name), ['Atendimento', 'Follow-up', 'Perdido']);
  // A lost lead already carries its own reason: the rule does not ask for another.
  assert.equal(draftProblem('deal_lost', draft({ targetStageId: lost }), targets), null);
  const moveLost = planMovementChanges(stage, [], { ...draftsFromRules([]), deal_lost: draft({ targetStageId: lost, lostReason: 'ignorado' }) }, targets);
  assert.equal(moveLost[0].input.lost_reason, null);
  assert.equal(targetOptionLabel({ id: won, name: 'Fechado', isLost: false, isWon: true }), 'Fechado (Ganho)');

  // A Won or Lost column only reacts to its own result, and nothing leaves it on its own.
  assert.deepEqual(triggersForColumn('won').map((trigger) => trigger.kind), ['deal_won']);
  assert.deepEqual(triggersForColumn('lost').map((trigger) => trigger.kind), ['deal_lost']);
  assert.equal(triggersForColumn(null).length, MOVEMENT_TRIGGERS.length);
  const inLost: MovementOptions = { ...targets, terminal: 'lost' };
  assert.deepEqual(targetsForTrigger('deal_lost', inLost), []);
  assert.equal(draftProblem('deal_lost', draft({ targetStageId: attending }), inLost)?.field, 'target');
  // A draft of a trigger the column does not offer is never sent.
  assert.deepEqual(planMovementChanges(stage, [], { ...draftsFromRules([]), agent_contact: draft(), deal_lost: draft({ targetStageId: '', notify: ana }) }, inLost),
    [{ type: 'create', kind: 'deal_lost', input: { stage_id: stage, trigger_kind: 'deal_lost', target_stage_id: null, assign_user_id: null, notify_target: 'user', notify_user_id: ana, automation_id: null, wait_minutes: null, lost_reason: null, is_enabled: true } }]);
});

test('every action of a rule is saved, and changing one of them is a change', () => {
  const all = planMovementChanges(stage, [], { ...draftsFromRules([]), deal_won: draft({ targetStageId: won, assignUserId: ana, notify: NOTIFY_ASSIGNEE, automationId: flow }) }, targets);
  assert.deepEqual(all[0].input, { stage_id: stage, trigger_kind: 'deal_won', target_stage_id: won, assign_user_id: ana, notify_target: 'assignee', notify_user_id: null, automation_id: flow, wait_minutes: null, lost_reason: null, is_enabled: true });

  const saved = [rule({ trigger_kind: 'deal_lost', target_stage_id: lost, assign_user_id: ana, notify_target: 'user', notify_user_id: ana, automation_id: flow })];
  assert.deepEqual(planMovementChanges(stage, saved, draftsFromRules(saved), targets), []);
  for (const change of [{ assignUserId: '' }, { notify: NOTIFY_ASSIGNEE }, { notify: '' }, { automationId: '' }, { targetStageId: '' }]) {
    const planned = planMovementChanges(stage, saved, { ...draftsFromRules(saved), deal_lost: { ...draftsFromRules(saved).deal_lost, ...change } }, targets);
    assert.equal(planned.length, 1, JSON.stringify(change));
  }
  // Turning off keeps every saved action.
  const off = planMovementChanges(stage, saved, { ...draftsFromRules(saved), deal_lost: draft({ enabled: false, targetStageId: '' }) }, targets);
  assert.deepEqual(off[0].input, { target_stage_id: lost, assign_user_id: ana, notify_target: 'user', notify_user_id: ana, automation_id: flow, wait_minutes: null, lost_reason: null, is_enabled: false, expected_revision: 3 });
});

test('times and summaries read in plain words', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  assert.equal(relativeTime('2026-12-15T11:59:40Z', now), 'agora');
  assert.equal(relativeTime('2026-12-15T11:55:00Z', now), 'há 5 min');
  assert.equal(relativeTime('2026-12-15T10:00:00Z', now), 'há 2 h');
  assert.equal(relativeTime('2026-12-14T12:00:00Z', now), 'há 1 dia');
  assert.equal(relativeTime('2026-12-12T12:00:00Z', now), 'há 3 dias');
  assert.equal(relativeTime(null, now), '');
  assert.equal(relativeTime('not a date', now), '');
  // A clock slightly ahead of the server never shows a negative time.
  assert.equal(relativeTime('2026-12-15T12:00:30Z', now), 'agora');

  assert.equal(ruleActivitySummary(undefined, now), '');
  assert.equal(ruleActivitySummary(rule(), now), '');
  assert.equal(ruleActivitySummary(rule({ moved_count: 1, last_moved_at: '2026-12-15T11:55:00Z' }), now), '1 lead movido · último há 5 min');
  assert.equal(ruleActivitySummary(rule({ moved_count: 12, last_moved_at: null }), now), '12 leads movidos');
  assert.equal(ruleActivitySummary(rule({ target_stage_id: null, moved_count: 2, last_moved_at: null }), now), 'aplicada a 2 leads');

  const entry: StageMovementActivityEntry = { id: stage, lead_id: stage, lead_name: 'Ana', trigger_kind: 'agent_contact', from_stage_id: stage, to_stage_id: attending, to_stage_name: 'Atendimento', outcome: 'moved', reason: null, details: {}, occurred_at: '2026-12-15T11:55:00Z', created_at: '2026-12-15T11:55:00Z' };
  assert.equal(activityLine(entry, now), 'Corretor fez contato → Atendimento · há 5 min');
  assert.equal(activityLine({ ...entry, trigger_kind: 'from_a_newer_api', to_stage_name: '' }, now), 'Regra da coluna → outra coluna · há 5 min');
  // Every action that happened is named; one that could not happen says why.
  assert.equal(activityLine({ ...entry, trigger_kind: 'deal_lost', to_stage_name: 'Perdido', details: { assigned_user_name: 'Ana', notified_names: ['Carla'] } }, now),
    'Lead marcado como perdido → Perdido · transferido para Ana · aviso para Carla · há 5 min');
  assert.equal(activityLine({ ...entry, trigger_kind: 'deal_won', to_stage_id: null, to_stage_name: '', details: { automation_name: 'Pós-venda', execution_id: 'x' } }, now),
    'Lead marcado como ganho · automação Pós-venda iniciada · há 5 min');
  assert.equal(activityLine({ ...entry, trigger_kind: 'deal_won', to_stage_name: 'Ganho', details: { automation_name: 'Pós-venda', problems: ['automation_already_running'] } }, now),
    'Lead marcado como ganho → Ganho · a automação já estava em andamento para este lead · há 5 min');
  assert.equal(skipReasonLabel('actor_forbidden'), 'Quem ligou a regra perdeu o acesso');
  assert.equal(skipReasonLabel('notify_no_assignee'), 'sem aviso: o lead não tem responsável');
  assert.equal(skipReasonLabel('something_new'), 'A regra não pôde ser aplicada');
});

test('a whole pipeline offers only the triggers that mean the same in any column', () => {
  const kinds = triggersForPipeline().map((trigger) => trigger.kind);
  assert.deepEqual(kinds, ['appointment_scheduled', 'appointment_completed', 'appointment_no_show', 'appointment_cancelled', 'lead_silent', 'deal_won', 'deal_lost']);
  assert.deepEqual(triggersForOptions({ wholePipeline: true }).map((trigger) => trigger.kind), kinds);
  assert.equal(triggersForOptions({ terminal: null }).length, MOVEMENT_TRIGGERS.length);
  // The words of a column ("nesta coluna") are not used for the pipeline.
  for (const trigger of triggersForPipeline()) assert.doesNotMatch(trigger.description, /nesta coluna/);
  for (const group of movementGroups(true)) assert.doesNotMatch(group.description, /nesta coluna|na coluna sem/);
  assert.deepEqual(movementGroups(false), MOVEMENT_GROUPS);
});

test('saving the rules of a pipeline creates rules of the pipeline, never of a column', () => {
  const pipeline = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const scope = { kind: 'pipeline', pipelineId: pipeline } as const;
  const drafts = { ...draftsFromRules([]), appointment_scheduled: draft({ targetStageId: followUp }), agent_contact: draft({ targetStageId: attending }) };
  const created = planMovementChanges(scope, [], drafts, targets);
  // "O corretor fez contato" is per column: a draft of it is ignored here.
  assert.equal(created.length, 1);
  assert.equal(created[0].type, 'create');
  assert.deepEqual(created[0].type === 'create' ? created[0].input : null, {
    pipeline_id: pipeline, trigger_kind: 'appointment_scheduled', target_stage_id: followUp, ...noActions, wait_minutes: null, lost_reason: null, is_enabled: true,
  });
  // The same call with a column id still creates a rule of the column.
  const column = planMovementChanges({ kind: 'stage', stageId: stage }, [], { ...draftsFromRules([]), appointment_scheduled: draft({ targetStageId: followUp }) }, targets);
  assert.equal(column[0].type === 'create' && 'stage_id' in column[0].input ? column[0].input.stage_id : null, stage);
  // A saved rule of the pipeline is updated by its id, whatever the owner.
  const saved = [rule({ stage_id: null, pipeline_id: pipeline, trigger_kind: 'deal_lost', target_stage_id: lost, target_stage_name: 'Perdido', target_is_lost: true })];
  assert.deepEqual(planMovementChanges(scope, saved, draftsFromRules(saved), targets), []);
  const off = planMovementChanges(scope, saved, { ...draftsFromRules(saved), deal_lost: { ...draftsFromRules(saved).deal_lost, enabled: false } }, targets);
  assert.equal(off.length, 1);
  assert.equal(off[0].type, 'update');
});

test('the time rule says how many leads it would watch and how fast it moves them', () => {
  assert.equal(silenceReach(null, 100, false), null);
  assert.equal(silenceReach(undefined, 100, true), null);
  assert.equal(silenceReach(0, 100, false), 'Esta coluna tem nenhum lead em andamento agora. A regra move no máximo 100 leads por hora.');
  assert.equal(silenceReach(1, 100, false), 'Esta coluna tem 1 lead em andamento agora. Quem ficar sem responder pelo prazo entra na regra. A regra move no máximo 100 leads por hora.');
  assert.equal(silenceReach(7291, 100, true), 'Este funil tem 7.291 leads em andamento agora. Quem ficar sem responder pelo prazo entra na regra. A regra move no máximo 100 leads por hora.');
  assert.equal(silenceReach(12, null, false), 'Esta coluna tem 12 leads em andamento agora. Quem ficar sem responder pelo prazo entra na regra.');
});

test('a column says when the rule of the pipeline already answers for a trigger', () => {
  assert.equal(pipelineRuleHint(undefined, false), null);
  assert.equal(pipelineRuleHint({ is_enabled: false, target_stage_id: followUp, target_stage_name: 'Follow-up' }, false), null);
  assert.equal(
    pipelineRuleHint({ is_enabled: true, target_stage_id: followUp, target_stage_name: 'Follow-up' }, false),
    'O funil tem uma regra ligada para este gatilho: mover para Follow-up. Ela já vale nesta coluna; se você ligar uma aqui, passa a valer a daqui.',
  );
  assert.equal(
    pipelineRuleHint({ is_enabled: true, target_stage_id: followUp, target_stage_name: 'Follow-up' }, true),
    'O funil também tem regra para este gatilho: mover para Follow-up. Nesta coluna vale a regra daqui.',
  );
  // In the destination column itself the rule of the pipeline moves nobody.
  assert.equal(
    pipelineRuleHint({ is_enabled: true, target_stage_id: followUp, target_stage_name: 'Follow-up' }, false, followUp),
    'O funil manda para esta coluna os leads de outras colunas quando isso acontece. Quem já está aqui não é movido por essa regra.',
  );
  assert.match(pipelineRuleHint({ is_enabled: true, target_stage_id: followUp, target_stage_name: 'Follow-up' }, false, attending) ?? '', /mover para Follow-up/);
  // A rule of the pipeline that only warns has no destination to name.
  assert.equal(
    pipelineRuleHint({ is_enabled: true, target_stage_id: null, target_stage_name: '' }, false),
    'O funil tem uma regra ligada para este gatilho. Ela já vale nesta coluna; se você ligar uma aqui, passa a valer a daqui.',
  );
});
