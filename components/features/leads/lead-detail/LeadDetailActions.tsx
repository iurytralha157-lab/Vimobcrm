import { useId, useState, type ComponentProps } from 'react';
import type { Locale } from 'date-fns';
import { X } from 'lucide-react';
import { LeadCadencePanel } from '@/components/features/leads/LeadCadencePanel';
import type { ScheduleEvent } from '@/hooks/use-schedule-events';
import type { LeadCadenceTaskState } from '@/lib/validation/lead-cadence-state';
import type { LeadFeedbackKind } from '@/lib/validation/lead-feedback';
import { cn } from '@/lib/utils';
import { useControlledText } from '@/hooks/use-controlled-text';
import { LeadAgendaCard } from './LeadAgendaCard';
import { LeadNextActionCard } from './LeadNextActionCard';

type LeadDetailActionsProps = {
  mobile: boolean;
  now: number;
  schedule: {
    visible: boolean;
    manageable: boolean;
    events: ScheduleEvent[];
    locale: Locale;
    timeZone: string | null;
    error: boolean;
    pending: boolean;
    hasNextPage: boolean;
    fetchingNextPage: boolean;
    onFetchMore: () => void;
    onRefetch: () => void;
    onEditEvent: (event: ScheduleEvent) => void;
    /** Open the existing result step for a visit/meeting ("Concluir" / "Remarcar"). */
    onResolveEvent: (event: ScheduleEvent, kind: 'pick' | 'rescheduled') => void;
  };
  cadence: ComponentProps<typeof LeadCadencePanel> & { onComplete: (task: LeadCadenceTaskState) => void };
  feedback: {
    value: string;
    kind: LeadFeedbackKind;
    canProgress: boolean;
    revalidating?: boolean;
    pending: boolean;
    onChange: (value: string) => void;
    onKindChange: (kind: LeadFeedbackKind) => void;
    onSave: () => void;
    /** Present only for users who can manage the agenda. */
    nextContact?: { days: number | null; onChange: (days: number | null) => void };
    leadFirstName: string;
  };
};

const KINDS: Array<{ id: LeadFeedbackKind; label: string }> = [
  { id: 'note', label: 'Anotação' }, { id: 'call', label: 'Ligação' }, { id: 'message', label: 'Mensagem' },
];
const NEXT_CONTACT_OPTIONS = [{ days: 1, label: 'Amanhã' }, { days: 3, label: 'Em 3 dias' }, { days: 7, label: 'Em 1 semana' }];

