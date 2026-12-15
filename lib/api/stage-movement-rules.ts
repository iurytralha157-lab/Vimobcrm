import { z } from 'zod'

import { vimobAPIRequest, type VimobAPIRequestIntent } from './vimob-client'

export const STAGE_MOVEMENT_TRIGGER_KINDS = [
  'agent_contact',
  'lead_message',
  'appointment_scheduled',
  'appointment_completed',
  'appointment_no_show',
  'appointment_cancelled',
  'lead_silent',
  'deal_won',
  'deal_lost',
] as const

/** Who a rule warns: whoever is responsible for the lead, or one chosen person. */
export const STAGE_MOVEMENT_NOTIFY_TARGETS = ['assignee', 'user'] as const

const triggerKindSchema = z.enum(STAGE_MOVEMENT_TRIGGER_KINDS)
const notifyTargetSchema = z.enum(STAGE_MOVEMENT_NOTIFY_TARGETS)
const idSchema = z.string().uuid()

const ruleSchema = z.object({
  id: idSchema,
  organization_id: idSchema,
  // A rule belongs to a column (stage_id) or to a whole pipeline (pipeline_id).
  stage_id: idSchema.nullable(),
  pipeline_id: idSchema.nullable().default(null),
  trigger_kind: triggerKindSchema,
  // What the rule does. Every action is optional; a rule has at least one.
  target_stage_id: idSchema.nullable(),
  target_stage_name: z.string(),
  target_is_lost: z.boolean(),
  target_available: z.boolean(),
  assign_user_id: idSchema.nullable(),
  assign_user_name: z.string(),
  assign_user_available: z.boolean(),
  notify_target: notifyTargetSchema.nullable(),
  notify_user_id: idSchema.nullable(),
  notify_user_name: z.string(),
  notify_user_available: z.boolean(),
  automation_id: idSchema.nullable(),
  automation_name: z.string(),
  automation_available: z.boolean(),
  wait_minutes: z.number().int().nullable(),
  lost_reason: z.string().nullable(),
  is_enabled: z.boolean(),
  activated_at: z.string().nullable(),
  revision: z.number().int().min(1),
  moved_count: z.number().int().min(0),
  last_moved_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
})

const rulesResponseSchema = z.object({
  data: z.array(ruleSchema),
  runtime_available: z.boolean(),
  // Leads in progress in the column or in the pipeline, and how many leads one
  // "lead without answering" rule moves per hour.
  open_leads: z.number().int().min(0).nullable().default(null),
  silent_hourly_limit: z.number().int().min(1).nullable().default(null),
})
const ruleResponseSchema = z.object({ data: ruleSchema, runtime_available: z.boolean() })

const activityEntrySchema = z.object({
  id: idSchema,
  lead_id: idSchema,
  lead_name: z.string(),
  // A trigger added by a newer API must not break the list of an older screen.
  trigger_kind: z.string(),
  from_stage_id: idSchema,
  to_stage_id: idSchema.nullable(),
  to_stage_name: z.string(),
  // 'moved' means "the rule was applied", whatever its actions were.
  outcome: z.enum(['moved', 'skipped']),
  reason: z.string().nullable(),
  details: z.object({
    assigned_user_name: z.string().optional(),
    notified_names: z.array(z.string()).optional(),
    automation_name: z.string().optional(),
    execution_id: z.string().optional(),
    problems: z.array(z.string()).optional(),
  }).default({}),
  occurred_at: z.string(),
  created_at: z.string(),
})
const activityResponseSchema = z.object({ data: z.array(activityEntrySchema) })

const ruleFields = {
  target_stage_id: idSchema.nullable(),
  assign_user_id: idSchema.nullable(),
  notify_target: notifyTargetSchema.nullable(),
  notify_user_id: idSchema.nullable(),
  automation_id: idSchema.nullable(),
  wait_minutes: z.number().int().min(5).max(525_600).nullable(),
  lost_reason: z.string().trim().max(300).nullable(),
  is_enabled: z.boolean(),
}
const createInputSchema = z.union([
  z.object({ ...ruleFields, stage_id: idSchema, trigger_kind: triggerKindSchema }).strict(),
  z.object({ ...ruleFields, pipeline_id: idSchema, trigger_kind: triggerKindSchema }).strict(),
])
const updateInputSchema = z.object({ ...ruleFields, expected_revision: z.number().int().min(1) }).strict()

