import { formatScheduleZonedTime, getScheduleCivilDateKey } from '@/lib/schedule-time-zone';

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const VISIT_DURATIONS = [
  { minutes: 30, label: '30 min' }, { minutes: 60, label: '1h' }, { minutes: 90, label: '1h30' }, { minutes: 120, label: '2h' },
];
export const VISIT_TIME_SLOTS = ['08:00', '09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'];
export type VisitMeetingPlace = 'imovel' | 'imobiliaria' | 'outro';
export const VISIT_MEETING_PLACES: Array<{ id: VisitMeetingPlace; label: string; short: string }> = [
  { id: 'imovel', label: 'No imóvel', short: 'No imóvel' },
  { id: 'imobiliaria', label: 'Na imobiliária', short: 'Imobiliária' },
  { id: 'outro', label: 'Outro lugar', short: 'Outro lugar' },
];

function parseKey(key: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  return match ? { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) } : null;
}

export function addCivilDays(key: string, days: number) {
  const parsed = parseKey(key);
  if (!parsed) return null;
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

/** "sáb, 30 nov" for a civil date key. */
export function civilDayLabel(key: string) {
  const parsed = parseKey(key);
  if (!parsed) return key;
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  return `${WEEKDAYS[date.getUTCDay()]}, ${parsed.day} ${MONTHS[parsed.month - 1]}`;
}

export function buildVisitDayOptions(now: Date, timeZone: string) {
  const today = getScheduleCivilDateKey(now, timeZone);
  const tomorrow = today && addCivilDays(today, 1);
  return today && tomorrow ? [{ key: today, label: 'Hoje' }, { key: tomorrow, label: 'Amanhã' }] : [];
}

/** A slot already gone today cannot be picked. */
export function isPastVisitSlot(dayKey: string, time: string, now: Date, timeZone: string) {
  const today = getScheduleCivilDateKey(now, timeZone);
  if (!today || dayKey > today) return false;
  if (dayKey < today) return true;
  return time <= formatScheduleZonedTime(now, timeZone);
}

export function durationLabel(minutes: number) {
  return VISIT_DURATIONS.find((item) => item.minutes === minutes)?.label ?? `${minutes} min`;
}

/** "Sábado, 30 de novembro às 10:00 · 1h" for the mobile footer. */
export function visitSummaryLong(dayKey: string | null, time: string, minutes: number) {
  const parsed = dayKey ? parseKey(dayKey) : null;
  if (!parsed || !time) return null;
  const weekday = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' });
  const month = new Date(Date.UTC(parsed.year, parsed.month - 1, 1)).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' });
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${parsed.day} de ${month} às ${time} · ${durationLabel(minutes)}`;
}

export function visitSummary(dayKey: string | null, time: string, minutes: number) {
  if (!dayKey || !time) return null;
  return `${civilDayLabel(dayKey)} às ${time} · ${durationLabel(minutes)}`;
}

export function visitLocationText(place: VisitMeetingPlace, propertyText: string | null, custom: string) {
  if (place === 'imovel') return propertyText ? `No imóvel: ${propertyText}` : 'No imóvel';
  if (place === 'imobiliaria') return 'Na imobiliária';
  return custom.trim();
}
