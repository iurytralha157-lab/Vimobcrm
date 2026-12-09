'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, Bell, Calendar, CalendarDays, Check, ChevronRight, Clock, Home, Loader2, MapPin, Plus, Search, X } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { LeadVisitCompanionPicker } from '@/components/features/leads/lead-detail/LeadVisitCompanionPicker';
import { propertyLocation, type LeadLinkedProperty, type LeadPropertyOption } from '@/components/features/leads/lead-detail/LeadPropertiesPanel';
import { getConfirmedScheduleTimeZone } from '@/lib/schedule-time-zone';
import { leadDetailActionClassName } from '@/components/features/leads/lead-detail/utils';
import {
  VISIT_DURATIONS, VISIT_MEETING_PLACES, VISIT_TIME_SLOTS, buildVisitDayOptions, civilDayLabel, isPastVisitSlot, visitLocationText,
  visitSummary, visitSummaryLong, type VisitMeetingPlace,
} from '@/components/features/leads/lead-detail/visit-form-model';
import { useAuth } from '@/contexts/AuthContext';
import { useGoogleCalendarStatus } from '@/hooks/use-google-calendar';
import { getAvailableAssignees } from '@/lib/schedule-assignees';
import { useIsMobile } from '@/hooks/use-mobile';
import { useOrganizationModules } from '@/hooks/use-organization-modules';
import { useCreateScheduleEvent, useScheduleCapabilities } from '@/hooks/use-schedule-events';
import { useScheduleUsers } from '@/hooks/use-schedule-users';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { buildScheduleEventInterval } from '@/lib/schedule-event-draft';
import { scheduleCivilDateKeyToLocalDate } from '@/lib/schedule-time-zone';
import { formatLocalizedBRLCurrency } from '@/lib/utils/formatting';
import { cn } from '@/lib/utils';

const LABEL = 'text-[10px] font-[200]! uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]';
const SOFT = 'bg-[var(--app-surface-soft)]';
/** White grouped rows of the mobile sheet; lifted a little in dark mode so they stand out from the sheet. */
const GROUP = 'bg-[var(--app-surface-solid)] dark:bg-[var(--app-surface-hover)]';
const NATIVE_PICKER = 'absolute inset-0 size-full cursor-pointer text-base opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:size-full [&::-webkit-calendar-picker-indicator]:cursor-pointer';

export interface LeadVisitFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: {
    id: string; name: string; phoneLabel: string | null;
    assignedUserId: string | null; assigneeName: string | null; assigneeAvatarUrl?: string | null;
  };
  property: LeadLinkedProperty | null;
  /** The organization's property picker, opened by the given trigger. */
  renderPropertyPicker?: (input: { selectedId: string | null; onSelect: (property: LeadPropertyOption) => void; trigger: ReactNode }) => ReactNode;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || '?';
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={cn('h-7 w-[46px] shrink-0 rounded-full p-[3px] transition-colors', checked ? 'bg-primary' : 'bg-[var(--app-border)]')}>
      <span className={cn('block h-[22px] w-[22px] rounded-full bg-white transition-transform', checked && 'translate-x-[18px]')} />
    </button>
  );
}