export function LeadDetailActions({ mobile, now, schedule, cadence, feedback }: LeadDetailActionsProps) {
  const [cadenceOpen, setCadenceOpen] = useState(false);
  const chip = (active: boolean) => cn('inline-flex items-center rounded-[6px] px-3 text-xs font-extralight! transition-colors',
    mobile ? 'h-10 justify-center' : 'h-6', active ? 'bg-primary text-primary-foreground' : 'bg-[var(--app-surface-hover)] text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]');
  const revalidating = feedback.revalidating === true && !feedback.pending;
  const disabled = !feedback.canProgress || feedback.pending || revalidating;
  const hasFeedback = Boolean(feedback.value.trim());
  const nextContact = feedback.nextContact;
  const feedbackId = useId();
  // The draft lives in the query cache, which answers a tick later; without this the caret jumps to the end.
  const [feedbackText, changeFeedbackText] = useControlledText(feedback.value, feedback.onChange);

  return (
    <>
      <div className="@container/lead-actions">
        <div className={cn('grid gap-3', !mobile && schedule.visible && '@min-[640px]/lead-actions:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]')}>
          <LeadNextActionCard
            state={cadence.state}
            isLoading={cadence.isLoading}
            error={cadence.error}
            canOperate={cadence.canOperate}
            isCompleting={Boolean(cadence.isCompleting)}
            mobile={mobile}
            now={now}
            onComplete={cadence.onComplete}
            onOpenCadence={() => setCadenceOpen(true)}
            onRetry={() => cadence.onRetry?.()}
          />
          {schedule.visible && (
            <LeadAgendaCard
              events={schedule.events}
              pending={schedule.pending}
              error={schedule.error}
              manageable={schedule.manageable}
              locale={schedule.locale}
              timeZone={schedule.timeZone}
              hasNextPage={schedule.hasNextPage}
              fetchingNextPage={schedule.fetchingNextPage}
              onFetchMore={schedule.onFetchMore}
              mobile={mobile}
              onRetry={schedule.onRefetch}
              onView={schedule.onEditEvent}
              onResolve={schedule.onResolveEvent}
            />
          )}
        </div>
      </div>

      {cadenceOpen && (
        <section aria-label="Cadência completa" className="relative rounded-[8px] bg-[var(--app-surface-soft)] p-3">
          <button type="button" aria-label="Fechar cadência" onClick={() => setCadenceOpen(false)} className="absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-[6px] hover:bg-[var(--app-surface-hover)]">
            <X strokeWidth={1.5} className="size-3.5" />
          </button>
          <LeadCadencePanel {...cadence} />
        </section>
      )}

      <section data-tour="lead-detail-feedback" className="rounded-[8px] bg-[var(--app-surface-soft)] p-2">
        <label htmlFor={feedbackId} className="sr-only">Feedback do atendimento</label>
        <textarea
          id={feedbackId}
          placeholder="Como foi o contato? Perfil, objeções, próximos passos…"
          value={feedbackText}
          onChange={(event) => changeFeedbackText(event.target.value)}
          disabled={!feedback.canProgress && !revalidating}
          readOnly={revalidating}
          className={cn('block w-full resize-none rounded-[6px] border-0 bg-[var(--app-surface-solid)] px-3 py-2.5 font-light outline-none placeholder:text-[var(--app-text-tertiary)] disabled:opacity-60', mobile ? 'h-24 text-base' : 'h-[60px] text-xs')}
        />
        <div className={cn('flex flex-wrap items-center gap-1.5 pt-2', mobile && 'grid grid-cols-3')}>
          <div role="radiogroup" aria-label="Tipo do registro" className={cn('flex gap-1.5', mobile && 'col-span-3 grid grid-cols-3')}>
            {KINDS.map((kind) => (
              <button key={kind.id} type="button" role="radio" aria-checked={feedback.kind === kind.id} disabled={disabled} onClick={() => feedback.onKindChange(kind.id)} className={chip(feedback.kind === kind.id)}>
                {kind.label}
              </button>
            ))}
          </div>
          {nextContact && (
            <label className={cn('flex cursor-pointer items-center gap-1 px-1.5 text-xs font-extralight!', mobile ? 'col-span-3 h-10' : 'ml-1', disabled && 'cursor-default', disabled && !revalidating && 'opacity-60')}>
              <input type="checkbox" checked={nextContact.days !== null} disabled={disabled} onChange={(event) => nextContact.onChange(event.target.checked ? 1 : null)} className="h-3.5 w-3.5 accent-[var(--vimob-accent)]" />
              Agendar próximo contato
            </label>
          )}
          {!mobile && <span className="flex-1" />}
          <button
            type="button"
            disabled={disabled || !hasFeedback}
            onClick={() => { if (!disabled && hasFeedback) feedback.onSave(); }}
            className={cn('rounded-[6px] bg-primary px-3 text-xs font-extralight! text-primary-foreground hover:bg-primary/90',
              (!revalidating || !hasFeedback) && 'disabled:opacity-50', mobile ? 'col-span-3 h-11' : 'h-7')}
          >
            {feedback.pending ? 'Registrando…' : 'Registrar feedback'}
          </button>
        </div>
        {nextContact && nextContact.days !== null && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2.5">
            <span className="mr-1 text-xs font-light text-[var(--app-text-secondary)]">Quando falar de novo?</span>
            <div role="radiogroup" aria-label="Quando falar de novo?" className="flex flex-wrap gap-1.5">
              {NEXT_CONTACT_OPTIONS.map((option) => (
                <button key={option.days} type="button" role="radio" aria-checked={nextContact.days === option.days} disabled={disabled} onClick={() => nextContact.onChange(option.days)} className={chip(nextContact.days === option.days)}>
                  {option.label}
                </button>
              ))}
            </div>
            <span className="mt-1 basis-full text-xs font-light text-[var(--app-text-tertiary)]">
              Ao registrar, a Agenda abre nessa data para você confirmar o horário. Assim ninguém esquece de voltar para {feedback.leadFirstName}.
            </span>
          </div>
        )}
      </section>
    </>
  );
}
