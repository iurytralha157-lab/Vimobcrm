'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useAuth } from '@/contexts/AuthContext'
import { getGlobalSignOutSessionId } from '@/lib/auth/global-sign-out'
import {
  createStageMovementRule,
  listStageMovementActivity,
  listStageMovementRules,
  updateStageMovementRule,
  type StageMovementRule,
  type StageMovementRuleChange,
  type StageMovementRuleList,
  type StageMovementTriggerKind,
} from '@/lib/api/stage-movement-rules'
import { getStructuredErrorMessage } from '@/lib/api/vimob-error'

export type StageMovementSaveResult = {
  saved: StageMovementRule[]
  failed: { kind: StageMovementTriggerKind; message: string }[]
}

const rulesKey = (organizationId: string | null | undefined, userId: string | null | undefined, stageId: string) =>
  ['stage-movement-rules', organizationId, userId, stageId] as const
const activityKey = (organizationId: string | null | undefined, userId: string | null | undefined, stageId: string) =>
  ['stage-movement-activity', organizationId, userId, stageId] as const

/** The movement rules of a column and whether this environment evaluates them. */
export function useStageMovementRules(stageId: string, options: { enabled?: boolean } = {}) {
  const { activeOrganization, user } = useAuth()
  const organizationId = activeOrganization.organizationId
  return useQuery({
    queryKey: rulesKey(organizationId, user?.id, stageId),
    queryFn: ({ signal }) => listStageMovementRules(organizationId as string, stageId, signal),
    enabled: (options.enabled ?? true) && Boolean(organizationId && user?.id && stageId),
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  })
}

/** The latest automatic decisions about leads of a column. */
export function useStageMovementActivity(stageId: string, options: { enabled?: boolean } = {}) {
  const { activeOrganization, user } = useAuth()
  const organizationId = activeOrganization.organizationId
  return useQuery({
    queryKey: activityKey(organizationId, user?.id, stageId),
    queryFn: ({ signal }) => listStageMovementActivity(organizationId as string, stageId, signal),
    enabled: (options.enabled ?? true) && Boolean(organizationId && user?.id && stageId),
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  })
}

/**
 * Saves the triggers that changed, one request each. A trigger that fails does
 * not stop the others: the result says which were saved and why each failure
 * happened, so the screen keeps the drafts that still need attention.
 */
export function useSaveStageMovementRules(stageId: string) {
  const { activeOrganization, user, session } = useAuth()
  const organizationId = activeOrganization.organizationId
  const userId = user?.id ?? null
  const sessionId = getGlobalSignOutSessionId(session ?? null)
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (changes: readonly StageMovementRuleChange[]): Promise<StageMovementSaveResult> => {
      if (!organizationId || !userId) throw new Error('A sessão mudou. Reabra a configuração antes de continuar.')
      // The request is refused if another account or session took over this tab.
      const intent = { expectedUserId: userId, expectedSessionId: sessionId }
      const result: StageMovementSaveResult = { saved: [], failed: [] }
      for (const change of changes) {
        try {
          result.saved.push(change.type === 'create'
            ? await createStageMovementRule(organizationId, change.input, intent)
            : await updateStageMovementRule(organizationId, change.ruleId, change.input, intent))
        } catch (error) {
          result.failed.push({ kind: change.kind, message: getStructuredErrorMessage(error) || 'Não foi possível salvar esta regra.' })
        }
      }
      return result
    },
    onSuccess: (result) => {
      // Show what the server saved right away; the refetch below only adds the counters.
      queryClient.setQueryData<StageMovementRuleList>(rulesKey(organizationId, userId, stageId), (current) => {
        if (!current) return current
        const saved = new Map(result.saved.map((rule) => [rule.trigger_kind, rule]))
        const rules = current.rules.map((rule) => saved.get(rule.trigger_kind) ?? rule)
        for (const rule of result.saved) if (!rules.some((item) => item.trigger_kind === rule.trigger_kind)) rules.push(rule)
        return { ...current, rules }
      })
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: rulesKey(organizationId, userId, stageId) })
      void queryClient.invalidateQueries({ queryKey: activityKey(organizationId, userId, stageId) })
    },
  })
}
