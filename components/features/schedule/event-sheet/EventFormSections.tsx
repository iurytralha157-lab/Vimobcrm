import { useRef, type ReactNode } from "react";
import { ptBR } from "date-fns/locale";
import { CalendarDays, Check, Search, Trash2, X } from "lucide-react";
import Link from "next/link";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Calendar } from "@/components/ui/calendar";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  PropertyPickerDialog,
  type PropertyPickerProperty,
} from "@/components/features/properties/PropertyPickerDialog";
import type { Lead } from "@/hooks/use-leads";
import type {
  EventType,
  ScheduleEventVisibility,
} from "@/hooks/use-schedule-events";
import type { ScheduleComment } from "@/hooks/use-schedule-comments";
import type { Team } from "@/hooks/use-teams";
import { commandSearchFilter } from "@/lib/search-text";
import { cn } from "@/lib/utils";
import {
  agendaPopoverClass,
  eventTypes,
} from "@/components/features/schedule/event-sheet/config";
import {
  AVATAR,
  BTN,
  BTN_ON_CARD,
  BTN_PRIMARY,
  CARD,
  Chip,
  CHIP,
  CHIP_ON,
  FIELD,
  FIELD_ON_CARD,
  initials,
  LBL,
  OPTION_ROW,
  ProposalBadge,
  SECT,
  SectionLabel,
  SELECT,
  SS,
  TEXTAREA,
  Toggle,
  Warn,
} from "@/components/features/schedule/event-sheet/event-form-ui";
import {
  formatDurationLabel,
  formatScheduleTimestamp,
  getReminderLabel,
  recurrenceLimitLabels,
  recurrenceOptions,
  reminderOptions,
  scheduleDurationOptions,
  scheduleTimeChips,
  visibilityOptions,
  type AssigneeCandidate,
  type DisplayAssignee,
  type QuickDayOption,
  type RecurrenceRule,
  type SchedulePlaceKind,
} from "@/components/features/schedule/event-sheet/model";

const TYPE_ORDER: EventType[] = ["visit", "meeting", "call", "task", "message", "email"];

function typeConfig(type: EventType) {
  return eventTypes.find((item) => item.type === type) || eventTypes[3];
}

/* ------------------------------------------------------------------ header */

