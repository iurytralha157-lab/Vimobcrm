import { useEffect, useState } from 'react';
import type { Locale } from 'date-fns';
import { Calendar } from 'lucide-react';
import type { ScheduleEvent } from '@/hooks/use-schedule-events';
import { isAttendanceScheduleType } from '@/lib/schedule-outcome';
import { formatScheduleZonedTime } from '@/lib/schedule-time-zone';
import { cn } from '@/lib/utils';
import { describeScheduleCountdown, pickNextScheduleEvent } from './next-schedule';

const typeLabels: Record<string, string> = {
  call: 'Ligação', email: 'E-mail', meeting: 'Reunião', task: 'Tarefa', message: 'Mensagem', visit: 'Visita',
};

type NextScheduleHighlightProps = {
  events: ScheduleEvent[];
  locale: Locale;
  timeZone: string;
  manageable: boolean;
  mobile: boolean;
  onView: (event: ScheduleEvent) => void;
  onComplete: (event: ScheduleEvent) => void;
  onReschedule: (event: ScheduleEvent) => void;
};

/** The next open appointment with a live countdown; red one hour before and while overdue. */
export function NextScheduleHighlight({ events, locale, timeZone, manageable, mobile, onView, onComplete, onReschedule }: NextScheduleHighlightProps) {
  const next = pickNextScheduleEvent(events);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!next) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [next]);
  if (!next) return null;

  const countdown = describeScheduleCountdown(next.start_time, now);
  const day = new Intl.DateTimeFormat(locale.code, { timeZone, day: '2-digit', month: 'short' }).format(new Date(next.start_time));
  const when = next.is_all_day ? day : `${day}, ${formatScheduleZonedTime(next.start_time, timeZone)}`;
  const canResolve = manageable && isAttendanceScheduleType(next.event_type);
  const button = cn('rounded-[6px] px-2.5 transition-colors', mobile ? (canResolve ? 'h-9 flex-1' : 'h-9 shrink-0 px-4') : 'h-6');
  const quiet = cn(button, 'text-xs', countdown.alert ? 'bg-[var(--app-surface-solid)] font-extralight! hover:bg-[var(--app-surface-hover)]' : 'bg-primary/50 font-light !text-white hover:bg-primary');

  return (
    <div data-next-schedule className={cn('flex flex-col gap-1.5 rounded-[8px] p-2', countdown.alert ? 'bg-red-500/10' : 'bg-[var(--app-surface-solid)]')}>
      <div className={cn('flex gap-2.5', mobile ? 'items-center' : 'items-start')}>
        <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-white', countdown.alert ? 'bg-red-600' : 'bg-primary/50')}>
          <Calendar strokeWidth={1.5} className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-normal leading-[17px]">{typeLabels[next.event_type || ''] || 'Compromisso'} · {next.title}</p>
          <p className={cn('text-[10px] font-light leading-[14px]', countdown.alert ? 'text-red-700 dark:text-red-300' : 'text-[var(--app-text-tertiary)]')}>{when}{mobile && <span role="timer"> · {countdown.label}</span>}</p>
        </div>
        {/* Phone with nothing to resolve: "Ver" sits on the same row, so the block is one line tall. */}
        {mobile && !canResolve && <button type="button" onClick={() => onView(next)} className={quiet}>Ver</button>}
      </div>
      <div className={cn('flex flex-wrap items-center gap-1.5', mobile && !canResolve && 'hidden')}>
        {!mobile && <span role="timer" className={cn('rounded-[6px] px-2 py-0.5 text-[10px] font-normal', countdown.alert ? 'bg-red-600 text-white' : 'bg-primary/10 text-primary')}>{countdown.label}</span>}
        {!mobile && <span className="flex-1" />}
        {!(mobile && !canResolve) && <button type="button" onClick={() => onView(next)} className={quiet}>Ver</button>}
        {canResolve && (
          <>
            <button type="button" onClick={() => onReschedule(next)} className={quiet}>Remarcar</button>
            <button type="button" onClick={() => onComplete(next)} className={cn(button, 'bg-primary text-[11px] font-light text-primary-foreground hover:bg-primary/90')}>Concluir</button>
          </>
        )}
      </div>
    </div>
  );
}
