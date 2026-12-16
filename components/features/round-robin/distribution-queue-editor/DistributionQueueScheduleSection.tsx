'use client';

import { Clock } from 'lucide-react';
import { useId, useRef } from 'react';
import { COMPACT_SWITCH_CLASS_NAME, EDITOR_HINT_CLASS_NAME, EDITOR_INPUT_CLASS_NAME, EDITOR_ROW_CLASS_NAME, EDITOR_SECONDARY_BUTTON_CLASS_NAME, EditorSection } from '@/components/shared/forms/EditorSection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { createQueueOperatingSchedule, isQueueOperatingScheduleDraft, QUEUE_WEEKDAYS, queueHoursError, queueScheduleError } from '@/lib/round-robin/operating-schedule';
import { queueOperatingDaySchema, type QueueOperatingDay, type QueueOperatingSchedule } from '@/lib/validation/queue-runtime';

interface Props {
  schedule?: QueueOperatingSchedule;
  available: boolean;
  checking?: boolean;
  onRetry?: () => void;
  onChange: (schedule: QueueOperatingSchedule) => void;
  onClear?: () => void;
  poolNotificationsEnabled?: boolean;
  onPoolNotificationsChange?: (enabled: boolean) => void;
  /**
   * 'hours': the queue only stops distributing outside these hours and the lead
   * waits in the unassigned pool. The pool warning is push only, so the
   * WhatsApp switch of the calendar does not apply.
   */
  mode?: 'calendar' | 'hours';
}