/** Quick visit form of the lead card. The parent mounts it only while open, so every opening starts clean. */
export function LeadVisitForm({ open, onOpenChange, lead, property: linkedProperty, renderPropertyPicker }: LeadVisitFormProps) {
  const mobile = useIsMobile() === true;
  const { activeOrganization, profile } = useAuth();
  const { hasModule } = useOrganizationModules();
  const { hasPermission } = useUserPermissions();
  const organizationId = activeOrganization.organizationId;
  const [draftOrganizationId] = useState(organizationId);
  const canManageSchedule = Boolean(organizationId && organizationId === draftOrganizationId) &&
    hasModule('agenda') && hasPermission('schedule_manage');
  // Accounts without the properties module (vehicle protection, services) book without a property.
  const hasProperties = hasModule('properties');
  const capabilities = useScheduleCapabilities({ enabled: open });
  const timeZone = getConfirmedScheduleTimeZone(capabilities);
  const createEvent = useCreateScheduleEvent();
  const ownerId = lead.assignedUserId || profile?.id || null;
  const ownerIsMe = Boolean(ownerId && profile?.id && ownerId === profile.id);
  const ownerName = lead.assignedUserId ? lead.assigneeName || 'Responsável do lead' : 'Você';
  const googleStatus = useGoogleCalendarStatus({ enabled: open && ownerIsMe });
  const [openedAt] = useState(() => new Date());
  const [property, setProperty] = useState<LeadLinkedProperty | null>(linkedProperty);
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [time, setTime] = useState('');
  const [customTime, setCustomTime] = useState(false);
  const [duration, setDuration] = useState(60);
  const [place, setPlace] = useState<VisitMeetingPlace>(linkedProperty ? 'imovel' : 'imobiliaria');
  const [customPlace, setCustomPlace] = useState('');
  const [remindOwner, setRemindOwner] = useState(true);
  const [notes, setNotes] = useState('');
  const [companionPickerOpen, setCompanionPickerOpen] = useState(false);
  const [draftCompanionIds, setDraftCompanionIds] = useState<string[]>([]);
  const companionPickerId = useId();
  const requestRef = useRef<{ signature: string; id: string } | null>(null);

  const companionIds = draftCompanionIds.filter((id) => id !== ownerId);
  const scheduleUsers = useScheduleUsers({ enabled: open && canManageSchedule && (companionPickerOpen || companionIds.length > 0) });
  // Acompanhante pode ser qualquer colega ativo da conta, não só quem a pessoa lidera.
  const companionRoster = canManageSchedule && scheduleUsers.isSuccess ? scheduleUsers.allUsers : [];
  const availableCompanions = getAvailableAssignees(companionRoster, ownerId || '', companionIds);
  const companionNames = new Map(companionRoster.map((user) => [user.id, user.name]));
  const companionsReady = companionIds.every((id) => companionNames.has(id));

  const days = timeZone ? buildVisitDayOptions(openedAt, timeZone) : [];
  // After the last slot of today, start on tomorrow so the form never opens with every time blocked.
  const todayIsOver = Boolean(timeZone && days[0] && VISIT_TIME_SLOTS.every((slot) => isPastVisitSlot(days[0].key, slot, openedAt, timeZone)));
  const activeDay = dayKey ?? days[todayIsOver ? 1 : 0]?.key ?? null;
  const otherDay = Boolean(activeDay && !days.some((day) => day.key === activeDay));
  const choiceClassName = cn(leadDetailActionClassName, 'flex min-w-0 items-center justify-center px-1', mobile ? 'h-10' : 'h-8');
  const pickerClassName = cn(choiceClassName, 'relative cursor-pointer focus-within:ring-1 focus-within:ring-primary/50');
  const choiceTone = (active: boolean) => active
    ? 'bg-primary text-primary-foreground'
    : cn(mobile ? GROUP : SOFT, 'text-[var(--app-text-primary)] hover:bg-[var(--app-surface-hover)]');
  const propertyText = property ? [property.title || property.code || 'Imóvel', propertyLocation(property)].filter(Boolean).join(' · ') : null;
  const summary = visitSummary(activeDay, time, duration);
  const firstName = lead.name.split(/\s+/)[0] || lead.name;
  const isPast = (slot: string) => Boolean(timeZone && activeDay && isPastVisitSlot(activeDay, slot, openedAt, timeZone));
  const pastSlot = Boolean(time && isPast(time));
  const locationText = visitLocationText(place, propertyText, customPlace);
  const canSubmit = Boolean(canManageSchedule && companionsReady && timeZone && activeDay && /^\d{2}:\d{2}$/.test(time) && ownerId && !pastSlot && locationText && !createEvent.isPending);
  const googleConnected = Boolean(googleStatus.data?.connection && googleStatus.data.connection.sync_enabled && googleStatus.data.connection.sync_status !== 'disconnected');
  const price = property?.preco && property.preco > 0 ? formatLocalizedBRLCurrency(property.preco) : null;

  const pickTime = (slot: string) => { setCustomTime(false); setTime(slot); };
  const pickPlace = (next: VisitMeetingPlace) => { if (next !== 'imovel' || property) setPlace(next); };
  // Without access to the property catalog the row still shows what is linked, just without opening the picker.
  const choosePropertyTrigger = (children: ReactNode, className: string) => renderPropertyPicker
    ? renderPropertyPicker({
      selectedId: property?.id ?? null,
      onSelect: (picked) => { setProperty(picked); setPlace('imovel'); },
      trigger: <button type="button" className={className}>{children}</button>,
    })
    : <div className={className}>{children}</div>;

  const handleSubmit = async () => {
    if (!canSubmit || !timeZone || !activeDay || !ownerId) return;
    const date = scheduleCivilDateKeyToLocalDate(activeDay);
    const interval = date ? buildScheduleEventInterval({
      date, time, isAllDay: false, durationMinutes: duration, timeZone, preferredStartTime: null, allDaySpan: undefined,
    }) : null;
    if (!interval) return;
    const payload = {
      title: `Visita · ${lead.name}${property?.code ? ` · ${property.code}` : ''}`,
      description: notes.trim() || undefined,
      event_type: 'visit' as const,
      user_id: ownerId,
      assignee_ids: companionIds.length > 0 ? companionIds : undefined,
      lead_id: lead.id,
      property_id: property?.id ?? null,
      location: locationText,
      start_time: interval.startTime,
      end_time: interval.endTime,
      is_all_day: false,
      reminder_minutes: remindOwner ? 60 : null,
    };
    const signature = JSON.stringify(payload);
    if (requestRef.current?.signature !== signature) requestRef.current = { signature, id: crypto.randomUUID() };
    try {
      await createEvent.mutateAsync({ ...payload, client_request_id: requestRef.current.id });
      onOpenChange(false);
    } catch {
      // The schedule mutation already shows the error; keep the draft so the user can adjust and retry.
    }
  };

  const propertySection = mobile ? (
    <div className={cn('overflow-hidden rounded-[8px]', GROUP)}>
      {choosePropertyTrigger(
        <>
          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[8px] bg-primary/50 text-white"><Home strokeWidth={1.5} className="h-4 w-4" /></span>
          <span className="min-w-0 flex-1 text-left">
            <span className={cn('block', LABEL)}>Imóvel</span>
            {property ? (
              <>
                <span className="block truncate text-sm font-light">{property.title || property.code || 'Imóvel'}</span>
                <span className="block truncate text-xs font-light text-[var(--app-text-tertiary)]">{[propertyLocation(property), price].filter(Boolean).join(' · ')}</span>
              </>
            ) : (
              <>
                <span className="block text-sm font-light text-[var(--app-text-secondary)]">Escolher imóvel</span>
                <span className="block text-xs font-light text-amber-700 dark:text-amber-400">Sem imóvel a visita fica sem endereço</span>
              </>
            )}
          </span>
          <ChevronRight strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--app-text-tertiary)]" />
        </>,
        'flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5',
      )}
    </div>
  ) : (
    <section className="space-y-2">
      <h3 className={LABEL}>Imóvel</h3>
      {property ? (
        <div className={cn('flex items-center gap-3 rounded-[8px] p-2.5', SOFT)}>
          <span className="flex h-11 w-14 shrink-0 items-center justify-center rounded-[6px] bg-[var(--app-surface-solid)] text-[var(--app-text-tertiary)]"><Home strokeWidth={1.5} className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-normal">{property.title || property.code || 'Imóvel'}</span>
            <span className="block truncate text-xs font-light text-[var(--app-text-tertiary)]">{[property.code, propertyLocation(property)].filter(Boolean).join(' · ')}</span>
            {price && <span className="block text-xs font-light text-primary">{price}</span>}
          </span>
          {renderPropertyPicker && choosePropertyTrigger('Trocar', 'h-8 shrink-0 rounded-[6px] bg-[var(--app-surface-solid)] px-3 text-xs font-light hover:bg-[var(--app-surface-hover)]')}
        </div>
      ) : (
        <>
          {renderPropertyPicker && choosePropertyTrigger(
            <><Search strokeWidth={1.5} className="h-4 w-4" /><span className="flex-1 text-left">Buscar imóvel por código, bairro ou endereço</span><ChevronRight strokeWidth={1.5} className="h-4 w-4" /></>,
            cn('flex h-11 w-full items-center gap-2.5 rounded-[6px] px-3 text-[13px] font-light text-[var(--app-text-secondary)]', SOFT),
          )}
          <div className="flex items-center gap-2.5 rounded-[8px] bg-amber-500/10 px-3 py-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-amber-500 text-white"><AlertCircle strokeWidth={2} className="h-4 w-4" /></span>
            <span className="min-w-0">
              <span className="block text-[13px] font-normal text-amber-900 dark:text-amber-200">Visita sem imóvel</span>
              <span className="block text-xs font-light text-amber-800 dark:text-amber-300">Dá para agendar assim mesmo, mas fica sem endereço.</span>
            </span>
          </div>
        </>
      )}
    </section>
  );

  const daySection = (
    <section className="space-y-1.5">
      <h3 className={LABEL}>Dia</h3>
      <div className="grid grid-cols-3 gap-1.5">
        {days.map((day) => (
          <button key={day.key} type="button" aria-pressed={activeDay === day.key} onClick={() => setDayKey(day.key)}
            className={cn(choiceClassName, choiceTone(activeDay === day.key))}>
            {day.label}
          </button>
        ))}
        <label className={cn(pickerClassName, choiceTone(otherDay))}>
          <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.5} />
          <span className="truncate">{otherDay && activeDay ? civilDayLabel(activeDay) : 'Outra data'}</span>
          <input type="date" aria-label="Outra data" min={days[0]?.key} value={otherDay && activeDay ? activeDay : ''}
            onChange={(event) => { if (event.target.value) setDayKey(event.target.value); }}
            className={NATIVE_PICKER} />
        </label>
      </div>
    </section>
  );

  const timeSection = (
    <section className="space-y-1.5">
      <h3 className={LABEL}>Horário</h3>
      <div className={cn('grid gap-1.5', mobile ? 'grid-cols-4' : 'grid-cols-6')}>
        {VISIT_TIME_SLOTS.map((slot) => {
          const active = !customTime && time === slot;
          return (
            <button key={slot} type="button" aria-pressed={active} disabled={isPast(slot)} onClick={() => pickTime(slot)}
              className={cn(choiceClassName, choiceTone(active), 'disabled:cursor-not-allowed disabled:opacity-35')}>
              {slot}
            </button>
          );
        })}
        <label className={cn(pickerClassName, choiceTone(customTime && Boolean(time)), 'col-span-2')}>
          <Clock aria-hidden="true" strokeWidth={1.5} className="size-3.5 shrink-0" />
          <span>{customTime && time ? time : 'Outro horário'}</span>
          <input type="time" step={900} aria-label="Outro horário" value={customTime ? time : ''}
            onChange={(event) => { setCustomTime(true); setTime(event.target.value); }} className={NATIVE_PICKER} />
        </label>
      </div>
      <fieldset className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
        <legend className="sr-only">Duração</legend>
        <span aria-hidden="true" className={LABEL}>Duração</span>
        <div className="grid grid-cols-4 gap-1">
          {VISIT_DURATIONS.map((item) => (
            <label key={item.minutes} className={cn(pickerClassName, choiceTone(duration === item.minutes))}>
              <input type="radio" name="lead-visit-duration" value={item.minutes} checked={duration === item.minutes}
                onChange={() => setDuration(item.minutes)} className="sr-only" />
              <span className="whitespace-nowrap">{item.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {pastSlot && <p className="text-xs font-light text-destructive">Esse horário já passou. Escolha outro.</p>}
    </section>
  );

  const placeSection = (
    <section className="space-y-2">
      <h3 className={LABEL}>Onde vocês se encontram</h3>
      <div className={cn('grid gap-1.5', hasProperties ? 'grid-cols-3' : 'grid-cols-2')}>
        {VISIT_MEETING_PLACES.filter((item) => hasProperties || item.id !== 'imovel').map((item) => (
          <button key={item.id} type="button" aria-pressed={place === item.id} disabled={item.id === 'imovel' && !property} onClick={() => pickPlace(item.id)}
            className={cn(choiceClassName, choiceTone(place === item.id), 'disabled:cursor-not-allowed disabled:opacity-40')}>
            {!hasProperties && item.id === 'imobiliaria' ? (mobile ? 'Escritório' : 'No escritório') : mobile ? item.short : item.label}
          </button>
        ))}
      </div>
      {place === 'outro' && (
        <div className={cn('flex items-center gap-2 rounded-[6px] px-3', mobile ? cn('h-11', GROUP) : cn('h-9', SOFT))}>
          <MapPin strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--app-text-tertiary)]" />
          <input value={customPlace} maxLength={200} aria-label="Endereço ou ponto de encontro" placeholder="Endereço ou ponto de encontro" onChange={(event) => setCustomPlace(event.target.value)}
            className={cn('h-full min-w-0 flex-1 bg-transparent font-light outline-none placeholder:text-[var(--app-text-tertiary)]', mobile ? 'text-base' : 'text-xs')} />
        </div>
      )}
    </section>
  );

  const ownerAvatar = (
    <Avatar className={mobile ? 'h-[30px] w-[30px]' : 'h-7 w-7'}>
      <AvatarImage src={lead.assignedUserId ? lead.assigneeAvatarUrl || undefined : undefined} alt={ownerName} />
      <AvatarFallback className="bg-primary/50 text-[11px] font-light text-white">{initials(ownerName)}</AvatarFallback>
    </Avatar>
  );
  const companionActionClass = cn(leadDetailActionClassName, 'inline-flex min-h-10 shrink-0 items-center disabled:opacity-50',
    mobile ? 'bg-[var(--app-surface-soft)]' : 'pointer-fine:min-h-8 bg-[var(--app-surface-solid)] hover:bg-[var(--app-surface-hover)]');
  const addCompanion = (userId: string) => {
    if (!canManageSchedule || createEvent.isPending || !availableCompanions.some((user) => user.id === userId)) return;
    setDraftCompanionIds((current) => current.includes(userId) ? current : [...current, userId]);
  };
  const companionButton = canManageSchedule && ownerId && (
    <button type="button" disabled={createEvent.isPending} aria-expanded={companionPickerOpen}
      aria-controls={companionPickerOpen ? companionPickerId : undefined}
      onClick={() => setCompanionPickerOpen(!companionPickerOpen)}
      className={cn(companionActionClass, companionPickerOpen && 'bg-primary/10 text-primary')}>
      <Plus aria-hidden="true" />Acompanhante
    </button>
  );
  const whoSection = (
    <section className="space-y-2">
      {!mobile && <h3 className={LABEL}>Quem vai</h3>}
      <div className={cn('flex items-center rounded-[8px]', mobile ? cn('min-h-14 gap-3 px-3.5 py-2.5', GROUP) : cn('gap-2.5 px-2.5 py-2', SOFT))}>
        {ownerAvatar}
        {mobile ? (
          <span className="min-w-0 flex-1"><span className={cn('block', LABEL)}>Quem vai</span><span className="block truncate text-sm font-light">{ownerName}</span></span>
        ) : (
          <span className="min-w-0 flex-1 truncate text-[13px] font-light">{ownerName} <span className="text-[var(--app-text-tertiary)]">· responsável</span></span>
        )}
        {companionButton}
      </div>
      {canManageSchedule && companionIds.length > 0 && (
        <div role="group" aria-label="Acompanhantes selecionados" className="flex flex-wrap gap-1">
          {companionIds.map((id) => {
            const name = companionNames.get(id);
            return (
              <button key={id} type="button" aria-label={`Remover acompanhante ${name || 'indisponível'}`} disabled={createEvent.isPending}
                onClick={() => setDraftCompanionIds((current) => current.filter((userId) => userId !== id))}
                className={cn(companionActionClass, 'min-w-0 max-w-full', mobile ? GROUP : SOFT)}>
                <span className="truncate">{name || 'Acompanhante indisponível'}</span><X aria-hidden="true" className="shrink-0" />
              </button>
            );
          })}
        </div>
      )}
      {canManageSchedule && companionPickerOpen && (
        <div id={companionPickerId} className={cn('rounded-[8px] p-1', mobile ? GROUP : SOFT)}>
          {scheduleUsers.isError ? (
            <div className="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1">
              <p role="status" className="text-xs font-light text-[var(--app-text-secondary)]">Não foi possível carregar os acompanhantes.</p>
              <button type="button" className={companionActionClass} disabled={scheduleUsers.isFetching || createEvent.isPending}
                onClick={() => void scheduleUsers.refetch()}>Tentar novamente</button>
            </div>
          ) : scheduleUsers.isPending ? (
            <p role="status" className="px-2.5 py-2 text-xs font-light text-[var(--app-text-secondary)]">Carregando acompanhantes…</p>
          ) : (
            <LeadVisitCompanionPicker users={availableCompanions} mobile={mobile} onSelect={addCompanion} />
          )}
        </div>
      )}
      {canManageSchedule && companionIds.length > 0 && !companionsReady && !scheduleUsers.isPending && (
        <p role="status" className="text-xs font-light text-[var(--app-text-secondary)]">Confirme ou remova os acompanhantes indisponíveis para agendar.</p>
      )}
    </section>
  );

  const googleRow = ownerIsMe
    ? googleConnected
      ? { title: 'Colocar no Google Agenda', sub: 'Sua agenda do Google está conectada', ok: true }
      : { title: 'Colocar no Google Agenda', sub: 'Sua agenda do Google não está conectada', ok: false }
    : { title: 'Google Agenda do responsável', sub: `Entra na agenda do Google de ${ownerName}, se estiver conectada`, ok: true };
  const rowClass = mobile ? 'flex min-h-14 items-center gap-2.5 px-3.5 py-2.5' : cn('flex items-center gap-2.5 rounded-[8px] px-3 py-2.5', SOFT);
  const noticesSection = (
    <section className="space-y-2">
      <h3 className={LABEL}>Avisos</h3>
      <div className={cn(mobile ? cn('divide-y divide-[var(--app-border)] overflow-hidden rounded-[8px]', GROUP) : 'space-y-1.5')}>
        <div className={rowClass}>
          {!mobile && <Bell strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--app-text-tertiary)]" />}
          <span className="min-w-0 flex-1">
            <span className={cn('block', mobile ? 'text-sm font-light' : 'text-[13px] font-normal')}>Avisar o corretor no app</span>
            <span className="block text-xs font-light text-[var(--app-text-tertiary)]">Notificação para {ownerName}, 1 hora antes</span>
          </span>
          <Toggle checked={remindOwner} onChange={setRemindOwner} label="Avisar o corretor no app" />
        </div>
        <div className={rowClass}>
          {!mobile && <Calendar strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--app-text-tertiary)]" />}
          <span className="min-w-0 flex-1">
            <span className={cn('block', mobile ? 'text-sm font-light' : 'text-[13px] font-normal', !googleRow.ok && 'text-[var(--app-text-tertiary)]')}>{googleRow.title}</span>
            <span className={cn('block text-xs font-light', googleRow.ok ? 'text-[var(--app-text-tertiary)]' : 'text-destructive')}>{googleRow.sub}</span>
          </span>
          {googleRow.ok && ownerIsMe && <Check strokeWidth={2} className="h-4 w-4 shrink-0 text-primary" aria-label="Conectada" />}
          {!googleRow.ok && (
            <a href="/agenda" target="_blank" rel="noreferrer"
              className={cn('flex h-7 shrink-0 items-center rounded-[6px] px-2.5 text-xs font-light', mobile ? SOFT : 'bg-[var(--app-surface-solid)]')}>Conectar</a>
          )}
        </div>
      </div>
    </section>
  );

  const notesSection = (
    <section className="space-y-2">
      <label htmlFor="lead-visit-notes" className={cn('block', LABEL)}>Observações</label>
      <textarea id="lead-visit-notes" value={notes} maxLength={2000} placeholder={`Portaria, chave, quem mais vai, o que ${firstName} quer ver…`}
        onChange={(event) => setNotes(event.target.value)}
        className={cn('block w-full resize-none rounded-[6px] border-0 font-light outline-none placeholder:text-[var(--app-text-tertiary)] focus-visible:ring-1 focus-visible:ring-primary/30',
          mobile ? cn('h-[72px] px-3 py-2 text-base', GROUP) : cn('h-16 px-3 py-2 text-xs', SOFT))} />
    </section>
  );

  const submitIcon = createEvent.isPending ? <Loader2 strokeWidth={1.5} className="h-4 w-4 animate-spin" /> : <Check strokeWidth={1.5} className="h-4 w-4" />;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" onOpenAutoFocus={(event) => event.preventDefault()} overlayClassName="bg-black/30"
        className={cn('flex flex-col gap-0 p-0 shadow-none [&>button:last-child]:hidden',
          mobile ? 'w-full max-w-none [background:linear-gradient(var(--app-surface-soft),var(--app-surface-soft)),var(--app-surface-solid)] sm:max-w-none' : 'w-[470px] max-w-[100vw] sm:max-w-[470px]')}>
        {mobile ? (
          <header className="flex items-center gap-2 px-4 pb-3 pt-4">
            <button type="button" aria-label="Fechar" onClick={() => onOpenChange(false)} className={cn('flex h-9 w-9 items-center justify-center rounded-[6px]', GROUP)}>
              <X strokeWidth={1.5} className="h-4 w-4" />
            </button>
            <div className="min-w-0 flex-1 text-center">
              <SheetTitle className="text-base font-normal">Agendar visita</SheetTitle>
              <SheetDescription className="truncate text-xs font-light text-[var(--app-text-tertiary)]">{lead.name}</SheetDescription>
            </div>
            <span className="w-9" />
          </header>
        ) : (
          <header className="flex items-center gap-2.5 px-4 pb-3 pt-4">
            <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[6px] bg-primary/50 text-white"><Calendar strokeWidth={1.5} className="h-4 w-4" /></span>
            <div className="min-w-0 flex-1">
              <SheetTitle className="text-base font-normal">Agendar visita</SheetTitle>
              <SheetDescription className="truncate text-xs font-light text-[var(--app-text-tertiary)]">{[lead.name, lead.phoneLabel].filter(Boolean).join(' · ')}</SheetDescription>
            </div>
            <button type="button" aria-label="Fechar" onClick={() => onOpenChange(false)} className="flex h-[34px] w-[34px] items-center justify-center rounded-[6px] hover:bg-[var(--app-surface-soft)]">
              <X strokeWidth={1.5} className="h-4 w-4" />
            </button>
          </header>
        )}

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3 pt-1">
          {!timeZone && (
            <p role="status" className={cn('rounded-[8px] px-3 py-2.5 text-[13px] font-light', mobile ? GROUP : SOFT)}>
              {capabilities.isError ? 'Não foi possível carregar a agenda. Feche e tente de novo.' : 'Carregando a agenda…'}
            </p>
          )}
          {hasProperties && propertySection}
          {daySection}
          {timeSection}
          {placeSection}
          {whoSection}
          {noticesSection}
          {notesSection}
        </div>

        {mobile ? (
          <footer className="space-y-2.5 bg-[var(--app-surface-solid)] px-4 pb-5 pt-3 border-t border-[var(--app-border)]">
            <p className="text-center text-[13px] font-light text-[var(--app-text-secondary)]">{visitSummaryLong(activeDay, time, duration) ?? 'Escolha o dia e o horário'}</p>
            <button type="button" disabled={!canSubmit} onClick={() => void handleSubmit()}
              className={cn(leadDetailActionClassName, 'flex h-10 w-full items-center justify-center bg-primary text-primary-foreground disabled:opacity-50')}>
              {submitIcon}Agendar visita
            </button>
          </footer>
        ) : (
          <footer className="flex flex-wrap items-center gap-2 px-4 pb-4 pt-3 border-t border-[var(--app-border)]">
            <p className="basis-full text-xs font-light text-[var(--app-text-tertiary)]">{summary ? `Visita ${summary}` : 'Escolha o dia e o horário'}</p>
            <button type="button" onClick={() => onOpenChange(false)} className={cn(leadDetailActionClassName, 'h-10 hover:bg-[var(--app-surface-hover)]', SOFT)}>Cancelar</button>
            <button type="button" disabled={!canSubmit} onClick={() => void handleSubmit()}
              className={cn(leadDetailActionClassName, 'flex h-10 min-w-0 flex-1 items-center justify-center bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50')}>
              {submitIcon}<span className="truncate">Agendar{summary ? ` · ${summary}` : ' visita'}</span>
            </button>
          </footer>
        )}
      </SheetContent>
    </Sheet>
  );
}
