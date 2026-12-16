import { useId, useState, type ComponentProps } from 'react';
import type { Locale } from 'date-fns';
import { X } from 'lucide-react';
import { LeadCadencePanel } from '@/components/features/leads/LeadCadencePanel';
import type { ScheduleEvent } from '@/hooks/use-schedule-events';
import type { LeadCadenceTaskState } from '@/lib/validation/lead-cadence-state';
import type { LeadFeedbackKind } from '@/lib/validation/lead-feedback';
import { cn } from '@/lib/utils';
import type { LeadFeedbackMention, LeadFeedbackPendingAttachment } from '@/lib/lead-feedback-extras';
import { LeadAgendaCard } from './LeadAgendaCard';
import { LeadFeedbackComposer } from './LeadFeedbackComposer';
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
    /** The audio and the images are being sent before the feedback is registered. */
    uploading?: boolean;
    leadId: string;
    organizationId: string | null;
    actorId: string | null;
    /** Recorded audio and images that go with this feedback. */
    attachments: LeadFeedbackPendingAttachment[];
    onAttachmentsChange: (change: (current: LeadFeedbackPendingAttachment[]) => LeadFeedbackPendingAttachment[]) => void;
    /** Colleagues picked with "@". */
    mentions: LeadFeedbackMention[];
    onMentionsChange: (change: (current: LeadFeedbackMention[]) => LeadFeedbackMention[]) => void;
    /** Present only for users who can manage the agenda. */
    nextContact?: {
      days: number | null;
      type: 'call' | 'message';
      onChange: (days: number | null) => void;
      onTypeChange: (type: 'call' | 'message') => void;
    };
    leadFirstName: string;
  };
};

const KINDS: Array<{ id: LeadFeedbackKind; label: string }> = [
  { id: 'note', label: 'Anotação' }, { id: 'call', label: 'Ligação' }, { id: 'message', label: 'Mensagem' },
];
const NEXT_CONTACT_OPTIONS = [{ days: 1, label: 'Amanhã' }, { days: 3, label: 'Em 3 dias' }, { days: 7, label: 'Em 1 semana' }];
const NEXT_CONTACT_TYPES: Array<{ id: 'call' | 'message'; label: string }> = [{ id: 'call', label: 'Ligação' }, { id: 'message', label: 'Mensagem' }];
const DAY_MS = 86_400_000;
const dateInputValue = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
/** Local day `days` from today, as the value of a date input. */
function dayFromToday(now: number, days: number) {
  const date = new Date(now);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return dateInputValue(date);
}
/** Whole days between today and a date input value; null when it is not a future day. */
function daysUntil(now: number, value: string) {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return null;
  const today = new Date(now);
  const days = Math.round((new Date(year, month - 1, day, 12).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12).getTime()) / DAY_MS);
  return days >= 1 ? days : null;
}

export function LeadDetailActions({ mobile, now, schedule, cadence, feedback }: LeadDetailActionsProps) {
  const [cadenceOpen, setCadenceOpen] = useState(false);
  const chip = (active: boolean) => cn('inline-flex items-center rounded-[6px] px-3 text-xs font-extralight! transition-colors',
    mobile ? 'h-10 justify-center' : 'h-6', active ? 'bg-primary text-primary-foreground' : 'bg-[var(--app-surface-hover)] text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]');
  const revalidating = feedback.revalidating === true && !feedback.pending;
  const disabled = !feedback.canProgress || feedback.pending || revalidating;
  // An audio or an image alone is a feedback too.
  const hasFeedback = Boolean(feedback.value.trim()) || feedback.attachments.length > 0;
  const nextContact = feedback.nextContact;
  const [customDate, setCustomDate] = useState(false);
  const customActive = Boolean(nextContact && nextContact.days !== null && (customDate || !NEXT_CONTACT_OPTIONS.some((option) => option.days === nextContact.days)));
  const feedbackId = useId();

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
        <LeadFeedbackComposer
          id={feedbackId}
          mobile={mobile}
          value={feedback.value}
          onChange={feedback.onChange}
          fieldDisabled={!feedback.canProgress && !revalidating}
          readOnly={revalidating}
          toolsDisabled={disabled}
          leadId={feedback.leadId}
          organizationId={feedback.organizationId}
          actorId={feedback.actorId}
          attachments={feedback.attachments}
          onAttachmentsChange={feedback.onAttachmentsChange}
          mentions={feedback.mentions}
          onMentionsChange={feedback.onMentionsChange}
        >
          {(tools) => (
        <div className={cn('flex flex-wrap items-center gap-1.5 pt-2', mobile && 'grid grid-cols-3')}>
          {tools}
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
            {feedback.uploading ? 'Enviando anexos…' : feedback.pending ? 'Registrando…' : 'Registrar feedback'}
          </button>
        </div>
          )}
        </LeadFeedbackComposer>
        {nextContact && nextContact.days !== null && (
          <div className="mt-2.5 flex flex-col gap-2 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[10px] font-light text-[var(--app-text-tertiary)]">Quando falar de novo?</span>
              <div role="radiogroup" aria-label="Quando falar de novo?" className="flex flex-wrap items-center gap-1.5">
                {NEXT_CONTACT_OPTIONS.map((option) => (
                  <button key={option.days} type="button" role="radio" aria-checked={!customActive && nextContact.days === option.days} disabled={disabled} onClick={() => { setCustomDate(false); nextContact.onChange(option.days); }} className={chip(!customActive && nextContact.days === option.days)}>
                    {option.label}
                  </button>
                ))}
                <button type="button" role="radio" aria-checked={customActive} disabled={disabled} onClick={() => setCustomDate(true)} className={chip(customActive)}>
                  Personalizado
                </button>
                {customActive && (
                  <input
                    type="date"
                    aria-label="Data do próximo contato"
                    value={dayFromToday(now, nextContact.days)}
                    min={dayFromToday(now, 1)}
                    disabled={disabled}
                    onChange={(event) => { const days = daysUntil(now, event.target.value); if (days !== null) nextContact.onChange(days); }}
                    className={cn('min-w-0 rounded-[6px] border-0 bg-[var(--app-surface-soft)] px-2 font-light text-[var(--app-text-primary)] outline-none focus-visible:ring-1 focus-visible:ring-primary/50', mobile ? 'h-10 text-base' : 'h-6 text-xs')}
                  />
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[10px] font-light text-[var(--app-text-tertiary)]">Como vai ser o contato?</span>
              <div role="radiogroup" aria-label="Como vai ser o contato?" className="flex flex-wrap gap-1.5">
                {NEXT_CONTACT_TYPES.map((type) => (
                  <button key={type.id} type="button" role="radio" aria-checked={nextContact.type === type.id} disabled={disabled} onClick={() => nextContact.onTypeChange(type.id)} className={chip(nextContact.type === type.id)}>
                    {type.label}
                  </button>
                ))}
              </div>
            </div>
            <span className="text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">
              Ao registrar, o contato já fica na Agenda para esse dia, às 09:00. Assim ninguém esquece de voltar para {feedback.leadFirstName}.
            </span>
          </div>
        )}
      </section>
    </>
  );
}
