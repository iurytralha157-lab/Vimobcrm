import { isFinalScheduleStatus } from '@/lib/schedule-outcome';
import { getNextScheduleCivilDate, getScheduleCivilDateKey, scheduleCivilDateKeyToLocalDate } from '@/lib/schedule-time-zone';

/** The appointment turns red this long before it starts (and stays red while overdue). */
export const NEXT_SCHEDULE_ALERT_MINUTES = 60;

type SchedulePoint = { id: string; start_time: string | null; status?: string | null; is_masked?: boolean | null };

/** Earliest visible appointment still open, including overdue appointments. */
export function pickNextScheduleEvent<T extends SchedulePoint>(events: readonly T[]): T | null {
  let next: T | null = null;
  let nextTime = Number.POSITIVE_INFINITY;
  for (const event of events) {
    if (event.is_masked || isFinalScheduleStatus(event.status)) continue;
    const time = event.start_time ? Date.parse(event.start_time) : Number.NaN;
    if (!Number.isFinite(time) || time >= nextTime) continue;
    next = event;
    nextTime = time;
  }
  return next;
}

export function shouldScanForVisibleScheduleEvent(events: readonly SchedulePoint[]) {
  // The API orders open and masked events before visible, finalized events.
  return events.some((event) => event.is_masked) &&
    !events.some((event) => !event.is_masked && isFinalScheduleStatus(event.status)) &&
    !pickNextScheduleEvent(events);
}

export function getNextContactDate(now: number, days: number, timeZone: string) {
  const today = getScheduleCivilDateKey(now, timeZone);
  const targetDay = today ? getNextScheduleCivilDate(today, days) : null;
  return targetDay ? scheduleCivilDateKeyToLocalDate(targetDay) : null;
}

/** "em 3 dias", "em 2h 5min", "em 40 min", "agora", "atrasado há 20 min". */
export function describeScheduleCountdown(startTime: string, now: number): { label: string; alert: boolean } {
  const diffMinutes = Math.round((Date.parse(startTime) - now) / 60_000);
  const span = (minutes: number) => {
    if (minutes < 60) return `${minutes} min`;
    if (minutes < 24 * 60) {
      const hours = Math.floor(minutes / 60), rest = minutes % 60;
      return rest ? `${hours}h ${rest}min` : `${hours}h`;
    }
    const days = Math.floor(minutes / (24 * 60));
    return days === 1 ? '1 dia' : `${days} dias`;
  };
  if (diffMinutes < 0) return { label: `atrasado há ${span(-diffMinutes)}`, alert: true };
  if (diffMinutes === 0) return { label: 'agora', alert: true };
  return { label: `em ${span(diffMinutes)}`, alert: diffMinutes <= NEXT_SCHEDULE_ALERT_MINUTES };
}
