import { z } from 'zod';

/**
 * Filter by one date custom field of the organization (for example "Data
 * Última Alteração de Situação" of a vehicle protection account). Relative
 * periods are kept as a preset and turned into days only when the list is
 * read, so "Últimos 30 dias" keeps meaning the last 30 days tomorrow.
 */
export const CUSTOM_DATE_PRESETS = [
  'today',
  'last7days',
  'last30days',
  'last90days',
  'olderThan30days',
  'olderThan90days',
  'custom',
] as const;

export type CustomDatePreset = (typeof CUSTOM_DATE_PRESETS)[number];

export const CUSTOM_DATE_PRESET_LABELS: Record<CustomDatePreset, string> = {
  today: 'Hoje',
  last7days: 'Últimos 7 dias',
  last30days: 'Últimos 30 dias',
  last90days: 'Últimos 90 dias',
  olderThan30days: 'Há mais de 30 dias',
  olderThan90days: 'Há mais de 90 dias',
  custom: 'Escolher datas',
};

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const daySchema = z.string().regex(dayPattern).refine(isValidDay, 'Data inválida');

export const customDateFilterSchema = z.object({
  field: z.string().regex(/^[a-z][a-z0-9_]{0,59}$/),
  preset: z.enum(CUSTOM_DATE_PRESETS),
  from: daySchema.nullable().default(null),
  to: daySchema.nullable().default(null),
}).strict();

export type CustomDateFilterValue = z.infer<typeof customDateFilterSchema>;

export type CustomDateFilterQuery = {
  customDateField: string;
  customDateFrom?: string;
  customDateTo?: string;
};

function isValidDay(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Local calendar day as YYYY-MM-DD, `offsetDays` days from `now`. */
export function localDay(now: Date, offsetDays = 0) {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The API query for the filter, or null while it is incomplete. */
export function resolveCustomDateFilter(
  value: CustomDateFilterValue | null | undefined,
  now: Date = new Date(),
): CustomDateFilterQuery | null {
  if (!value?.field) return null;
  let from: string | null = null;
  let to: string | null = null;
  switch (value.preset) {
    case 'today': from = localDay(now); to = from; break;
    case 'last7days': from = localDay(now, -6); to = localDay(now); break;
    case 'last30days': from = localDay(now, -29); to = localDay(now); break;
    case 'last90days': from = localDay(now, -89); to = localDay(now); break;
    case 'olderThan30days': to = localDay(now, -31); break;
    case 'olderThan90days': to = localDay(now, -91); break;
    case 'custom': from = value.from; to = value.to; break;
  }
  if (!from && !to) return null;
  if (from && to && from > to) return null;
  return {
    customDateField: value.field,
    ...(from ? { customDateFrom: from } : {}),
    ...(to ? { customDateTo: to } : {}),
  };
}

export function formatCustomDay(day: string) {
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

/** Short text for chips and the export summary, e.g. "Últimos 30 dias" or "01/11/2026 a 30/11/2026". */
export function describeCustomDateFilter(value: CustomDateFilterValue) {
  if (value.preset !== 'custom') return CUSTOM_DATE_PRESET_LABELS[value.preset];
  if (value.from && value.to) return `${formatCustomDay(value.from)} a ${formatCustomDay(value.to)}`;
  if (value.from) return `a partir de ${formatCustomDay(value.from)}`;
  if (value.to) return `até ${formatCustomDay(value.to)}`;
  return 'escolha as datas';
}