export type StageMovementTriggerKind = z.infer<typeof triggerKindSchema>
export type StageMovementNotifyTarget = z.infer<typeof notifyTargetSchema>
export type StageMovementRule = z.infer<typeof ruleSchema>
export type StageMovementActivityEntry = z.infer<typeof activityEntrySchema>
export type StageMovementRuleCreateInput = z.infer<typeof createInputSchema>
export type StageMovementRuleUpdateInput = z.infer<typeof updateInputSchema>
export type StageMovementRuleList = {
  rules: StageMovementRule[]
  runtimeAvailable: boolean
  /** Leads in progress in the column or in the pipeline; null when the API did not say. */
  openLeads: number | null
  silentHourlyLimit: number | null
}
/** What a set of rules belongs to: one column, or one whole pipeline. */
export type StageMovementScope =
  | { kind: 'stage'; stageId: string }
  | { kind: 'pipeline'; pipelineId: string }

export function stageMovementScopeKey(scope: StageMovementScope): string {
  return scope.kind === 'stage' ? `stage:${scope.stageId}` : `pipeline:${scope.pipelineId}`
}

function scopeQuery(scope: StageMovementScope) {
  return scope.kind === 'stage'
    ? { stageId: idSchema.parse(scope.stageId) }
    : { pipelineId: idSchema.parse(scope.pipelineId) }
}
/** One request of a save: create the rule of a trigger, or update the saved one. */
export type StageMovementRuleChange =
  | { type: 'create'; kind: StageMovementTriggerKind; input: StageMovementRuleCreateInput }
  | { type: 'update'; kind: StageMovementTriggerKind; ruleId: string; input: StageMovementRuleUpdateInput }

/** The movement rules of one column or of one pipeline, plus whether this environment evaluates them. */
export async function listStageMovementRules(organizationId: string, scope: StageMovementScope, signal?: AbortSignal): Promise<StageMovementRuleList> {
  const response = await vimobAPIRequest<unknown>('/v1/stage-movement-rules', {
    organizationId, signal, query: scopeQuery(scope),
  })
  const parsed = rulesResponseSchema.parse(response)
  return { rules: parsed.data, runtimeAvailable: parsed.runtime_available, openLeads: parsed.open_leads, silentHourlyLimit: parsed.silent_hourly_limit }
}

export async function createStageMovementRule(organizationId: string, input: StageMovementRuleCreateInput, intent?: VimobAPIRequestIntent): Promise<StageMovementRule> {
  const response = await vimobAPIRequest<unknown>('/v1/stage-movement-rules', {
    ...intent, method: 'POST', organizationId, body: createInputSchema.parse(input), retry: false,
  })
  return ruleResponseSchema.parse(response).data
}

export async function updateStageMovementRule(organizationId: string, ruleId: string, input: StageMovementRuleUpdateInput, intent?: VimobAPIRequestIntent): Promise<StageMovementRule> {
  const response = await vimobAPIRequest<unknown>(`/v1/stage-movement-rules/${idSchema.parse(ruleId)}`, {
    ...intent, method: 'PUT', organizationId, body: updateInputSchema.parse(input), retry: false,
  })
  return ruleResponseSchema.parse(response).data
}

/** The latest automatic decisions about leads of one column, or made by the rules of one pipeline. */
export async function listStageMovementActivity(organizationId: string, scope: StageMovementScope, signal?: AbortSignal): Promise<StageMovementActivityEntry[]> {
  const response = await vimobAPIRequest<unknown>('/v1/stage-movement-rules/activity', {
    organizationId, signal, query: { ...scopeQuery(scope), limit: 20 },
  })
  return activityResponseSchema.parse(response).data
}