export function DistributionQueueScheduleSection({ schedule, available, checking, onRetry, onChange, onClear, poolNotificationsEnabled = false, onPoolNotificationsChange, mode = 'calendar' }: Props) {
  const hoursOnly = mode === 'hours';
  const fieldId = useId();
  const previousHours = useRef(new WeakMap<QueueOperatingDay, Pick<QueueOperatingDay, 'start_time' | 'end_time'>>());
  const emptyHours = { start_time: null, end_time: null };
  const timezoneId = `${fieldId}-timezone`;
  const secondaryButton = cn(EDITOR_SECONDARY_BUTTON_CLASS_NAME, 'self-start bg-[var(--app-surface-solid)]');
  if (!available) return (
    <EditorSection tourId="distribution-queue-schedule" icon={Clock} title="Horário da fila" className="flex-1">
      <p role="status" className={EDITOR_HINT_CLASS_NAME}>
        {checking ? 'Verificando disponibilidade da escala semanal…' : onRetry ? 'Não foi possível verificar a disponibilidade da escala semanal.' : 'A escala semanal ainda não está disponível neste ambiente.'}
      </p>
      {!checking && onRetry && <Button type="button" variant="outline" className={secondaryButton} onClick={onRetry}>Tentar novamente</Button>}
      {schedule !== undefined && onClear && <Button type="button" variant="outline" className={secondaryButton} onClick={onClear}>Continuar sem escala</Button>}
    </EditorSection>
  );
  if (schedule !== undefined && !isQueueOperatingScheduleDraft(schedule)) return (
    <EditorSection tourId="distribution-queue-schedule" icon={Clock} title="Horário da fila" className="flex-1">
      <p role="alert" className="text-[11px] text-destructive">A escala salva está em um formato inválido. Defina os horários para revisar a configuração antes de salvar.</p>
      <Button type="button" variant="outline" className={secondaryButton} onClick={() => onChange(createQueueOperatingSchedule())}>Revisar horário da fila</Button>
    </EditorSection>
  );
  const error = queueScheduleError(schedule) ?? (hoursOnly ? queueHoursError(schedule) : null);
  const setDay = (day: QueueOperatingDay, patch: Partial<QueueOperatingDay>, retainedHours = previousHours.current.get(day)) => {
    if (!schedule) return;
    const nextDay = { ...day, ...patch };
    if (nextDay.is_all_day && retainedHours) previousHours.current.set(nextDay, retainedHours);
    onChange({ ...schedule, days: schedule.days.map((entry) => entry === day ? nextDay : entry) });
  };
  const setActive = (day: QueueOperatingDay, checked: boolean) => {
    const closed = { ...day, is_active: false };
    setDay(day, !checked && !queueOperatingDaySchema.safeParse(closed).success
      ? { is_active: false, ...emptyHours }
      : { is_active: checked });
  };
  const setAllDay = (day: QueueOperatingDay, checked: boolean) => {
    const retained = checked ? { start_time: day.start_time, end_time: day.end_time } : previousHours.current.get(day);
    setDay(day, { is_all_day: checked, ...(checked ? emptyHours : retained ?? emptyHours) }, retained);
  };
  const timeInput = cn(EDITOR_INPUT_CLASS_NAME, 'h-8 w-full min-w-0 bg-[var(--app-surface-soft)] px-2 py-0 tabular-nums max-sm:text-base!');
  return (
    <EditorSection
      tourId="distribution-queue-schedule"
      icon={Clock}
      title="Horário semanal da fila"
      description="Opcional. A entrada de leads continua aberta; fora destes horários, os leads aguardam no bolsão desta fila."
      className="flex-1"
    >
      <p className={EDITOR_HINT_CLASS_NAME}>A escala dos integrantes de equipes também é respeitada na distribuição automática.</p>
      {!schedule ? (
        <div className={cn(EDITOR_ROW_CLASS_NAME, 'flex-wrap justify-between gap-3 py-3')}>
          <p className={EDITOR_HINT_CLASS_NAME}>Sem escala semanal, a fila usa o funcionamento padrão. A escala é opcional.</p>
          <Button type="button" variant="outline" className={cn(EDITOR_SECONDARY_BUTTON_CLASS_NAME, 'shrink-0')} onClick={() => onChange(createQueueOperatingSchedule())}>Definir horário da fila</Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex min-w-0 max-w-[320px] flex-[1_1_200px] flex-col gap-1.5">
              <Label htmlFor={timezoneId} className="text-[11px] font-light text-[var(--app-text-secondary)]">Fuso horário</Label>
              <Input id={timezoneId} value={schedule.timezone} maxLength={100} list={`${timezoneId}-options`} placeholder="Ex.: America/Sao_Paulo" onChange={(event) => onChange({ ...schedule, timezone: event.target.value })} className={cn(EDITOR_INPUT_CLASS_NAME, 'py-0 max-sm:text-base!')} />
              <datalist id={`${timezoneId}-options`}><option value="America/Sao_Paulo" /><option value="America/Manaus" /><option value="America/Cuiaba" /><option value="America/Rio_Branco" /><option value="America/Noronha" /><option value="UTC" /></datalist>
            </div>
            {onClear && <Button type="button" variant="outline" className={secondaryButton} onClick={onClear}>Continuar sem escala</Button>}
          </div>
          <div className="flex flex-col gap-1.5">
            {schedule.days.map((day) => {
              const name = QUEUE_WEEKDAYS[day.day_of_week];
              const dayId = `${fieldId}-day-${day.day_of_week}`;
              return (
                <div key={day.day_of_week} className={cn(EDITOR_ROW_CLASS_NAME, 'flex-nowrap gap-2 py-1.5 xl:gap-2.5', !day.is_active && 'text-[var(--app-text-tertiary)]')}>
                  <Switch id={dayId} aria-label={`Distribuir em ${name}`} checked={day.is_active} onCheckedChange={(checked) => setActive(day, checked)} className={COMPACT_SWITCH_CLASS_NAME} />
                  <Label htmlFor={dayId} className="w-9 shrink-0 truncate font-light xl:w-[92px]" title={name}><span className="xl:hidden">{name.slice(0, 3)}</span><span className="hidden xl:inline">{name}</span></Label>
                  {day.is_active ? (
                    <>
                      <Label htmlFor={`${dayId}-all`} className="flex shrink-0 items-center gap-1.5 text-[11px] font-light text-[var(--app-text-secondary)]" title="Dia inteiro (24h)">
                        <Switch id={`${dayId}-all`} aria-label={`Distribuir 24h em ${name}`} checked={day.is_all_day} onCheckedChange={(checked) => setAllDay(day, checked)} className={COMPACT_SWITCH_CLASS_NAME} />
                        <span className="hidden xl:inline">24h</span>
                      </Label>
                      {day.is_all_day ? (
                        <span className="min-w-0 flex-1 truncate text-right text-[11px] text-[var(--app-text-secondary)]">Distribui o dia inteiro</span>
                      ) : (
                        <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
                          {day.start_time && day.end_time && day.start_time > day.end_time && <span className="min-w-0 truncate text-[11px] text-[var(--app-text-secondary)]" title="Termina no dia seguinte.">Termina no dia seguinte.</span>}
                          <Input type="time" aria-label={`Início em ${name}`} value={day.start_time ?? ''} step={60} className={cn(timeInput, 'w-[92px] min-w-[64px] shrink')} onChange={(event) => setDay(day, { start_time: event.target.value || null })} />
                          <span className="shrink-0 text-[11px] text-[var(--app-text-tertiary)]">até</span>
                          <Input type="time" aria-label={`Fim em ${name}`} value={day.end_time ?? ''} step={60} className={cn(timeInput, 'w-[92px] min-w-[64px] shrink')} onChange={(event) => setDay(day, { end_time: event.target.value || null })} />
                        </div>
                      )}
                    </>
                  ) : <span className="min-w-0 flex-1 truncate text-right text-[11px]">Sem turno próprio</span>}
                </div>
              );
            })}
          </div>
          {!hoursOnly && !schedule.days.some((day) => day.is_active) && <p className={EDITOR_HINT_CLASS_NAME}>Todos os dias estão fechados; os leads recebidos aguardarão no bolsão desta fila.</p>}
          <p className={EDITOR_HINT_CLASS_NAME}>O início está incluído; no horário de fim a fila fecha. {hoursOnly ? 'Pegar um lead do bolsão continua disponível fora do horário.' : 'Assumir um lead autorizado continua disponível fora da escala.'}</p>
          {hoursOnly && <p data-queue-hours-pool-note className={EDITOR_HINT_CLASS_NAME}>Fora do horário, os participantes desta fila, os líderes deles e os administradores recebem o aviso do bolsão só por push. Quem pegar o lead vira o responsável.</p>}
          {!hoursOnly && onPoolNotificationsChange && <div className={cn(EDITOR_ROW_CLASS_NAME, 'items-start gap-3 py-3')}>
            <Switch id={`${fieldId}-pool-notifications`} checked={poolNotificationsEnabled} onCheckedChange={onPoolNotificationsChange} />
            <div className="min-w-0 space-y-0.5">
              <Label htmlFor={`${fieldId}-pool-notifications`} className="text-[12px] font-light">Avisar participantes e líderes por WhatsApp</Label>
              <p className={EDITOR_HINT_CLASS_NAME}>Quando houver leads aguardando no bolsão, avisar somente os participantes e líderes autorizados desta fila. O envio depende da configuração de WhatsApp disponível.</p>
            </div>
          </div>}
        </>
      )}
      {error && <p role="alert" className="text-[11px] text-destructive">{error}</p>}
    </EditorSection>
  );
}