export function EventFormHeader({
  eventType,
  isMasked,
  title,
  subtitle,
  canDelete,
  isLoading,
  onDelete,
  onClose,
}: {
  eventType: EventType;
  isMasked: boolean;
  title: string;
  subtitle: string;
  canDelete: boolean;
  isLoading: boolean;
  onDelete: () => void;
  onClose: () => void;
}) {
  const TypeIcon = typeConfig(eventType).icon;
  return (
    <div className="flex shrink-0 items-center gap-2.5 px-5 pb-3 pt-[18px]">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[rgba(255,69,41,.5)] text-white">
        <TypeIcon size={16} strokeWidth={1.7} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="m-0 truncate text-[16px] font-normal text-[#151515] dark:text-[var(--app-text-primary)]">
          {isMasked ? "Horário ocupado" : title}
        </h2>
        <p className={cn(SS, "mt-0.5 truncate")}>{subtitle}</p>
      </div>
      {canDelete && (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <button
              type="button"
              className={cn(BTN, "w-[34px] bg-transparent p-0 text-[#b42318] dark:bg-transparent dark:text-red-300")}
              aria-label="Excluir atividade"
              title="Excluir atividade"
              disabled={isLoading}
            >
              <Trash2 size={15} strokeWidth={1.7} />
            </button>
          </AlertDialogTrigger>
          <AlertDialogContent className="rounded-[8px] border-0 bg-[var(--app-surface-solid)] !shadow-none">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-[14px] font-light">
                Excluir atividade?
              </AlertDialogTitle>
              <AlertDialogDescription className="text-[12px] font-light leading-[18px]">
                Esta ação não pode ser desfeita.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isLoading} className="h-9 rounded-[6px] border-0 bg-[var(--app-surface-soft)] text-[12px] font-light shadow-none hover:bg-[var(--app-surface-hover)]">
                Cancelar
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={onDelete}
                disabled={isLoading}
                className="h-9 rounded-[6px] border-0 bg-destructive/15 text-[12px] font-light text-destructive shadow-none hover:bg-destructive hover:text-destructive-foreground"
              >
                Excluir
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      <button
        type="button"
        onClick={onClose}
        disabled={isLoading}
        className={cn(BTN, "w-[34px] bg-transparent p-0 dark:bg-transparent")}
        aria-label="Fechar"
      >
        <X size={16} strokeWidth={1.7} />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------ status block */

export interface InlineOutcomeOption {
  value: string;
  label: string;
}

export function EventStatusBlock({
  statusLine,
  statusTone,
  googleLine,
  googleWarning,
  googleDescription,
  resultLine,
  resultNotes,
  outcomes,
  selectedOutcome,
  outcomeNotes,
  showOutcomeNotes,
  outcomeCta,
  outcomeCtaDisabled,
  outcomeHelp,
  rescheduling,
  canReopen,
  isLoading,
  onOutcomeChange,
  onOutcomeNotesChange,
  onConfirmOutcome,
  onReopen,
}: {
  statusLine: string;
  statusTone: "open" | "done" | "warning" | "cancelled";
  googleLine: string | null;
  googleWarning: { title: string; description: string; requiresConnection: boolean } | null;
  googleDescription: string | null;
  resultLine: string | null;
  resultNotes: string | null;
  outcomes: readonly InlineOutcomeOption[];
  selectedOutcome: string | null;
  outcomeNotes: string;
  showOutcomeNotes: boolean;
  outcomeCta: string;
  outcomeCtaDisabled: boolean;
  outcomeHelp: string | null;
  rescheduling: boolean;
  canReopen: boolean;
  isLoading: boolean;
  onOutcomeChange: (value: string | null) => void;
  onOutcomeNotesChange: (value: string) => void;
  onConfirmOutcome: () => void;
  onReopen: () => void;
}) {
  const dot =
    statusTone === "done" ? "bg-[#22a05a]"
      : statusTone === "warning" ? "bg-[#f5a524]"
        : statusTone === "cancelled" ? "bg-[#b42318]"
          : "bg-[#22a05a]";
  return (
    <div className="flex flex-col gap-2.5 rounded-[8px] bg-[#f4f5f6] p-3 dark:bg-white/[.04]">
      <div className="flex items-center gap-2">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", dot)} />
        <span className="min-w-0 flex-1">{statusLine}</span>
        {googleLine && <span className={cn(SS, "shrink-0")}>{googleLine}</span>}
      </div>
      {googleDescription && (
        <p className={cn(SS, "m-0")}>{googleDescription}</p>
      )}
      {googleWarning && (
        <Warn title={googleWarning.title} role="alert">
          {googleWarning.description}
          {googleWarning.requiresConnection && (
            <>
              {" "}
              <Link className="underline" href="/settings?tab=integrations&integration=google-calendar">
                Abrir integração Google
              </Link>
            </>
          )}
        </Warn>
      )}
      {resultLine && (
        <div className="rounded-[6px] bg-white px-3 py-2 dark:bg-white/[.06]">
          <div>{resultLine}</div>
          {resultNotes && <p className={cn(SS, "mt-1 whitespace-pre-wrap")}>{resultNotes}</p>}
        </div>
      )}
      {outcomes.length > 0 && (
        <>
          <div className={LBL}>Como foi?</div>
          <div className="flex flex-wrap gap-1.5">
            {outcomes.map((option) => (
              <Chip
                key={option.value}
                on={selectedOutcome === option.value}
                disabled={isLoading}
                className={cn(selectedOutcome !== option.value && "bg-white dark:bg-white/[.08]")}
                onClick={() =>
                  onOutcomeChange(selectedOutcome === option.value ? null : option.value)
                }
              >
                {option.label}
              </Chip>
            ))}
          </div>
          {rescheduling && (
            <p className={SS}>
              Escolha o novo dia e horário abaixo. Este horário fica no histórico como “remarcado”.
            </p>
          )}
          {selectedOutcome && (
            <>
              {showOutcomeNotes && (
                <textarea
                  aria-label="O que aconteceu?"
                  value={outcomeNotes}
                  onChange={(event) => onOutcomeNotesChange(event.target.value)}
                  placeholder="O que aconteceu? (opcional)"
                  rows={2}
                  data-field-on-card=""
                  className={cn(FIELD, TEXTAREA, FIELD_ON_CARD, "h-[60px]")}
                />
              )}
              {outcomeHelp && <p className={SS}>{outcomeHelp}</p>}
              <button
                type="button"
                className={cn(BTN, BTN_PRIMARY, "h-9")}
                disabled={outcomeCtaDisabled || isLoading}
                onClick={onConfirmOutcome}
              >
                {isLoading ? "Salvando..." : outcomeCta}
              </button>
            </>
          )}
        </>
      )}
      {canReopen && (
        <button type="button" className={cn(BTN, "h-8 self-start bg-white text-[12px] dark:bg-white/[.08]")} disabled={isLoading} onClick={onReopen}>
          Corrigir status
        </button>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- type/title */

export function EventTypeSection({
  value,
  disabled,
  typeLocked,
  attendanceTypesOnly,
  onChange,
}: {
  value: EventType;
  disabled: boolean;
  typeLocked: boolean;
  attendanceTypesOnly: boolean;
  onChange: (value: EventType) => void;
}) {
  return (
    <div className={SECT} data-tour="agenda-event-type">
      <div className={LBL}>Tipo</div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipo da atividade">
        {TYPE_ORDER.map((type) => {
          const config = typeConfig(type);
          const Icon = config.icon;
          const blocked =
            disabled ||
            (typeLocked && type !== value) ||
            (attendanceTypesOnly && type !== "visit" && type !== "meeting");
          return (
            <Chip
              key={type}
              on={value === type}
              disabled={blocked && value !== type}
              onClick={() => {
                if (!blocked) onChange(type);
              }}
            >
              <Icon size={14} strokeWidth={1.7} aria-hidden="true" />
              {config.label}
            </Chip>
          );
        })}
      </div>
      {attendanceTypesOnly && !disabled && (
        <p className={SS}>
          {typeLocked
            ? "O tipo é preservado na cadeia de remarcações."
            : "Visitas e reuniões preservam o histórico do compromisso."}
        </p>
      )}
    </div>
  );
}

export function EventTitleField({
  value,
  placeholder,
  disabled,
  onChange,
}: {
  value: string;
  placeholder: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className={SECT}>
      <span className={LBL}>Título</span>
      <input
        data-tour="agenda-event-title"
        aria-label="Título da atividade"
        type="text"
        className={FIELD}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/* -------------------------------------------------------------------- lead */

function LeadSearchPopover({
  open,
  onOpenChange,
  search,
  onSearchChange,
  leads,
  loading,
  error,
  onRetry,
  onSelect,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  search: string;
  onSearchChange: (value: string) => void;
  leads: readonly Lead[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onSelect: (lead: Lead) => void;
  children: ReactNode;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        className={cn("w-[min(360px,calc(100vw-32px))] p-0", agendaPopoverClass)}
        align="start"
      >
        <Command shouldFilter={false} className="bg-transparent [&_[cmdk-input-wrapper]]:border-b-0">
          <CommandInput
            placeholder="Buscar por nome, telefone ou e-mail..."
            value={search}
            onValueChange={onSearchChange}
          />
          <CommandList>
            {loading ? (
              <div role="status" className="px-3 py-3 text-[12px] text-muted-foreground">
                Buscando leads...
              </div>
            ) : error ? (
              <div role="alert" className="px-3 py-3 text-[12px] text-muted-foreground">
                <p>Não foi possível buscar os leads.</p>
                <button type="button" className={cn(BTN, "mt-1 h-8 text-[12px]")} onClick={onRetry}>
                  Tentar novamente
                </button>
              </div>
            ) : (
              <>
                <CommandEmpty>Nenhum lead encontrado.</CommandEmpty>
                <CommandGroup>
                  {leads.map((lead) => (
                    <CommandItem key={lead.id} value={lead.id} onSelect={() => onSelect(lead)}>
                      <span className={cn(AVATAR, "mr-2 h-6 w-6")}>{initials(lead.name)}</span>
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-[12px] font-light">{lead.name}</span>
                        <span className="truncate text-[10px] text-muted-foreground">
                          {[lead.phone, lead.email].filter(Boolean).join(" · ") || "Sem contato"}
                        </span>
                      </div>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function EventLeadSection({
  locked,
  isMasked,
  isExisting,
  leadId,
  leadName,
  leadPhone,
  noLeadHelp,
  pickerOpen,
  search,
  leads,
  leadsLoading,
  leadsError,
  onRetry,
  onPickerOpenChange,
  onSearchChange,
  onSelect,
  onRemove,
}: {
  locked: boolean;
  isMasked: boolean;
  isExisting: boolean;
  leadId: string | null;
  leadName: string | null;
  leadPhone: string | null;
  noLeadHelp: string;
  pickerOpen: boolean;
  search: string;
  leads: readonly Lead[];
  leadsLoading: boolean;
  leadsError: boolean;
  onRetry: () => void;
  onPickerOpenChange: (open: boolean) => void;
  onSearchChange: (value: string) => void;
  onSelect: (lead: Lead) => void;
  onRemove: () => void;
}) {
  const picker = (trigger: ReactNode) => (
    <LeadSearchPopover
      open={pickerOpen}
      onOpenChange={onPickerOpenChange}
      search={search}
      onSearchChange={onSearchChange}
      leads={leads}
      loading={leadsLoading}
      error={leadsError}
      onRetry={onRetry}
      onSelect={onSelect}
    >
      {trigger}
    </LeadSearchPopover>
  );
  return (
    <div className={SECT}>
      <div className={LBL}>Lead</div>
      {isMasked ? (
        <p className={SS}>Informação privada</p>
      ) : leadId ? (
        <div className={CARD}>
          <span className={cn(AVATAR, "h-9 w-9 text-[12px]")}>{initials(leadName)}</span>
          <div className="min-w-0 flex-1">
            {isExisting ? (
              <Link href={`/crm/pipelines?lead=${leadId}`} className="block truncate font-normal hover:text-[#ff4529]">
                {leadName || "Lead vinculado"}
              </Link>
            ) : (
              <div className="truncate font-normal">{leadName || "Lead vinculado"}</div>
            )}
            {leadPhone && <div className={cn(SS, "mt-0.5 truncate")}>{leadPhone}</div>}
          </div>
          {!locked && (
            <button
              type="button"
              className={cn(BTN, BTN_ON_CARD)}
              aria-label="Trocar lead vinculado"
              onClick={onRemove}
            >
              Trocar
            </button>
          )}
        </div>
      ) : locked ? (
        <p className={SS}>Sem lead</p>
      ) : (
        <>
          {picker(
            <button
              type="button"
              className={cn(BTN, "h-11 justify-start bg-[rgba(15,23,42,.055)] text-[#5f5f5f] dark:text-[var(--app-text-secondary)]")}
            >
              <Search size={14} strokeWidth={1.7} />
              <span className="flex-1 text-left">Buscar lead por nome, telefone ou e-mail</span>
            </button>,
          )}
          <p className={SS}>{noLeadHelp}</p>
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- property */

export function EventPropertySection({
  locked,
  isMasked,
  optional,
  visitWithoutProperty,
  propertyId,
  propertyTitle,
  propertyDetail,
  propertyImage,
  properties,
  propertiesLoading,
  onPreview,
  onRemove,
  onPickerOpenChange,
  onSearchChange,
  onSelect,
}: {
  locked: boolean;
  isMasked: boolean;
  optional: boolean;
  visitWithoutProperty: boolean;
  propertyId: string | null;
  propertyTitle: string | null;
  propertyDetail: string | null;
  propertyImage: string | null;
  properties: PropertyPickerProperty[];
  propertiesLoading: boolean;
  onPreview: () => void;
  onRemove: () => void;
  onPickerOpenChange: (open: boolean) => void;
  onSearchChange: (value: string) => void;
  onSelect: (property: PropertyPickerProperty) => void;
}) {
  const picker = (trigger: ReactNode) => (
    <PropertyPickerDialog
      properties={properties}
      selectedPropertyId={propertyId}
      isLoading={propertiesLoading}
      onOpenChange={onPickerOpenChange}
      onSearchChange={onSearchChange}
      onSelect={onSelect}
      trigger={trigger}
    />
  );
  return (
    <div className={SECT} data-tour="agenda-event-property">
      <SectionLabel aside={optional ? <span className={SS}>opcional</span> : undefined}>
        Imóvel
      </SectionLabel>
      {isMasked ? (
        <p className={SS}>Informação privada</p>
      ) : propertyId ? (
        <div className={CARD}>
          <button
            type="button"
            onClick={onPreview}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left"
            aria-label={`Ver imóvel ${propertyTitle || ""}`.trim()}
          >
            {propertyImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={propertyImage} alt="" className="h-11 w-14 shrink-0 rounded-[6px] object-cover" />
            ) : (
              <span className="h-11 w-14 shrink-0 rounded-[6px] bg-[linear-gradient(135deg,#d8cfbf,#b3a993)]" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-normal">{propertyTitle || "Imóvel selecionado"}</span>
              {propertyDetail && <span className={cn(SS, "mt-0.5 block truncate")}>{propertyDetail}</span>}
            </span>
          </button>
          {!locked && (
            <button
              type="button"
              className={cn(BTN, BTN_ON_CARD)}
              aria-label="Trocar imóvel vinculado"
              onClick={onRemove}
            >
              Trocar
            </button>
          )}
        </div>
      ) : locked ? (
        <p className={SS}>Sem imóvel</p>
      ) : (
        <>
          {picker(
            <button
              type="button"
              className={cn(BTN, "h-11 justify-start bg-[rgba(15,23,42,.055)] text-[#5f5f5f] dark:text-[var(--app-text-secondary)]")}
            >
              <Search size={14} strokeWidth={1.7} />
              <span className="flex-1 text-left">Buscar imóvel por código, bairro ou endereço</span>
            </button>,
          )}
          {visitWithoutProperty && (
            <Warn title="Visita sem imóvel">
              Dá para agendar assim mesmo, mas fica sem endereço.
            </Warn>
          )}
        </>
      )}
    </div>
  );
}

/* --------------------------------------------------------------------- day */

export function EventDaySection({
  locked,
  timingLocked,
  timingSummary,
  date,
  dateKey,
  quickDays,
  isAllDay,
  allDayLabel,
  customDateLabel,
  onDateChange,
  onAllDayChange,
}: {
  locked: boolean;
  timingLocked: boolean;
  timingSummary: string;
  date: Date | undefined;
  dateKey: string | null;
  quickDays: readonly QuickDayOption[];
  isAllDay: boolean;
  allDayLabel: string;
  customDateLabel: string | null;
  onDateChange: (date: Date | undefined) => void;
  onAllDayChange: (value: boolean) => void;
}) {
  if (locked || timingLocked) {
    return (
      <div className={SECT} data-tour="agenda-event-date">
        <div className={LBL}>Quando</div>
        <div className="rounded-[8px] bg-[#f4f5f6] px-3 py-2.5 dark:bg-white/[.04]">
          <div className="first-letter:uppercase">{timingSummary}</div>
          {timingLocked && !locked && (
            <p className={cn(SS, "mt-1")}>
              Para mudar o dia ou o horário, use “Remarcar” em “Como foi?”. O horário anterior fica no histórico.
            </p>
          )}
        </div>
      </div>
    );
  }
  const quickSelected = quickDays.some((option) => option.key === dateKey);
  return (
    <div className={SECT} data-tour="agenda-event-date">
      <SectionLabel
        aside={
          <span className={cn(SS, "flex items-center gap-2")} data-tour="agenda-event-all-day">
            {allDayLabel}
            <Toggle checked={isAllDay} onChange={onAllDayChange} label="Dia inteiro" />
          </span>
        }
      >
        Dia
      </SectionLabel>
      <div className="flex flex-nowrap gap-1.5">
        {quickDays.map((option) => (
          <Chip
            key={option.key}
            on={option.key === dateKey}
            className="flex-none"
            onClick={() => onDateChange(option.date)}
            aria-label={option.label}
          >
            <span className="sm:hidden">{option.shortLabel}</span>
            <span className="hidden sm:inline">{option.label}</span>
          </Chip>
        ))}
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={!quickSelected && customDateLabel ? `Outra data: ${customDateLabel}` : "Escolher outra data"}
              className={cn(CHIP, "min-w-0 flex-1 justify-start", !quickSelected && date && CHIP_ON)}
            >
              <CalendarDays size={14} strokeWidth={1.7} className="shrink-0" aria-hidden="true" />
              <span className="truncate">
                {!quickSelected && customDateLabel ? (
                  customDateLabel
                ) : (
                  <>
                    <span className="sm:hidden">Outra data</span>
                    <span className="hidden sm:inline">Escolher outra data</span>
                  </>
                )}
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent className={cn("w-auto p-0", agendaPopoverClass)} align="end">
            <Calendar mode="single" selected={date} onSelect={onDateChange} locale={ptBR} />
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------- time */

export function EventTimeSection({
  time,
  duration,
  busyTimes,
  conflict,
  onTimeChange,
  onDurationChange,
}: {
  time: string;
  duration: number;
  busyTimes: ReadonlySet<string>;
  conflict: string | null;
  onTimeChange: (value: string) => void;
  onDurationChange: (minutes: number) => void;
}) {
  const durations = (scheduleDurationOptions as readonly number[]).includes(duration)
    ? scheduleDurationOptions
    : [...scheduleDurationOptions, duration].sort((a, b) => a - b);
  return (
    <div className={SECT}>
      <SectionLabel
        aside={
          <select
            aria-label="Duração"
            className={cn(FIELD, SELECT, "h-7 w-auto pl-2.5 text-[12px]")}
            value={duration}
            onChange={(event) => onDurationChange(Number(event.target.value))}
          >
            {durations.map((minutes) => (
              <option key={minutes} value={minutes}>
                Duração {formatDurationLabel(minutes)}
              </option>
            ))}
          </select>
        }
      >
        Horário
      </SectionLabel>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-1.5">
        {scheduleTimeChips.map((chip) => {
          const busy = busyTimes.has(chip);
          return (
            <Chip
              key={chip}
              on={time === chip}
              title={busy ? "Já tem compromisso neste horário" : undefined}
              onClick={() => onTimeChange(chip)}
            >
              {chip}
              {busy && (
                <i className="absolute right-[5px] top-[5px] h-[5px] w-[5px] rounded-full bg-[#9aa0a6]" aria-label="ocupado" />
              )}
            </Chip>
          );
        })}
      </div>
      <div className="flex items-center gap-2.5 rounded-[8px] bg-[#f4f5f6] px-2.5 py-2 dark:bg-white/[.04]">
        <span className="flex-1">
          Outro horário
          <span className={cn(SS, "block")}>De 15 em 15 minutos</span>
        </span>
        <input
          type="time"
          step={900}
          aria-label="Outro horário"
          data-field-on-card=""
          className={cn(FIELD, FIELD_ON_CARD, "w-[120px]")}
          value={time}
          onChange={(event) => onTimeChange(event.target.value)}
        />
      </div>
      {conflict && (
        <Warn title="Horário ocupado">
          {conflict} Os horários com ponto cinza já têm compromisso.
        </Warn>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------- place */

export function EventPlaceSection({
  locked,
  isMasked,
  location,
  placeKind,
  hasPropertyAddress,
  onPlaceKindChange,
  onLocationChange,
}: {
  locked: boolean;
  isMasked: boolean;
  location: string;
  placeKind: SchedulePlaceKind;
  hasPropertyAddress: boolean;
  onPlaceKindChange: (kind: SchedulePlaceKind) => void;
  onLocationChange: (value: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const kinds: Array<[SchedulePlaceKind, string]> = [
    ...(hasPropertyAddress ? [["property", "Endereço do imóvel"] as [SchedulePlaceKind, string]] : []),
    ["office", "Escritório"],
    ["online", "Online"],
    ["other", "Outro lugar"],
  ];
  return (
    <div className={SECT}>
      <div className={LBL}>Onde</div>
      {locked ? (
        <p className="m-0 break-words">
          {isMasked ? "Informação privada" : location || "Local não informado"}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {kinds.map(([kind, label]) => (
              <Chip
                key={kind}
                on={placeKind === kind}
                onClick={() => {
                  onPlaceKindChange(kind);
                  if (kind === "other") queueMicrotask(() => inputRef.current?.focus());
                }}
              >
                {label}
              </Chip>
            ))}
          </div>
          <input
            ref={inputRef}
            type="text"
            aria-label="Local da atividade"
            className={FIELD}
            value={location}
            placeholder="Endereço, sala ou link da reunião"
            onChange={(event) => onLocationChange(event.target.value)}
          />
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ people */

export function EventPeopleSection({
  isMasked,
  locked,
  assigneeDraftReady,
  assigneesError,
  assigneesFetching,
  people,
  availableUsers,
  users,
  teams,
  selectedTeamId,
  primaryUserId,
  pickerOpen,
  onRetry,
  onRemove,
  onPickerOpenChange,
  onAdd,
  onTeamSelect,
  onPrimaryUserChange,
}: {
  isMasked: boolean;
  locked: boolean;
  assigneeDraftReady: boolean;
  assigneesError: boolean;
  assigneesFetching: boolean;
  people: readonly DisplayAssignee[];
  availableUsers: readonly AssigneeCandidate[];
  users: readonly AssigneeCandidate[];
  teams: readonly Team[];
  selectedTeamId: string;
  primaryUserId: string;
  pickerOpen: boolean;
  onRetry: () => void;
  onRemove: (userId: string) => void;
  onPickerOpenChange: (open: boolean) => void;
  onAdd: (userId: string) => void;
  onTeamSelect: (teamId: string) => void;
  onPrimaryUserChange: (userId: string) => void;
}) {
  return (
    <div className={SECT} data-tour="agenda-event-assignees">
      <div className={LBL}>Quem vai</div>
      {isMasked ? (
        <p className={SS}>Informação privada</p>
      ) : !assigneeDraftReady ? (
        <div className={cn(SS, "flex items-center gap-2")}>
          <span>
            {assigneesError ? "Não foi possível carregar os responsáveis." : "Carregando responsáveis..."}
          </span>
          {assigneesError && (
            <button type="button" className={cn(BTN, "h-7 text-[12px]")} onClick={onRetry} disabled={assigneesFetching}>
              Tentar novamente
            </button>
          )}
        </div>
      ) : (
        <>
          {people.map((person) => (
            <div key={person.id} className={cn(CARD, "px-2.5 py-2")}>
              <span className={AVATAR}>
                {person.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={person.avatar_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  initials(person.name)
                )}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {person.name}{" "}
                <span className={cn(SS, "inline")}>· {person.primary ? "responsável" : "acompanhante"}</span>
              </span>
              {!locked && !person.primary && (
                <button
                  type="button"
                  className={cn(BTN, "h-[26px] w-[26px] bg-white p-0 dark:bg-white/[.08]")}
                  aria-label={`Remover ${person.name}`}
                  onClick={() => onRemove(person.id)}
                >
                  <X size={13} strokeWidth={1.7} />
                </button>
              )}
            </div>
          ))}
          {!locked && !primaryUserId && (
            <select
              aria-label="Responsável principal"
              className={cn(FIELD, SELECT)}
              value=""
              onChange={(event) => onPrimaryUserChange(event.target.value)}
            >
              <option value="" disabled>
                Escolha quem vai...
              </option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                </option>
              ))}
            </select>
          )}
          {people.length === 0 && locked && <p className={SS}>Sem responsável</p>}
          {!locked && (availableUsers.length > 0 || teams.length > 0) && primaryUserId && (
            <div className="flex flex-wrap gap-1.5">
              {availableUsers.length > 0 && (
                <Popover open={pickerOpen} onOpenChange={onPickerOpenChange}>
                  <PopoverTrigger asChild>
                    <button type="button" className={cn(BTN, "h-[30px] text-[12px]")} aria-label="Adicionar acompanhante">
                      + Acompanhante
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className={cn("w-[260px] p-0", agendaPopoverClass)} align="start">
                    <Command filter={commandSearchFilter} className="bg-transparent [&_[cmdk-input-wrapper]]:border-b-0">
                      <CommandInput placeholder="Buscar pessoa..." />
                      <CommandList>
                        <CommandEmpty>Sem usuários disponíveis.</CommandEmpty>
                        <CommandGroup>
                          {availableUsers.map((user) => (
                            <CommandItem key={user.id} onSelect={() => onAdd(user.id)}>
                              <span className={cn(AVATAR, "mr-2 h-5 w-5 text-[9px]")}>{initials(user.name)}</span>
                              <span className="text-[12px] font-light">{user.name}</span>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              )}
              {teams.length > 0 && (
                <select
                  aria-label="Equipe responsável"
                  className={cn(FIELD, SELECT, "h-[30px] w-auto pl-2.5 text-[12px]")}
                  value={selectedTeamId}
                  onChange={(event) => onTeamSelect(event.target.value)}
                >
                  <option value="">Sem equipe</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- notices */

export function EventNoticesSection({
  locked,
  reminderValue,
  reminderMinutes,
  hasLegacyReminder,
  responsibleFirstName,
  showWhatsApp,
  leadFirstName,
  confirmationPreview,
  googleConnected,
  googleChecking,
  onReminderChange,
}: {
  locked: boolean;
  reminderValue: string;
  reminderMinutes: number | null;
  hasLegacyReminder: boolean;
  responsibleFirstName: string;
  showWhatsApp: boolean;
  leadFirstName: string;
  confirmationPreview: ReactNode;
  googleConnected: boolean;
  googleChecking: boolean;
  onReminderChange: (value: string) => void;
}) {
  return (
    <div className={SECT}>
      <div className={LBL}>Avisos</div>
      <div className={OPTION_ROW}>
        <span className="min-w-0 flex-1">
          <b className="block text-[13px] font-normal">Lembrete para quem vai</b>
          <small className={cn(SS, "mt-px block")}>Notificação no app de {responsibleFirstName}</small>
        </span>
        {locked ? (
          <span className={SS}>{getReminderLabel(reminderMinutes)}</span>
        ) : (
          <select
            data-tour="agenda-event-reminder"
            aria-label="Lembrete"
            data-field-on-card=""
            className={cn(FIELD, SELECT, FIELD_ON_CARD, "h-[30px] w-[150px] text-[12px]")}
            value={reminderValue}
            onChange={(event) => onReminderChange(event.target.value)}
          >
            {hasLegacyReminder && (
              <option value={reminderValue}>{getReminderLabel(reminderMinutes)} (atual)</option>
            )}
            {reminderOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        )}
      </div>
      {showWhatsApp && (
        <>
          <label className={cn(OPTION_ROW, "cursor-not-allowed")}>
            <input type="checkbox" disabled checked={false} readOnly className="m-0 h-4 w-4 shrink-0 accent-[#ff4529]" />
            <span className="min-w-0 flex-1">
              <b className="block text-[13px] font-normal">Mandar a confirmação para {leadFirstName} agora</b>
              <small className={cn(SS, "mt-px block")}>Sai do seu WhatsApp, o de quem está agendando</small>
            </span>
            <ProposalBadge />
          </label>
          <label className={cn(OPTION_ROW, "cursor-not-allowed")}>
            <input type="checkbox" disabled checked={false} readOnly className="m-0 h-4 w-4 shrink-0 accent-[#ff4529]" />
            <span className="min-w-0 flex-1">
              <b className="block text-[13px] font-normal">Lembrar {leadFirstName} 1 dia antes e 2 horas antes</b>
              <small className={cn(SS, "mt-px block")}>Também sai do seu WhatsApp</small>
            </span>
            <ProposalBadge />
          </label>
        </>
      )}
      <div className={OPTION_ROW}>
        <input
          type="checkbox"
          disabled
          checked={googleConnected}
          readOnly
          aria-label="Colocar no Google Agenda"
          className="m-0 h-4 w-4 shrink-0 accent-[#ff4529]"
        />
        <span className="min-w-0 flex-1">
          <b className="block text-[13px] font-normal">Colocar no Google Agenda</b>
          <small className={cn(SS, "mt-px block")}>
            {googleChecking
              ? "Verificando a agenda do Google..."
              : googleConnected
                ? "Automático: sua agenda do Google está conectada"
                : (
                  <>
                    Sua agenda do Google não está conectada.{" "}
                    <Link className="underline" href="/settings?tab=integrations&integration=google-calendar">
                      Conectar
                    </Link>
                  </>
                )}
          </small>
        </span>
      </div>
      {showWhatsApp && (
        <div>
          <div className={cn(SS, "mb-1 flex items-center gap-2")}>
            Prévia da confirmação <ProposalBadge />
          </div>
          <div className="rounded-[8px_8px_8px_2px] bg-[#e9f7ef] px-3 py-2.5 text-[12px] leading-[1.5] text-[#1d3b2c] dark:bg-emerald-500/10 dark:text-emerald-100">
            {confirmationPreview}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------ repeat / visibility */

export function EventRepeatVisibilitySection({
  locked,
  isExisting,
  recurrenceRule,
  visibility,
  onRecurrenceChange,
  onVisibilityChange,
}: {
  locked: boolean;
  isExisting: boolean;
  recurrenceRule: RecurrenceRule;
  visibility: ScheduleEventVisibility;
  onRecurrenceChange: (value: string) => void;
  onVisibilityChange: (value: ScheduleEventVisibility) => void;
}) {
  const selected = visibilityOptions.find((option) => option.value === visibility) || visibilityOptions[0];
  const limit = recurrenceLimitLabels[recurrenceRule];
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <label className={SECT}>
          <span className={LBL}>Repetir</span>
          <select
            data-tour="agenda-event-recurrence"
            aria-label="Recorrência"
            className={cn(FIELD, SELECT)}
            value={recurrenceRule}
            disabled={locked || isExisting}
            onChange={(event) => onRecurrenceChange(event.target.value)}
          >
            {recurrenceOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <div className={SECT} data-tour="agenda-event-visibility">
          <span className={LBL}>Quem vê</span>
          <div className="flex gap-0.5 rounded-[8px] bg-[rgba(15,23,42,.06)] p-[3px] dark:bg-white/[.06]">
            {visibilityOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                disabled={locked}
                title={option.description}
                aria-label={`${option.label}: ${option.description}`}
                aria-pressed={visibility === option.value}
                onClick={() => onVisibilityChange(option.value)}
                className={cn(
                  "h-[30px] flex-1 cursor-pointer rounded-[6px] border-0 bg-transparent text-[12px] font-light text-[#5f5f5f] disabled:cursor-not-allowed dark:text-[var(--app-text-secondary)]",
                  visibility === option.value &&
                    "bg-white font-normal text-[#151515] dark:bg-white/[.12] dark:text-[var(--app-text-primary)]",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className={SS}>
        {selected.description}
        {limit ? ` Repetição: ${limit.toLowerCase()}.` : ""}
        {isExisting && !locked ? " A repetição é definida na criação." : ""}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------- notes */

export function EventNotesField({
  locked,
  isMasked,
  value,
  onChange,
}: {
  locked: boolean;
  isMasked: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className={SECT} data-tour="agenda-event-notes">
      <span className={LBL}>Observações</span>
      {locked ? (
        <p className="m-0 whitespace-pre-wrap">
          {value || (isMasked ? "Informação privada" : "Sem observações")}
        </p>
      ) : (
        <textarea
          aria-label="Observações"
          value={value}
          rows={3}
          placeholder="Portaria, chave, quem mais vai, o que o cliente quer ver…"
          onChange={(event) => onChange(event.target.value)}
          className={cn(FIELD, TEXTAREA, "h-[70px]")}
        />
      )}
    </label>
  );
}

/* ---------------------------------------------------------------- comments */

export function EventCommentsSection({
  comments,
  loading,
  error,
  onRetry,
  timeZone,
  text,
  canComment,
  isAdding,
  onTextChange,
  onSend,
}: {
  comments: readonly ScheduleComment[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  timeZone: string;
  text: string;
  canComment: boolean;
  isAdding: boolean;
  onTextChange: (value: string) => void;
  onSend: () => void;
}) {
  return (
    <div className={SECT}>
      <div className={LBL}>Comentários da equipe</div>
      {loading && <p role="status" className={SS}>Carregando comentários...</p>}
      {error && (
        <div role="status" className={cn(SS, "flex items-center gap-2")}>
          <span>Não foi possível atualizar os comentários.</span>
          <button type="button" className={cn(BTN, "h-7 text-[12px]")} onClick={onRetry}>
            Tentar novamente
          </button>
        </div>
      )}
      {!loading && !error && comments.length === 0 && <p className={SS}>Nenhum comentário</p>}
      {comments.map((comment) => (
        <div key={comment.id} className="flex gap-2.5">
          <span className={AVATAR}>{initials(comment.user?.name || "Usuário")}</span>
          <div className="min-w-0 flex-1">
            <div className={SS}>
              {comment.user?.name || "Usuário"} · {formatScheduleTimestamp(comment.created_at, timeZone)}
            </div>
            <div className="whitespace-pre-wrap">{comment.content}</div>
          </div>
        </div>
      ))}
      <div className="flex gap-1.5">
        <input
          type="text"
          aria-label="Comentário..."
          className={FIELD}
          value={text}
          placeholder="Comentário..."
          disabled={!canComment || isAdding}
          onChange={(event) => onTextChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") onSend();
          }}
        />
        <button
          type="button"
          className={BTN}
          onClick={onSend}
          disabled={!canComment || isAdding || !text.trim()}
        >
          Enviar
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ footer */

export function EventFormFooter({
  locked,
  isLoading,
  canSubmit,
  cta,
  onCancel,
  onSubmit,
}: {
  locked: boolean;
  isLoading: boolean;
  canSubmit: boolean;
  cta: string;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  return (
    <div className="flex shrink-0 flex-wrap gap-2 px-5 pb-[calc(16px+env(safe-area-inset-bottom))] pt-3 shadow-[0_-1px_0_rgba(15,23,42,.06)] dark:shadow-[0_-1px_0_rgba(255,255,255,.06)]">
      {locked ? (
        <button type="button" className={cn(BTN, "h-[42px] flex-1")} onClick={onCancel} disabled={isLoading}>
          Fechar
        </button>
      ) : (
        <>
          <button type="button" className={cn(BTN, "h-[42px]")} onClick={onCancel} disabled={isLoading}>
            Cancelar
          </button>
          <button
            type="button"
            className={cn(BTN, BTN_PRIMARY, "h-[42px] min-w-0 flex-1")}
            onClick={onSubmit}
            disabled={!canSubmit || isLoading}
          >
            <Check size={15} strokeWidth={1.8} aria-hidden="true" />
            <span className="truncate">{isLoading ? "Salvando..." : cta}</span>
          </button>
        </>
      )}
    </div>
  );
}
