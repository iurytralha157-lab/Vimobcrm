import { apiQueuePoolSchema, queuePoolSchema, type APIQueuePool, type QueuePool } from '@/lib/validation/queue-runtime';

export type QueuePoolLead = { id: string; organization_id?: string | null; assigned_user_id?: string | null; queue_pool?: QueuePool | null };

export function toQueuePool(value: APIQueuePool | null | undefined): QueuePool | null {
  if (value == null) return null;
  const parsed = apiQueuePoolSchema.parse(value);
  return {
    round_robin_id: parsed.roundRobinId || null, episode_id: parsed.episodeId,
    revision: parsed.revision, state: parsed.state, reason: parsed.reason,
    ...(parsed.enteredAt ? { entered_at: parsed.enteredAt } : {}),
    ...(parsed.nextActionAt ? { next_action_at: parsed.nextActionAt } : {}),
    can_claim: parsed.canClaim,
    ...(parsed.kind ? { kind: parsed.kind } : {}),
    ...(parsed.canAssign ? { can_assign: true } : {}),
  };
}

/**
 * The lead arrived, nobody was available, and it waits without an owner. It is
 * read-only until someone takes it. Presentation only: the server decides.
 */
export function isUnassignedLeadPool(lead: QueuePoolLead | null | undefined): boolean {
  return Boolean(lead && !lead.assigned_user_id && lead.queue_pool?.kind === 'unassigned');
}

/** An administrator may hand the pooled lead to someone or send it back to the queue. */
export function canAssignFromLeadPool(lead: QueuePoolLead | null | undefined): boolean {
  return isUnassignedLeadPool(lead) && lead?.queue_pool?.can_assign === true;
}

/** Why the lead is waiting, in the words shown to the team. */
export function leadPoolReasonLabel(reason: string | null | undefined): string {
  if (reason === 'no_matching_queue') return 'Nenhuma fila de distribuição atende este lead.';
  if (reason === 'queue_closed') return 'Ele chegou fora do horário da fila.';
  return 'Não havia ninguém disponível na fila quando ele chegou.';
}

/** This is presentation only. The server rechecks permission and CAS on claim. */
export function canClaimQueuePool(lead: QueuePoolLead): boolean {
  return lead.assigned_user_id === null && queuePoolSchema.safeParse(lead.queue_pool).success && lead.queue_pool?.can_claim === true && ['pool_waiting', 'pool_ready', 'limit_exhausted'].includes(lead.queue_pool.state);
}
