import type { UnifiedHistoryEvent } from '@/hooks/use-lead-history';
import { compareServerRevisions } from '@/lib/compare-server-revisions';
import { formatPersonDisplayName } from '@/lib/display-name';

/** The Histórico tabs of the lead card, in display order. */
export type HistoryCategory = 'tudo' | 'anotacoes' | 'tarefas' | 'whatsapp' | 'ligacoes' | 'sistema';

export const HISTORY_CATEGORY_LABELS: Record<HistoryCategory, string> = {
  tudo: 'Tudo', anotacoes: 'Anotações', tarefas: 'Tarefas', whatsapp: 'WhatsApp', ligacoes: 'Ligações', sistema: 'Sistema',
};
export const HISTORY_CATEGORIES = Object.keys(HISTORY_CATEGORY_LABELS) as HistoryCategory[];

const NOTE_TYPES = new Set(['note', 'note_created']);
const CALL_TYPES = new Set(['call', 'call_initiated']);
const WHATSAPP_TYPES = new Set(['whatsapp', 'whatsapp_message_sent', 'whatsapp_message_received', 'automation_message', 'message']);
const TASK_TYPES = new Set(['task_completed', 'visit_scheduled', 'visit_made', 'visit_confirmed', 'meeting_scheduled']);

const TRANSFER_TYPES = new Set([
  'lead_assigned', 'assignee_changed', 'assignment_changed', 'lead_redistributed', 'lead_auto_redistributed', 'canonical_round_robin',
  'queue_stage_rule_assigned', 'queue_manual_transfer', 'queue_manual_claim',
]);
const AUTOMATIC_REASONS = new Set(['canonical_round_robin', 'round_robin', 'round_robin_auto', 'auto_redistribution']);
const PENDING_REASONS = new Set(['no_available_members', 'no_matching_queue']);
const META_SOURCES = new Set(['meta', 'meta_ads', 'meta ads', 'meta_lead_ads']);

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const recipient = (event: UnifiedHistoryEvent) => text(event.metadata?.to_user_id) || text(event.metadata?.assigned_user_id) || text(event.metadata?.new_user_id);
const previousOwner = (event: UnifiedHistoryEvent) => text(event.metadata?.from_user_id) || text(event.metadata?.previous_user_id) || text(event.metadata?.old_user_id);
const queueId = (event: UnifiedHistoryEvent) => text(event.metadata?.distribution_queue_id) || text(event.metadata?.queue_id);
const distributionId = (event: UnifiedHistoryEvent) => text(event.metadata?.distribution_event_id);
const assignmentId = (event: UnifiedHistoryEvent) => text(event.metadata?.assignment_log_id)
  || (event.id.startsWith('assignment-') ? event.id.slice('assignment-'.length) : '');

/** Events that changed who owns the lead (manual transfer, round-robin or automatic redistribution). */
export function isTransferEvent(event: Pick<UnifiedHistoryEvent, 'type'>) {
  return TRANSFER_TYPES.has(event.type);
}

export function isLeadOwnershipEvent(event: UnifiedHistoryEvent) {
  if (!isTransferEvent(event) || PENDING_REASONS.has(text(event.metadata?.reason)) || event.metadata?.destination === 'pool') return false;
  return Boolean(recipient(event) || previousOwner(event) || text(event.metadata?.to_user_name)
    || text(event.metadata?.assigned_user_name) || event.metadata?.destination === 'admin_fallback');
}

function ownershipOccurrences(event: UnifiedHistoryEvent) {
  const distribution = distributionId(event);
  const assignment = assignmentId(event);
  return [`event:${event.id}`, distribution && `distribution:${distribution}`, assignment && `assignment:${assignment}`].filter(Boolean);
}

function mergeOwnershipRepresentations(first: UnifiedHistoryEvent, second: UnifiedHistoryEvent) {
  if ([recipient, previousOwner, queueId, distributionId, assignmentId]
    .some((field) => field(first) && field(second) && field(first) !== field(second))) return null;
  const firstInitial = first.metadata?.is_initial_distribution;
  const secondInitial = second.metadata?.is_initial_distribution;
  if (typeof firstInitial === 'boolean' && typeof secondInitial === 'boolean' && firstInitial !== secondInitial) return null;
  const preferred = first.metadata?.queue_runtime_event_id || !second.metadata?.queue_runtime_event_id ? first : second;
  const supplemental = preferred === first ? second : first;
  const metadata = { ...supplemental.metadata };
  for (const [key, value] of Object.entries(preferred.metadata ?? {})) {
    if (value !== undefined && value !== null && value !== '') metadata[key] = value;
  }
  return { ...preferred, id: first.id, content: preferred.content || supplemental.content, metadata };
}

