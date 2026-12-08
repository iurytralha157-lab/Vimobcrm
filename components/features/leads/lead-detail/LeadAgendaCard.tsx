import type { Locale } from 'date-fns';
import type { ScheduleEvent } from '@/hooks/use-schedule-events';
import { NextScheduleHighlight } from './NextScheduleHighlight';
import { pickNextScheduleEvent } from './next-schedule';

type LeadAgendaCardProps = {
  events: ScheduleEvent[];
  pending: boolean;
  error: boolean;
  manageable: boolean;
  locale: Locale;
  timeZone: string | null;
  hasNextPage: boolean;
  fetchingNextPage: boolean;
  onFetchMore: () => void;
  mobile: boolean;
  onRetry: () => void;
  onView: (event: ScheduleEvent) => void;
  onResolve: (event: ScheduleEvent, kind: 'pick' | 'rescheduled') => void;
};

/** "Agenda" block: the next visible open appointment or the current empty state. */
export function LeadAgendaCard({ events, pending, error, manageable, locale, timeZone, hasNextPage, fetchingNextPage, onFetchMore, mobile, onRetry, onView, onResolve }: LeadAgendaCardProps) {
  const visibleEvents = events.filter((event) => !event.is_masked);
  const hasNext = Boolean(pickNextScheduleEvent(visibleEvents));

  return (
    <section data-tour="lead-detail-agenda" className="lead-agenda-card min-w-0 rounded-[8px] bg-[var(--app-surface-soft)] p-3">
      <span className="mb-2 block text-[10px]! font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">Agenda</span>
      {pending && events.length === 0 ? (
        <p className="text-xs font-light text-[var(--app-text-tertiary)]">Carregando a agenda…</p>
      ) : error && events.length === 0 ? (
        <div className="flex items-center gap-2 text-xs font-light text-[var(--app-text-secondary)]">
          Não foi possível carregar a agenda.
          <button type="button" onClick={onRetry} className="rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 py-1 text-xs font-extralight! hover:text-primary">Tentar de novo</button>
        </div>
      ) : !timeZone ? (
        <p className="text-xs font-light text-[var(--app-text-tertiary)]">Fuso horário da agenda indisponível.</p>
      ) : hasNext ? (
        <NextScheduleHighlight
          events={visibleEvents}
          locale={locale}
          timeZone={timeZone}
          manageable={manageable}
          mobile={mobile}
          onView={onView}
          onComplete={(event) => onResolve(event, 'pick')}
          onReschedule={(event) => onResolve(event, 'rescheduled')}
        />
      ) : (
        <p className="text-xs font-light text-[var(--app-text-tertiary)]">Nenhum compromisso marcado</p>
      )}
      {timeZone && hasNextPage && !error && (
        <button type="button" disabled={fetchingNextPage} onClick={onFetchMore} className="mt-2 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 py-1 text-xs font-light disabled:opacity-60">
          {fetchingNextPage ? 'Carregando…' : 'Ver mais compromissos'}
        </button>
      )}
    </section>
  );
}
