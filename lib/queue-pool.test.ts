import assert from 'node:assert/strict';
import test from 'node:test';
import { canAssignFromLeadPool, canClaimQueuePool, isUnassignedLeadPool, leadPoolReasonLabel, toQueuePool } from './queue-pool';
import { apiQueuePoolSchema, queuePoolClaimInputSchema, queuePoolSchema } from '@/lib/validation/queue-runtime';
import { queuePoolClaimAttemptKey, reserveQueuePoolClaimAttempt } from './queue-pool-claim-attempt';
import { mergeLeadServerResponse } from './merge-lead-server-response';

const id = '11111111-1111-4111-8111-111111111111';
const pool = toQueuePool({ roundRobinId: id, episodeId: id, revision: 1, state: 'pool_ready', reason: 'queue_closed', canClaim: true })!;
test('claim requires genuine metadata and capability, never generic unassigned', () => {
  assert.equal(canClaimQueuePool({ id }), false);
  assert.equal(canClaimQueuePool({ id, queue_pool: pool }), false);
  assert.equal(canClaimQueuePool({ id, assigned_user_id: null, queue_pool: pool }), true);
  for (const state of ['pool_waiting', 'pool_ready', 'limit_exhausted']) assert.equal(canClaimQueuePool({ id, assigned_user_id: null, queue_pool: { ...pool, state } }), true);
  assert.equal(canClaimQueuePool({ id, assigned_user_id: null, queue_pool: { ...pool, can_claim: false } }), false);
  assert.equal(canClaimQueuePool({ id, assigned_user_id: null, queue_pool: { ...pool, state: 'manual_protected' } }), false);
  assert.equal(canClaimQueuePool({ id, queue_pool: pool, assigned_user_id: id }), false);
  assert.equal(toQueuePool(undefined), null);
  assert.equal(queuePoolClaimInputSchema.safeParse({ roundRobinId: id, episodeId: id, expectedRevision: 0 }).success, false);
});

test('uncertain retry reuses intention while changed episode, actor, SID or revision uses another', () => {
  const lead = { id, queue_pool: pool };
  const key = queuePoolClaimAttemptKey('org', 'actor', 'sid', lead);
  const attempts = new Map<string, string>(); let sequence = 0;
  assert.equal(reserveQueuePoolClaimAttempt(attempts, key, () => String(++sequence)), '1');
  assert.equal(reserveQueuePoolClaimAttempt(attempts, key, () => String(++sequence)), '1');
  for (const next of [queuePoolClaimAttemptKey('org', 'actor', 'new-sid', lead), queuePoolClaimAttemptKey('org', 'other', 'sid', lead), queuePoolClaimAttemptKey('org', 'actor', 'sid', { ...lead, queue_pool: { ...pool, revision: 2 } })]) assert.notEqual(next, key);
  assert.equal(sequence, 1);
});

test('canonical claimed read clears old pool metadata instead of keeping its action capability', () => {
  const before = { id, assigned_user_id: null as string | null, queue_pool: pool as typeof pool | null };
  const after = mergeLeadServerResponse(before, { id, assigned_user_id: id, queue_pool: null });
  assert.equal(after.queue_pool, null);
  assert.equal(canClaimQueuePool(after), false);
});

test('the unassigned pool is recognized by its kind, with or without a queue', () => {
  const withQueue = toQueuePool({ kind: 'unassigned', roundRobinId: id, episodeId: id, revision: 1, state: 'pool_waiting', reason: 'no_available_members', canClaim: true })!;
  const withoutQueue = toQueuePool({ kind: 'unassigned', roundRobinId: '', episodeId: id, revision: 1, state: 'pool_waiting', reason: 'no_matching_queue', canClaim: true, canAssign: true })!;
  assert.deepEqual([withQueue.kind, withQueue.round_robin_id, withQueue.can_assign], ['unassigned', id, undefined]);
  assert.deepEqual([withoutQueue.kind, withoutQueue.round_robin_id, withoutQueue.can_assign], ['unassigned', null, true]);
  for (const queue_pool of [withQueue, withoutQueue]) {
    assert.equal(queuePoolSchema.safeParse(queue_pool).success, true);
    assert.equal(isUnassignedLeadPool({ id, assigned_user_id: null, queue_pool }), true);
    assert.equal(canClaimQueuePool({ id, assigned_user_id: null, queue_pool }), true);
    assert.equal(isUnassignedLeadPool({ id, assigned_user_id: id, queue_pool }), false, 'a lead with an owner is not waiting');
  }
  assert.equal(canAssignFromLeadPool({ id, assigned_user_id: null, queue_pool: withQueue }), false);
  assert.equal(canAssignFromLeadPool({ id, assigned_user_id: null, queue_pool: withoutQueue }), true);
  assert.equal(canAssignFromLeadPool({ id, assigned_user_id: id, queue_pool: withoutQueue }), false);
  // The pool of a queue with a calendar keeps its own flow.
  assert.equal(isUnassignedLeadPool({ id, assigned_user_id: null, queue_pool: pool }), false);
  assert.equal(canAssignFromLeadPool({ id, assigned_user_id: null, queue_pool: { ...pool, can_assign: true } }), false);
  assert.equal(isUnassignedLeadPool(null), false);
});

test('a pool without a queue is accepted only for the unassigned pool', () => {
  const base = { episodeId: id, revision: 1, state: 'pool_ready', reason: 'queue_closed', canClaim: true };
  assert.equal(apiQueuePoolSchema.safeParse({ ...base, roundRobinId: '' }).success, false);
  assert.equal(apiQueuePoolSchema.safeParse({ ...base, roundRobinId: '', kind: 'unassigned' }).success, true);
  assert.equal(apiQueuePoolSchema.safeParse({ ...base, roundRobinId: 'not-a-queue', kind: 'unassigned' }).success, false);
  assert.equal(apiQueuePoolSchema.safeParse({ ...base, roundRobinId: id, kind: 'other' }).success, false);
  assert.equal(queuePoolSchema.safeParse({ round_robin_id: null, episode_id: id, revision: 1, state: 'pool_ready', reason: '', can_claim: true }).success, false);
  assert.equal(queuePoolClaimInputSchema.safeParse({ roundRobinId: '', episodeId: id, expectedRevision: 1 }).success, true);
  assert.equal(queuePoolClaimInputSchema.safeParse({ roundRobinId: 'x', episodeId: id, expectedRevision: 1 }).success, false);
});

test('the reason of the wait is told in plain words', () => {
  assert.equal(leadPoolReasonLabel('no_matching_queue'), 'Nenhuma fila de distribuição atende este lead.');
  assert.equal(leadPoolReasonLabel('no_available_members'), 'Não havia ninguém disponível na fila quando ele chegou.');
  assert.equal(leadPoolReasonLabel('queue_closed'), 'Ele chegou fora do horário da fila.');
  assert.equal(leadPoolReasonLabel(undefined), 'Não havia ninguém disponível na fila quando ele chegou.');
});