/** Activity and Transferir share one projection of the authorized lead history. */
export function normalizeLeadCardHistory(events: readonly UnifiedHistoryEvent[]) {
  const unique: UnifiedHistoryEvent[] = [];
  const ownership = new Map<string, number>();
  for (const event of events) {
    if (event.type === 'meta_form_answer' || event.type === 'meta_creative') continue;
    if (isLeadOwnershipEvent(event)) {
      const keys = ownershipOccurrences(event);
      let combined = false;
      for (const key of keys) {
        const index = ownership.get(key);
        if (index === undefined) continue;
        const merged = mergeOwnershipRepresentations(unique[index], event);
        if (merged) {
          unique[index] = merged;
          keys.forEach(alias => ownership.set(alias, index));
          combined = true;
          break;
        }
      }
      if (combined) continue;
      keys.forEach(key => ownership.set(key, unique.length));
    }
    unique.push(event);
  }

  return unique.map((event) => {
    const metadata = event.metadata;
    if (event.type === 'lead_created' && [event.sourceOrigin, metadata?.source, metadata?.source_label]
      .some(source => META_SOURCES.has(text(source).toLowerCase()))) return { ...event, label: 'Lead criado via Meta' };
    if (!isLeadOwnershipEvent(event)) return event;
    const reason = text(metadata?.reason);
    const automatic = reason !== 'manual_transfer' && reason !== 'manual_queue_redistribution'
      && (AUTOMATIC_REASONS.has(reason) || event.type === 'lead_auto_redistributed' || event.type === 'canonical_round_robin'
        || (event.isAutomation && (event.type === 'lead_assigned' || event.type === 'lead_redistributed'
          || event.type === 'queue_stage_rule_assigned' || Boolean(queueId(event)))));
    if (!automatic) return event;

    const name = formatPersonDisplayName(text(metadata?.to_user_name) || text(metadata?.assigned_user_name) || text(metadata?.new_user_name));
    const queue = text(metadata?.distribution_queue_name) || text(metadata?.queue_name);
    const redistributed = metadata?.is_initial_distribution !== true && (metadata?.is_initial_distribution === false
      || reason === 'auto_redistribution' || event.type === 'lead_auto_redistributed' || event.type === 'lead_redistributed'
      || Boolean(previousOwner(event) && previousOwner(event) !== recipient(event)));
    const label = redistributed ? `Redistribuído${name ? ` para ${name}` : ''}` : `Atribuído${name ? ` a ${name}` : ''}`;
    const detail = event.content === `Motivo: ${reason}` ? null : event.content;
    const queueDetail = queue ? `Fila: ${queue}` : '';
    const content = [queueDetail && !detail?.includes(queueDetail) ? queueDetail : '', detail].filter(Boolean).join(' · ') || undefined;
    return { ...event, label, content, isAutomation: true };
  });
}

/** Every event belongs to exactly one category besides "Tudo". */
export function historyCategoryOf(event: Pick<UnifiedHistoryEvent, 'type' | 'channel'>): Exclude<HistoryCategory, 'tudo'> {
  const type = event.type;
  if (NOTE_TYPES.has(type)) return 'anotacoes';
  if (CALL_TYPES.has(type)) return 'ligacoes';
  if (WHATSAPP_TYPES.has(type) || event.channel === 'whatsapp') return 'whatsapp';
  if (TASK_TYPES.has(type) || type.startsWith('agenda_')) return 'tarefas';
  return 'sistema';
}

export function countHistoryCategories(events: Array<Pick<UnifiedHistoryEvent, 'type' | 'channel'>>) {
  const counts = Object.fromEntries(HISTORY_CATEGORIES.map((category) => [category, 0])) as Record<HistoryCategory, number>;
  for (const event of events) {
    counts.tudo += 1;
    counts[historyCategoryOf(event)] += 1;
  }
  return counts;
}

const pad = (value: number) => String(value).padStart(2, '0');
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

type HistoryDate = Pick<UnifiedHistoryEvent, 'timestamp'> & Partial<Pick<UnifiedHistoryEvent, 'type'>>;

export function compareLeadCardHistoryDates(a: HistoryDate, b: HistoryDate, order: 'newest' | 'oldest' = 'newest') {
  const first = Date.parse(a.timestamp), second = Date.parse(b.timestamp);
  if (Number.isFinite(first) !== Number.isFinite(second)) return Number.isFinite(first) ? -1 : 1;
  if (!Number.isFinite(first)) return 0;
  const direction = order === 'oldest' ? 1 : -1;
  if (Math.floor(first / 1000) === Math.floor(second / 1000)) {
    // Show creation first within the same displayed second, even with clock precision differences.
    const creation = Number(b.type === 'lead_created') - Number(a.type === 'lead_created');
    if (creation) return creation;
  }
  return direction * (compareServerRevisions(a.timestamp, b.timestamp) ?? (first - second));
}

/** Groups local days with the newest first by default. Invalid timestamps go last. */
export function groupHistoryByDay<T extends HistoryDate>(events: readonly T[], now: number, order: 'newest' | 'oldest' = 'newest') {
  const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const today = new Date(now), yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const sorted = [...events].sort((a, b) => compareLeadCardHistoryDates(a, b, order));
  const groups: Array<{ key: string; label: string; events: T[] }> = [];
  for (const event of sorted) {
    const time = Date.parse(event.timestamp);
    const date = Number.isFinite(time) ? new Date(time) : null;
    const key = date ? dayKey(date) : 'sem-data';
    const label = !date ? 'Sem data' : key === dayKey(today) ? 'Hoje' : key === dayKey(yesterday) ? 'Ontem'
      : `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
    const last = groups.at(-1);
    if (last?.key === key) last.events.push(event);
    else groups.push({ key, label, events: [event] });
  }
  return groups;
}
