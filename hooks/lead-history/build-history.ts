import { dedupeActivityEvents, isStageChangeTriggerActivity } from './activity-deduplication';
import { auditContent, auditEventType, auditVisibleKeys, visibleAuditData } from './audit';
import { extractMetaCreative, extractMetaFormAnswers, extractWebhookFormAnswers } from './forms';
import { asMetadata, metadataRecord, metadataString, metadataNumber } from './metadata';
import { historyTimesMatch, sameHistoryOccurrence } from './occurrence';
import { mergeQueueHistory } from './queue-events';
import { consolidateReentryProjection } from './reentry-deduplication';
import { initialHistoryRepresentations } from './initial-history-deduplication';
import { getAgendaHistoryPresentation } from './agenda-history';
import { compareServerRevisions } from '@/lib/compare-server-revisions';
import {
  ACTIVITY_ONLY_TYPES,
  TIMELINE_AUTHORITY_TYPES,
  buildContent,
  stageMovementRuleDetail,
  buildLabel,
  sourceLabel,
} from './presentation';
import type {
  ActivityEventRow,
  AssignmentLogRow,
  DistributionLogRow,
  HistoryActor,
  HistoryMetadata,
  LeadHistoryFormatters,
  LeadHistoryRaw,
  UnifiedHistoryEvent,
} from './types';

function isSameLegacyRedistribution(assignment: AssignmentLogRow, distribution: DistributionLogRow) {
  return assignment.reason === 'auto_redistribution' && distribution.reason === assignment.reason
    && Boolean(assignment.new_user_id && assignment.old_user_id)
    && assignment.new_user_id === distribution.assigned_user_id
    && assignment.old_user_id === metadataString(asMetadata(distribution.metadata).previous_user_id)
    && (!assignment.round_robin_id || assignment.round_robin_id === distribution.round_robin_id)
    && compareServerRevisions(assignment.created_at, distribution.created_at) === 0;
}

function isSameRedistributionActivity(activity: ActivityEventRow, distribution: DistributionLogRow) {
  const record = asMetadata(activity.metadata);
  const details = asMetadata(distribution.metadata);
  const from = metadataString(record.from_user_id);
  const to = metadataString(record.to_user_id);
  const queue = metadataString(record.round_robin_id);
  const activityId = metadataString(record.distribution_event_id);
  const distributionId = metadataString(details.distribution_event_id);
  return activity.type === 'lead_auto_redistributed' && distribution.reason === 'auto_redistribution'
    && Boolean(from && to && queue)
    && from === metadataString(details.previous_user_id) && to === distribution.assigned_user_id && queue === distribution.round_robin_id
    && (!activityId || !distributionId || activityId === distributionId)
    && compareServerRevisions(activity.created_at, distribution.created_at) === 0;
}

function unavailableDistributionLabel(queueName: string | null) {
  return queueName
    ? `Tentativa de distribuição via "${queueName}": nenhum responsável disponível`
    : 'Tentativa de distribuição: nenhum responsável disponível';
}

