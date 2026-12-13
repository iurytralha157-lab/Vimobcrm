import type { UnifiedHistoryEvent } from '@/hooks/use-lead-history';
import { historyCategoryOf, type HistoryCategory } from './history-categories';

/** One line of an entry: what happened and, when it adds something, a detail under it. */
export type HistoryEntryLine = { key: string; label: string; detail?: string };

/**
 * One row of the lead history. System events made by the same person at the same moment
 * (one save, one drag across stages, one automation run) are a single entry with several lines;
 * notes, calls, tasks and messages are always an entry of their own.
 */
export type HistoryEntry = {
  id: string;
  category: Exclude<HistoryCategory, 'tudo'>;
  timestamp: string;
  events: UnifiedHistoryEvent[];
  lines: HistoryEntryLine[];
};

/** Events of the same action arrive within moments of each other. */
const SAME_ACTION_WINDOW_MS = 60_000;

const actorKey = (event: UnifiedHistoryEvent) =>
  event.isAutomation ? 'automation' : event.actor?.id || event.actor?.name || 'system';

/** Text that only repeats the line above it ("Lead X movido de etapa", "Status: open → won"). */
const REDUNDANT_DETAIL = [/movido de etapa\.?$/i, /marcado como (ganho|perdido|aberto)\.?$/i, /^Status: [\w-]+ → [\w-]+$/i, /^Motivo: [\w-]+$/i];

function detailOf(event: UnifiedHistoryEvent) {
  const content = event.content?.trim();
  if (!content || content === event.label) return undefined;
  return REDUNDANT_DETAIL.some((pattern) => pattern.test(content)) ? undefined : content;
}

const MOVE = /^Movido: (.+) → (.+)$/;
const TAG_ADDED = /^Tag "(.+)" adicionada$/;
const TAG_REMOVED = /^Tag "(.+)" removida$/;

function buildLines(events: readonly UnifiedHistoryEvent[]): HistoryEntryLine[] {
  // The same fact can arrive twice (activity and audit trail): keep one line per sentence.
  const unique: HistoryEntryLine[] = [];
  for (const event of events) {
    const detail = detailOf(event);
    const existing = unique.find((line) => line.label === event.label);
    if (existing) {
      if (!existing.detail && detail) existing.detail = detail;
      continue;
    }
    unique.push({ key: event.id, label: event.label, detail });
  }

  const lines: HistoryEntryLine[] = [];
  let lastMove: { line: HistoryEntryLine; from: string; to: string; via: string[] } | null = null;
  const tagLines: Partial<Record<'added' | 'removed', { line: HistoryEntryLine; names: string[] }>> = {};
  for (const line of unique) {
    const move = MOVE.exec(line.label);
    if (move) {
      // A drag through several stages reads as one move, with the stages it went through.
      if (lastMove && lastMove.to === move[1]) {
        lastMove.via.push(move[1]);
        lastMove.to = move[2];
        lastMove.line.label = `Movido: ${lastMove.from} → ${lastMove.to}`;
        lastMove.line.detail = `Passou por ${lastMove.via.join(', ')}`;
        continue;
      }
      lastMove = { line, from: move[1], to: move[2], via: [] };
      lines.push(line);
      continue;
    }
    const added = TAG_ADDED.exec(line.label);
    const removed = added ? null : TAG_REMOVED.exec(line.label);
    const kind = added ? 'added' : removed ? 'removed' : null;
    if (kind) {
      const name = (added ?? removed)![1];
      const group = tagLines[kind];
      if (group) {
        group.names.push(name);
        group.line.label = `Tags ${kind === 'added' ? 'adicionadas' : 'removidas'}: ${group.names.join(', ')}`;
        continue;
      }
      tagLines[kind] = { line, names: [name] };
    }
    lines.push(line);
  }
  return lines;
}

/**
 * Turns events (already in display order) into entries. Only neighbouring system events of the
 * same author, at most a minute apart, are joined.
 */
export function buildHistoryEntries(events: readonly UnifiedHistoryEvent[]): HistoryEntry[] {
  const groups: Array<{ category: HistoryEntry['category']; actor: string; last: number; events: UnifiedHistoryEvent[] }> = [];
  for (const event of events) {
    const category = historyCategoryOf(event);
    const time = Date.parse(event.timestamp);
    const previous = groups.at(-1);
    if (
      previous && category === 'sistema' && previous.category === 'sistema' && previous.actor === actorKey(event)
      && Number.isFinite(time) && Math.abs(time - previous.last) <= SAME_ACTION_WINDOW_MS
    ) {
      previous.events.push(event);
      previous.last = time;
      continue;
    }
    groups.push({ category, actor: actorKey(event), last: time, events: [event] });
  }
  return groups.map((group) => ({
    id: group.events[0].id,
    category: group.category,
    timestamp: group.events[0].timestamp,
    events: group.events,
    lines: buildLines(group.events),
  }));
}