export function buildLeadHistory(
  raw: LeadHistoryRaw,
  leadId: string,
  formatters: LeadHistoryFormatters,
): UnifiedHistoryEvent[] {
  const timelineEvents = raw.timelineEvents || [];
  const activityEvents = raw.activityEvents || [];
  const entryEvents = raw.entryEvents || [];
  const lead = raw.lead || null;
  const leadMeta = raw.leadMeta || null;
  const distributionLogs = raw.distributionLogs || [];
  const assignmentLogs = raw.assignmentLogs || [];
  const auditLogs = raw.auditLogs || [];
  const incomplete = raw.historyCoverage?.complete === false;
  const canonicalPresence = raw.historyCoverage?.canonicalPresence;

  // Collect all user IDs that need resolution from metadata
  const userIdsToResolve = new Set<string>();
  [...timelineEvents, ...activityEvents].forEach((event) => {
    const meta = asMetadata(event.metadata);
    const userId = metadataString(meta.user_id);
    const toUserId = metadataString(meta.to_user_id);
    const fromUserId = metadataString(meta.from_user_id);
    if (userId) userIdsToResolve.add(userId);
    if (toUserId) userIdsToResolve.add(toUserId);
    if (fromUserId) userIdsToResolve.add(fromUserId);
    if (event.user_id) userIdsToResolve.add(event.user_id);
    if ('actor_user_id' in event && event.actor_user_id) userIdsToResolve.add(event.actor_user_id);
  });
  distributionLogs.forEach((log) => {
    if (log.assigned_user_id && typeof log.assigned_user_id === 'string') userIdsToResolve.add(log.assigned_user_id);
  });
  assignmentLogs.forEach((log) => {
    if (log.old_user_id) userIdsToResolve.add(log.old_user_id);
    if (log.new_user_id) userIdsToResolve.add(log.new_user_id);
    if (log.created_by) userIdsToResolve.add(log.created_by);
  });
  auditLogs.forEach((log) => {
    if (log.user_id) userIdsToResolve.add(log.user_id);
    const oldAssignee = metadataString(asMetadata(log.old_data).assigned_user_id);
    const newAssignee = metadataString(asMetadata(log.new_data).assigned_user_id);
    if (oldAssignee) userIdsToResolve.add(oldAssignee);
    if (newAssignee) userIdsToResolve.add(newAssignee);
  });
  if (lead?.assigned_user_id) userIdsToResolve.add(lead.assigned_user_id);

  // Resolve users
  const userMap = new Map<string, HistoryActor>();
  if (userIdsToResolve.size > 0) {
    (raw.users || []).forEach((user) => {
      if (!userIdsToResolve.has(user.id)) return;
      userMap.set(user.id, {
        id: user.id,
        name: user.name || 'Usuário',
        avatar_url: user.avatar_url || null,
      });
    });
  }

  const dedupedActivityEvents = dedupeActivityEvents(activityEvents);
  const initialRepresentations = initialHistoryRepresentations({ ...raw, activityEvents: dedupedActivityEvents }, leadId);

  // Build unified events from timeline
  const timelineMapped: UnifiedHistoryEvent[] = timelineEvents.map((event) => {
    const meta = asMetadata(event.metadata);
    const distributionFailureReason = metadataString(meta.reason);
    const isPendingDistribution = (event.event_type === 'lead_assigned' || event.event_type === 'lead_distribution_pending')
      && (distributionFailureReason === 'no_available_members' || distributionFailureReason === 'no_matching_queue')
      && !metadataString(meta.assigned_user_id)
      && !metadataString(meta.to_user_id);
    const distributionQueueName = metadataString(meta.distribution_queue_name) || metadataString(meta.queue_name);
    const actorId = event.user_id || event.actor_user_id;
    // Queue distribution persists the recipient in user_id, not the initiator.
    const isQueueDistribution = event.event_type === 'lead_assigned'
      && Boolean(metadataString(meta.queue_id) || metadataString(meta.distribution_queue_id)
        || metadataString(meta.distribution_type) === 'canonical_round_robin');
    const actor = !isQueueDistribution && !isPendingDistribution && actorId ? (userMap.get(actorId) || null) : null;
    const responseSeconds = metadataNumber(meta.response_seconds);
    const isAttendanceJoin = event.event_type === 'whatsapp_attendance_joined';
    const agenda = getAgendaHistoryPresentation(event.event_type, meta, { description: event.description, timeZone: formatters.timeZone });

    return {
      id: `timeline-${event.id}`,
      type: event.event_type,
      label: isAttendanceJoin
        ? event.title?.trim() || `${actor?.name || 'Usuário'} entrou no atendimento`
        : isPendingDistribution
          ? distributionFailureReason === 'no_available_members'
            ? unavailableDistributionLabel(distributionQueueName)
            : 'Nenhuma fila de distribuição compatível'
          : agenda?.label || buildLabel(event.event_type, meta),
      content: isAttendanceJoin || isPendingDistribution ? undefined : agenda ? agenda.content : buildContent(event.event_type, meta, formatters),
      timestamp: event.event_at || event.created_at || new Date().toISOString(),
      actor: actor ? { id: actor.id, name: actor.name, avatar_url: actor.avatar_url } : null,
      source: 'timeline' as const,
      metadata: meta,
      channel: event.channel || metadataString(meta.channel),
      isAutomation: isQueueDistribution || isPendingDistribution || Boolean(event.is_automation),
      sourceOrigin: metadataString(meta.source) || metadataString(meta.source_label),
      webhookName: metadataString(meta.webhook_name) || metadataString(meta.form_name),
      firstResponseSeconds: event.event_type === 'first_response' ? responseSeconds : null,
    };
  });

  // Track which timeline types exist for deduplication
  const timelineTypesPresent = new Set(timelineEvents.map((event) => event.event_type));
  const activityTypesPresent = new Set(dedupedActivityEvents.map((activity) => activity.type));

  // Enrich timeline lead_created with webhook_name from activity if missing
  const activityLeadCreated = dedupedActivityEvents.find((activity) => activity.type === 'lead_created');
  timelineMapped.forEach((event) => {
    if (event.type === 'lead_created' && !event.webhookName && activityLeadCreated) {
      const actMeta = asMetadata(activityLeadCreated.metadata);
      const wn = metadataString(actMeta.webhook_name) || metadataString(actMeta.form_name);
      if (wn) {
        event.webhookName = wn;
        // Re-build label with enriched metadata
        event.label = buildLabel('lead_created', { ...asMetadata(event.metadata), webhook_name: wn });
      }
    }
  });

  // Build unified events from activities (with deduplication)
  const activityMapped: UnifiedHistoryEvent[] = dedupedActivityEvents
    .filter((activity) => {
      if (activity.type === 'lead_created') return !initialRepresentations.creationActivityIds.has(activity.id);
      if (activity.type === 'lead_auto_redistributed') {
        const matches = distributionLogs.filter(distribution => isSameRedistributionActivity(activity, distribution));
        if (matches.length === 1 && dedupedActivityEvents.filter(other => isSameRedistributionActivity(other, matches[0])).length === 1) return false;
      }
      if (activity.type === 'assignee_changed') {
        const targetId = metadataString(asMetadata(activity.metadata).to_user_id);
        const activityTime = new Date(activity.created_at).getTime();
        // The lead update trigger attributes automatic moves to the recipient
        // when there is no auth user. The queue record is the authoritative event.
        if (targetId && Number.isFinite(activityTime)) {
          const sameQueueAssignment = timelineMapped.some((event) => {
            const metadata = asMetadata(event.metadata);
            return event.type === 'lead_assigned' && event.isAutomation
              && (metadataString(metadata.assigned_user_id) || metadataString(metadata.to_user_id)) === targetId
              && Math.abs(new Date(event.timestamp).getTime() - activityTime) <= 5_000;
          }) || distributionLogs.some((log) => log.assigned_user_id === targetId
            && Math.abs(new Date(log.created_at).getTime() - activityTime) <= 5_000);
          if (sameQueueAssignment) return false;
        }
      }
      // Always include activity-only types
      if (ACTIVITY_ONLY_TYPES.has(activity.type)) return true;
      if (activity.type === 'lead_reentry' && asMetadata(activity.metadata).entry_type === 'manual_reentry') return true;
      if (TIMELINE_AUTHORITY_TYPES.has(activity.type) && timelineEvents.some((event) => sameHistoryOccurrence({
        id: activity.id, type: activity.type, timestamp: activity.created_at,
        actorId: isStageChangeTriggerActivity(activity) ? null : activity.user_id,
        content: activity.content, metadata: activity.metadata,
      }, {
        id: event.id, type: event.event_type, timestamp: event.event_at || event.created_at,
        actorId: event.actor_user_id || event.user_id, content: event.description, metadata: event.metadata,
      }))) return false;
      return true;
    })
    .map((activity) => {
      const meta = asMetadata(activity.metadata);
      const actorId = activity.user_id;
      const actorFromQuery = activity.user;
      const actor = isStageChangeTriggerActivity(activity)
        ? null
        : actorFromQuery || (actorId ? userMap.get(actorId) || null : null);
      const agenda = getAgendaHistoryPresentation(activity.type, meta, { content: activity.content, timeZone: formatters.timeZone });

      return {
        id: `activity-${activity.id}`,
        type: activity.type,
        label: agenda?.label || buildLabel(activity.type, meta),
        content: agenda ? agenda.content : activity.type === 'property_interests_changed'
          ? buildContent(activity.type, meta, formatters)
          : stageMovementRuleDetail(meta) || activity.content || buildContent(activity.type, meta, formatters),
        timestamp: activity.created_at,
        actor: actor ? { id: actor.id, name: actor.name, avatar_url: actor.avatar_url || undefined } : null,
        source: 'activity' as const,
        metadata: meta,
        channel: metadataString(meta.channel),
        isAutomation: Boolean(meta.is_automation) || activity.type.startsWith('automation_'),
      };
    });

  const metaFormAnswerMapped: UnifiedHistoryEvent[] = dedupedActivityEvents.flatMap((activity) => {
    if (activity.type !== 'lead_created' && activity.type !== 'lead_reentry') return [];
    const meta = asMetadata(activity.metadata);
    const source = metadataString(meta.source);
    const sourceType = metadataString(meta.source_type);
    if (source !== 'meta' && sourceType !== 'meta_lead_ads') return [];

    const baseTime = new Date(activity.created_at).getTime();
    return extractMetaFormAnswers(meta).map((answer, index) => {
      const timestamp = Number.isFinite(baseTime)
        ? new Date(baseTime + index + 1).toISOString()
        : activity.created_at;
      const answerMetadata: HistoryMetadata = {
        source: 'meta',
        source_type: 'meta_lead_ads',
        question: answer.question,
        answer: answer.answer,
        form_name: metadataString(meta.form_name),
        form_id: metadataString(meta.form_id),
        leadgen_id: metadataString(meta.leadgen_id),
      };

      return {
        id: `meta-answer-${activity.id}-${index}`,
        type: 'meta_form_answer',
        label: buildLabel('meta_form_answer', answerMetadata),
        content: answer.answer,
        timestamp,
        actor: null,
        source: 'activity' as const,
        metadata: answerMetadata,
        channel: 'meta',
        isAutomation: false,
        sourceOrigin: 'meta',
      };
    });
  });

  const webhookFormAnswerMappedFromActivities: UnifiedHistoryEvent[] = dedupedActivityEvents.flatMap((activity) => {
    if (activity.type !== 'lead_created' && activity.type !== 'lead_reentry') return [];
    const meta = asMetadata(activity.metadata);
    const source = metadataString(meta.source);
    const sourceType = metadataString(meta.source_type);
    const payload = metadataRecord(meta.payload);
    const isWebhook = source === 'generic_webhook' || source === 'webhook' || sourceType === 'generic_webhook' || !!payload;
    if (!isWebhook) return [];

    const baseTime = new Date(activity.created_at).getTime();
    return extractWebhookFormAnswers(meta).map((answer, index) => {
      const timestamp = Number.isFinite(baseTime)
        ? new Date(baseTime + index + 1).toISOString()
        : activity.created_at;
      const answerMetadata: HistoryMetadata = {
        source: 'webhook',
        source_type: 'generic_webhook',
        question: answer.question,
        answer: answer.answer,
        webhook_name: metadataString(meta.webhook_name),
        webhook_id: metadataString(meta.webhook_id),
        form_name: metadataString(meta.form_name) || metadataString(meta.webhook_name),
      };

      return {
        id: `webhook-answer-${activity.id}-${index}`,
        type: 'webhook_form_answer',
        label: buildLabel('webhook_form_answer', answerMetadata),
        content: answer.answer,
        timestamp,
        actor: null,
        source: 'activity' as const,
        metadata: answerMetadata,
        channel: 'webhook',
        isAutomation: false,
        sourceOrigin: 'webhook',
      };
    });
  });

  const webhookFormAnswerMappedFromLeadMeta: UnifiedHistoryEvent[] = (() => {
    if (incomplete) return [];
    if (webhookFormAnswerMappedFromActivities.length > 0) return [];
    const rawPayload = metadataRecord(leadMeta?.raw_payload);
    const isWebhook = lead?.source === 'webhook' || leadMeta?.platform === 'webhook' || leadMeta?.source_type === 'generic_webhook';
    if (!isWebhook || !rawPayload) return [];

    const createdAt = leadMeta?.created_at || lead?.created_at || new Date().toISOString();
    const baseTime = new Date(createdAt).getTime();
    return extractWebhookFormAnswers({ raw_payload: rawPayload }).map((answer, index) => {
      const timestamp = Number.isFinite(baseTime) ? new Date(baseTime + index + 1).toISOString() : createdAt;
      const metadata: HistoryMetadata = {
        source: 'webhook',
        source_type: 'generic_webhook',
        question: answer.question,
        answer: answer.answer,
        form_name: leadMeta?.form_name || null,
        form_id: leadMeta?.form_id || null,
      };

      return {
        id: `webhook-answer-lead-meta-${leadMeta?.id || lead?.id || leadId}-${index}`,
        type: 'webhook_form_answer',
        label: buildLabel('webhook_form_answer', metadata),
        content: answer.answer,
        timestamp,
        actor: null,
        source: 'activity' as const,
        metadata,
        channel: 'webhook',
        isAutomation: false,
        sourceOrigin: 'webhook',
      };
    });
  })();

  const metaCreativeMappedFromActivities: UnifiedHistoryEvent[] = dedupedActivityEvents.flatMap((activity) => {
    if (activity.type !== 'lead_created' && activity.type !== 'lead_reentry') return [];
    const meta = asMetadata(activity.metadata);
    const source = metadataString(meta.source);
    const sourceType = metadataString(meta.source_type);
    if (source !== 'meta' && sourceType !== 'meta_lead_ads') return [];

    const creative = extractMetaCreative(meta as Record<string, unknown>);
    if (!creative) return [];

    const baseTime = new Date(activity.created_at).getTime();
    const timestamp = Number.isFinite(baseTime)
      ? new Date(baseTime + 1).toISOString()
      : activity.created_at;
    const creativeMetadata: HistoryMetadata = {
      source: 'meta',
      source_type: 'meta_lead_ads',
      creative_name: creative.name,
      ad_name: creative.adName,
      campaign_name: creative.campaignName || metadataString(meta.campaign_name),
      adset_name: creative.adsetName || metadataString(meta.adset_name),
      creative_type: creative.type,
      creative_url: creative.imageUrl,
      creative_video_url: creative.videoUrl,
      creative_link_url: creative.linkUrl,
      creative_instagram_url: creative.instagramUrl,
      creative_destination_url: creative.destinationUrl,
      form_name: creative.formName || metadataString(meta.form_name),
      form_id: metadataString(meta.form_id),
      leadgen_id: metadataString(meta.leadgen_id),
    };

    return [{
      id: `meta-creative-${activity.id}`,
      type: 'meta_creative',
      label: buildLabel('meta_creative', creativeMetadata),
      content: creative.name || creative.adName || creative.campaignName || creative.adsetName || creative.formName || 'Criativo do anuncio',
      timestamp,
      actor: null,
      source: 'activity' as const,
      metadata: creativeMetadata,
      channel: 'meta',
      isAutomation: false,
      sourceOrigin: 'meta',
    }];
  });

  const metaCreativeMappedFromLeadMeta: UnifiedHistoryEvent[] = (() => {
    if (incomplete) return [];
    if (metaCreativeMappedFromActivities.length > 0) return [];
    const creative = extractMetaCreative(leadMeta as Record<string, unknown> | null);
    if (!creative) return [];

    const createdAt = leadMeta?.created_at || lead?.created_at || new Date().toISOString();
    const baseTime = new Date(createdAt).getTime();
    const timestamp = Number.isFinite(baseTime) ? new Date(baseTime + 1).toISOString() : createdAt;
    const metadata: HistoryMetadata = {
      source: 'meta',
      source_type: 'meta_lead_ads',
      creative_name: creative.name,
      ad_name: creative.adName,
      campaign_name: creative.campaignName || leadMeta?.campaign_name || null,
      adset_name: creative.adsetName || leadMeta?.adset_name || null,
      creative_type: creative.type,
      creative_url: creative.imageUrl,
      creative_video_url: creative.videoUrl,
      creative_link_url: creative.linkUrl,
      creative_instagram_url: creative.instagramUrl,
      creative_destination_url: creative.destinationUrl,
      form_name: creative.formName || leadMeta?.form_name || null,
      form_id: leadMeta?.form_id || null,
    };

    return [{
      id: `meta-creative-lead-meta-${leadMeta?.id || lead?.id || leadId}`,
      type: 'meta_creative',
      label: buildLabel('meta_creative', metadata),
      content: creative.name || creative.adName || creative.campaignName || creative.adsetName || creative.formName || 'Criativo do anuncio',
      timestamp,
      actor: null,
      source: 'activity' as const,
      metadata,
      channel: 'meta',
      isAutomation: false,
      sourceOrigin: 'meta',
    }];
  })();

  const reentryProjection = consolidateReentryProjection(entryEvents, [...timelineMapped, ...activityMapped], leadId, !incomplete);
  // Build entry events mapped to unified format
  const entriesMapped: UnifiedHistoryEvent[] = entryEvents
    .filter((entry) => entry.entry_type !== 'initial')
    .flatMap((entry, index) => reentryProjection.representedEntryIds.has(entry.id) ? [] : [{
      id: `entry-${entry.id}`,
      type: 'lead_reentry',
      // The loaded suffix cannot establish a global entry ordinal yet.
      label: incomplete ? 'Reentrada' : `${index + 2}ª Entrada`,
      content: `Origem: ${entry.source}${entry.campaign_name ? ` | Campanha: ${entry.campaign_name}` : ''}`,
      timestamp: entry.created_at,
      actor: null,
      source: 'timeline' as const,
      metadata: { ...entry },
      channel: entry.source,
      isAutomation: false,
    }]);

  const distributionMapped: UnifiedHistoryEvent[] = distributionLogs
    .filter((log) => {
      if (!log.round_robin_id && !log.assigned_user_id && !log.reason) return false;
      const hasTimelineQueue = timelineEvents.some((event) => {
        const meta = asMetadata(event.metadata);
        const timelineQueue = metadataString(meta.distribution_queue_id) || metadataString(meta.queue_id) || null;
        const sameQueue = timelineQueue === (log.round_robin_id || null);
        if (!sameQueue) return false;
        if (log.reason === 'no_available_members' || log.reason === 'no_matching_queue') {
          const logMetadata = asMetadata(log.metadata);
          const logEventId = metadataString(logMetadata.distribution_event_id);
          const timelineEventId = metadataString(meta.distribution_event_id);
          const eventTime = new Date(event.created_at || event.event_at || '').getTime();
          const logTime = new Date(log.created_at).getTime();
          return (event.event_type === 'lead_assigned' || event.event_type === 'lead_distribution_pending')
            && metadataString(meta.reason) === log.reason
            && (logEventId && timelineEventId
              ? logEventId === timelineEventId
              : Number.isFinite(eventTime) && Number.isFinite(logTime) && Math.abs(eventTime - logTime) <= 5_000);
        }
        if (event.event_type !== 'lead_assigned') return false;
        const logEventId = metadataString(asMetadata(log.metadata).distribution_event_id);
        const timelineEventId = metadataString(meta.distribution_event_id);
        if (logEventId && timelineEventId) return logEventId === timelineEventId;
        if (log.reason === 'auto_redistribution') return false;
        const targetId = metadataString(meta.assigned_user_id) || metadataString(meta.to_user_id);
        return Boolean(log.assigned_user_id && targetId === log.assigned_user_id)
          && historyTimesMatch(event.event_at || event.created_at, log.created_at);
      });
      return !hasTimelineQueue;
    })
    .map((log) => {
      const logMetadata = asMetadata(log.metadata);
      const queueName = metadataString(logMetadata.queue_name) || log.queue?.name || null;
      const assignedUser = log.assigned_user || (log.assigned_user_id ? userMap.get(log.assigned_user_id) : null);
      const assignedName = assignedUser?.name || null;
      const previousUserId = metadataString(logMetadata.previous_user_id);
      const success = !!log.assigned_user_id;
      const reason = log.reason || null;
      const failureLabel = reason === 'no_available_members'
        ? unavailableDistributionLabel(queueName)
        : reason === 'no_matching_queue'
          ? 'Nenhuma fila de distribuição compatível'
        : queueName
          ? `Fila "${queueName}" sem distribuição`
          : 'Sem fila de distribuição compatível';
      const metadata: HistoryMetadata = {
        distribution_event_id: typeof logMetadata.distribution_event_id === 'string' ? logMetadata.distribution_event_id : null,
        queue_id: log.round_robin_id,
        distribution_queue_id: log.round_robin_id,
        queue_name: queueName,
        distribution_queue_name: queueName,
        assigned_user_id: log.assigned_user_id,
        assigned_user_name: assignedName,
        to_user_id: log.assigned_user_id,
        to_user_name: assignedName,
        from_user_id: previousUserId,
        from_user_name: previousUserId ? userMap.get(previousUserId)?.name || null : null,
        reason,
        is_initial_distribution: typeof logMetadata.is_initial_distribution === 'boolean'
          ? logMetadata.is_initial_distribution : logMetadata.previous_user_id ? false : undefined,
      };

      return {
        id: `distribution-${log.id}`,
        type: 'lead_assigned',
        label: success ? buildLabel('lead_assigned', metadata) : failureLabel,
        content: success || reason === 'no_available_members' || reason === 'no_matching_queue' ? undefined : reason || undefined,
        timestamp: log.created_at,
        actor: null,
        source: 'timeline' as const,
        metadata,
        channel: null,
        isAutomation: true,
      };
    });

  const assignmentMapped: UnifiedHistoryEvent[] = assignmentLogs
    .filter((log) => {
      if (log.reason === 'manual_transfer' || log.reason === 'manual_queue_redistribution') return true;
      if (log.reason === 'auto_redistribution') {
        // The legacy worker writes both rows in one transaction using now().
        const matches = distributionLogs.filter(distribution => isSameLegacyRedistribution(log, distribution));
        return matches.length !== 1 || assignmentLogs.filter(assignment => isSameLegacyRedistribution(assignment, matches[0])).length !== 1;
      }
      if (initialRepresentations.initialAssignmentLogIds.has(log.id)) return !initialRepresentations.representedAssignmentLogIds.has(log.id);
      return ![...timelineMapped.filter((event) => event.type === 'lead_assigned' && event.isAutomation), ...distributionMapped].some((event) => {
        const meta = asMetadata(event.metadata);
        const sameUser = (metadataString(meta.to_user_id) || metadataString(meta.assigned_user_id)) === log.new_user_id;
        const previousUser = metadataString(meta.from_user_id);
        return sameUser && (!previousUser || !log.old_user_id || previousUser === log.old_user_id)
          && historyTimesMatch(event.timestamp, log.created_at);
      });
    })
    .map((log) => {
      const oldUser = log.old_user || (log.old_user_id ? userMap.get(log.old_user_id) : null);
      const newUser = log.new_user || (log.new_user_id ? userMap.get(log.new_user_id) : null);
      const actor = log.actor || (log.created_by ? userMap.get(log.created_by) : null);
      const isManual = log.reason === 'manual_transfer' || log.reason === 'manual_queue_redistribution';
      const metadata: HistoryMetadata = {
        from_user_id: log.old_user_id,
        from_user_name: oldUser?.name || null,
        to_user_id: log.new_user_id,
        to_user_name: newUser?.name || null,
        transferred_by_id: actor?.id || log.created_by || null,
        transferred_by_name: actor?.name || null,
        reason: log.reason,
        is_automation: !isManual,
      };
      const normalizedReason = metadataString(log.reason)?.toLowerCase();
      // A rule of the column handed the lead over: say so in the words of the screen.
      const content = normalizedReason === 'stage_movement_rule'
        ? 'Regra da coluna'
        : normalizedReason && !isManual && ![
          'round_robin',
          'round_robin_auto',
          'canonical_round_robin',
        ].includes(normalizedReason)
          ? `Motivo: ${log.reason}`
          : undefined;

      return {
        id: `assignment-${log.id}`,
        type: 'assignee_changed',
        label: buildLabel('assignee_changed', metadata),
        content,
        timestamp: log.created_at,
        actor: actor ? { id: actor.id, name: actor.name, avatar_url: actor.avatar_url || null } : null,
        source: 'timeline' as const,
        metadata,
        channel: null,
        isAutomation: !isManual,
      };
    });

  const fallbackEvents: UnifiedHistoryEvent[] = [];

  // Older WhatsApp acknowledgements persisted the metric without a dedicated
  // first_response timeline row. Show the recorded fact once, from the lead.
  if (lead?.first_response_at && !timelineTypesPresent.has('first_response')
    && !activityTypesPresent.has('first_response') && !canonicalPresence?.firstResponse
    && (!incomplete || canonicalPresence?.firstResponse === false)) {
    const metadata: HistoryMetadata = {
      channel: lead.first_response_channel,
      response_seconds: lead.first_response_seconds,
      is_automation: lead.first_response_is_automation,
    };
    fallbackEvents.push({
      id: `lead-fallback-first-response-${lead.id}`,
      type: 'first_response',
      label: lead.first_response_is_automation ? 'Primeira resposta automática' : 'Primeiro contato',
      content: buildContent('first_response', metadata, formatters),
      timestamp: lead.first_response_at,
      actor: lead.first_response_actor || null,
      source: 'activity',
      metadata,
      channel: lead.first_response_channel,
      isAutomation: Boolean(lead.first_response_is_automation),
      firstResponseSeconds: lead.first_response_seconds ?? null,
    });
  }
  const hasLeadCreated = timelineTypesPresent.has('lead_created') || activityTypesPresent.has('lead_created');
  if (lead && !hasLeadCreated && !canonicalPresence?.leadCreated
    && (!incomplete || canonicalPresence?.leadCreated === false)) {
    const label = sourceLabel(lead.source);
    fallbackEvents.push({
      id: `lead-fallback-created-${lead.id}`,
      type: 'lead_created',
      label: buildLabel('lead_created', { source: lead.source, source_label: label }),
      content: label ? `Origem: ${label}` : undefined,
      timestamp: lead.created_at,
      actor: null,
      source: 'timeline' as const,
      metadata: { source: lead.source, source_label: label, utm_source: lead.utm_source },
      channel: lead.source || null,
      isAutomation: false,
      sourceOrigin: lead.source || null,
    });
  }

  const hasAssignmentEvent =
    (raw.queueRuntimeEvents || []).some(event => ['assigned', 'manual_claim', 'stage_rule_assigned'].includes(event.event_type)) ||
    timelineTypesPresent.has('lead_assigned') ||
    timelineTypesPresent.has('assignee_changed') ||
    activityTypesPresent.has('assignee_changed') ||
    assignmentMapped.length > 0 ||
    distributionMapped.length > 0;
  if (lead?.assigned_user_id && !hasAssignmentEvent && !canonicalPresence?.assignment
    && (!incomplete || canonicalPresence?.assignment === false)) {
    const assignedUser = lead.assigned_user || userMap.get(lead.assigned_user_id);
    const assignedName = assignedUser?.name || 'Responsável atual';
    fallbackEvents.push({
      id: `lead-fallback-assigned-${lead.id}`,
      type: 'lead_assigned',
      label: `Atribuído a ${assignedName}`,
      content: 'Registro sem fila de distribuição vinculada',
      timestamp: lead.assigned_at || lead.created_at,
      actor: assignedUser ? { id: assignedUser.id, name: assignedUser.name, avatar_url: assignedUser.avatar_url || null } : null,
      source: 'timeline' as const,
      metadata: {
        assigned_user_id: lead.assigned_user_id,
        assigned_user_name: assignedName,
        to_user_id: lead.assigned_user_id,
        to_user_name: assignedName,
        source: lead.source,
        source_label: sourceLabel(lead.source),
      },
      channel: null,
      isAutomation: false,
    });
  }

  const auditMapped: UnifiedHistoryEvent[] = auditLogs
    .map((audit) => ({ audit, keys: auditVisibleKeys(audit, activityEvents) }))
    .filter(({ audit, keys }) => {
      const eventType = auditEventType(audit.action, keys);
      if (eventType === 'lead_created' && hasLeadCreated) return false;
      if (
        audit.action === 'move_stage' &&
        !keys.some(key => key === 'lost_reason' || key === 'deal_status') &&
        [...timelineMapped, ...activityMapped].some((event) => sameHistoryOccurrence({
          type: 'stage_changed', timestamp: audit.created_at, actorId: audit.user_id,
          metadata: { old_stage_id: asMetadata(audit.old_data).stage_id, new_stage_id: asMetadata(audit.new_data).stage_id },
        }, {
          type: event.type, timestamp: event.timestamp, actorId: event.actor?.id, metadata: event.metadata,
        }))
      ) {
        return false;
      }
      return audit.action === 'create' || audit.action === 'delete' || keys.length > 0;
    })
    .map(({ audit, keys }) => {
      const eventType = auditEventType(audit.action, keys);
      const oldData = visibleAuditData(asMetadata(audit.old_data));
      const newData = visibleAuditData(asMetadata(audit.new_data));
      const toUserId = metadataString(newData.assigned_user_id);
      const fromUserId = metadataString(oldData.assigned_user_id);
      const toUser = toUserId ? userMap.get(toUserId) : null;
      const fromUser = fromUserId ? userMap.get(fromUserId) : null;
      const actor = audit.actor || (audit.user_id ? userMap.get(audit.user_id) : null);
      const metadata: HistoryMetadata = {
        ...newData,
        audit_action: audit.action,
        old_data: oldData,
        new_data: newData,
        from_user_id: fromUserId,
        from_user_name: fromUser?.name || null,
        to_user_id: toUserId,
        to_user_name: toUser?.name || null,
        from_status: metadataString(oldData.deal_status),
        to_status: metadataString(newData.deal_status),
        old_stage_id: metadataString(oldData.stage_id),
        new_stage_id: metadataString(newData.stage_id),
      };

      return {
        id: `audit-${audit.id}`,
        type: eventType,
        label: buildLabel(eventType, metadata),
        content: auditContent(audit.action, keys, oldData, newData, formatters.formatPropertyCurrency),
        timestamp: audit.created_at,
        actor: actor ? { id: actor.id, name: actor.name, avatar_url: actor.avatar_url || null } : null,
        source: 'activity' as const,
        metadata,
        channel: null,
        isAutomation: false,
      };
    });

  // Merge and sort chronologically (oldest first)
  return mergeQueueHistory(raw, [
    ...fallbackEvents,
    ...reentryProjection.events,
    ...assignmentMapped,
    ...auditMapped,
    ...metaCreativeMappedFromActivities,
    ...metaCreativeMappedFromLeadMeta,
    ...metaFormAnswerMapped,
    ...webhookFormAnswerMappedFromActivities,
    ...webhookFormAnswerMappedFromLeadMeta,
    ...entriesMapped,
    ...distributionMapped,
  ]).sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
}
