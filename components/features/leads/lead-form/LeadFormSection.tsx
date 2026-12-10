import type { ReactNode } from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type LeadFormSectionId = 'basic' | 'profile' | 'qualification' | 'interest' | 'management' | 'notes';

export const LEAD_FORM_SECTIONS: Array<{ id: LeadFormSectionId; label: string; tourId?: string }> = [
  { id: 'basic', label: 'Contato', tourId: 'lead-form-tab-basic' },
  { id: 'profile', label: 'Perfil', tourId: 'lead-form-tab-profile' },
  { id: 'qualification', label: 'Qualificação' },
  { id: 'interest', label: 'O que procura', tourId: 'lead-form-tab-interest' },
  { id: 'management', label: 'Atendimento', tourId: 'lead-form-tab-management' },
  { id: 'notes', label: 'Observação' },
];

/**
 * One measure for everything typed or picked inside a section, as in Configurações › Site:
 * fields and selects 34px tall with 12px text. The UI primitives come in at 40px/36px and 14px/16px,
 * and the dialog gives inputs a vertical padding that alone adds up to 40px, hence the `py-0`.
 */
const LEAD_FORM_CONTROLS = [
  // Computer: 34px tall, 12px text.
  'md:[&_input:not(.sr-only,[type=checkbox],[type=radio])]:!h-[34px] md:[&_input:not(.sr-only,[type=checkbox],[type=radio])]:!py-0 md:[&_input:not(.sr-only,[type=checkbox],[type=radio])]:!text-[12px]',
  'md:[&_button[role=combobox]]:!h-[34px] md:[&_button[role=combobox]]:!text-[12px] md:[&_textarea]:!text-[12px]',
  // Phone: 44px touch targets; typed text stays at 16px, because iOS zooms the page on focus below that.
  'max-md:[&_input:not(.sr-only,[type=checkbox],[type=radio])]:!h-11 max-md:[&_input:not(.sr-only,[type=checkbox],[type=radio])]:!py-0 max-md:[&_input:not(.sr-only,[type=checkbox],[type=radio])]:!text-[16px]',
  'max-md:[&_button[role=combobox]]:!h-11 max-md:[&_button[role=combobox]]:!text-[14px] max-md:[&_textarea]:!text-[16px]',
].join(' ');
/** Option lists open outside the section, so each one carries the same 12px text. */
export const LEAD_FORM_OPTIONS = '[&_[role=option]]:!text-[12px]';

export const leadFormSectionDomId = (prefix: string, id: LeadFormSectionId) => `${prefix}-section-${id}`;

/** Keep the header mounted so opening a block preserves focus and scroll position. */
export function LeadFormSection({
  id, domId, icon: Icon, title, subtitle, collapsed = false, onToggle, disabled, summary, tourId, children,
}: {
  id: LeadFormSectionId;
  domId: string;
  icon: LucideIcon;
  title: string;
  subtitle: string;
  collapsed?: boolean;
  onToggle?: () => void;
  disabled?: boolean;
  summary?: string;
  tourId?: string;
  children: ReactNode;
}) {
  const description = (collapsed ? summary : undefined) || subtitle;
  const heading = (
    <>
      <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-primary/50 text-white">
        <Icon aria-hidden="true" strokeWidth={1.5} className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-normal text-[var(--app-text-primary)]">{title}</span>
        {description && (
          <span id={`${domId}-description`} className="block truncate text-[10px] font-light text-[var(--app-text-tertiary)]">{description}</span>
        )}
      </span>
    </>
  );
  return (
    <section id={domId} data-lead-form-section={id} data-tour={collapsed ? undefined : tourId} aria-label={title}
      className="rounded-[8px] bg-[var(--app-surface-soft)]">
      {onToggle ? (
        <h3>
          <button type="button" aria-label={title} aria-expanded={!collapsed} aria-controls={`${domId}-fields`}
            aria-describedby={description ? `${domId}-description` : undefined}
            onClick={onToggle} disabled={disabled}
            className="flex min-h-12 w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left hover:bg-[var(--app-surface-hover)]">
            {heading}
            <ChevronRight aria-hidden="true" strokeWidth={1.5} className={cn('size-4 shrink-0 text-[var(--app-text-tertiary)]', !collapsed && 'rotate-90')} />
          </button>
        </h3>
      ) : (
        <h3 className="flex min-h-12 items-center gap-2.5 px-3 py-2">{heading}</h3>
      )}
      {/* Field labels at 11px, as in Configurações › Site (`!` because the shell sets a size on every label), and as blocks: inline, each one reserved a full text line and pushed the fields apart. */}
      <div id={`${domId}-fields`} hidden={collapsed} className={cn('px-3 pb-3 pt-1.5 [&_label.leading-none]:block [&_label.leading-none]:!text-[11px]', LEAD_FORM_CONTROLS)}>
        {!collapsed && children}
      </div>
    </section>
  );
}

/** Two to four mutually exclusive options shown side by side. */
export function LeadFormSegmented<T extends string>({ label, value, options, onChange, disabled }: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; disabled?: boolean }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-0.5 rounded-[8px] bg-[var(--app-border)]/60 p-[3px]">
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value} disabled={disabled || option.disabled}
          onClick={() => onChange(option.value)}
          className={cn('h-7 min-w-0 flex-1 truncate rounded-[6px] px-2 text-[11px] transition-colors disabled:opacity-40',
            value === option.value
              ? 'bg-[var(--app-surface-solid)] font-normal text-[var(--app-text-primary)] dark:bg-[var(--app-surface-hover)]'
              : 'font-light text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]')}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** A yes / no question that can also stay unanswered (null). */
export function LeadFormYesNo({ label, hint, value, onChange, disabled }: {
  label: string;
  hint: string;
  value: boolean | null | undefined;
  onChange: (value: boolean | null) => void;
  disabled?: boolean;
}) {
  const options: Array<{ value: boolean; label: string }> = [{ value: true, label: 'Sim' }, { value: false, label: 'Não' }];
  return (
    <div className="flex items-center gap-3 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-light text-[var(--app-text-primary)]">{label}</p>
        <p className="text-[10px] font-light text-[var(--app-text-tertiary)]">{hint}</p>
      </div>
      <div role="radiogroup" aria-label={label} className="flex shrink-0 gap-1">
        {options.map((option) => (
          <button key={String(option.value)} type="button" role="radio" aria-checked={value === option.value} disabled={disabled}
            onClick={() => onChange(value === option.value ? null : option.value)}
            className={cn('h-7 min-w-10 rounded-[6px] px-2 text-[11px] transition-colors',
              value === option.value ? 'bg-primary font-normal text-primary-foreground' : 'bg-[var(--app-surface-soft)] font-light text-[var(--app-text-secondary)]')}>
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Choice chips that keep an unknown stored value visible instead of dropping it. */
export function LeadFormChips({ label, value, options, onChange, disabled }: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const all = value && !options.includes(value) ? [...options, value] : options;
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {all.map((option) => (
        <button key={option} type="button" role="radio" aria-checked={value === option} disabled={disabled}
          onClick={() => onChange(value === option ? '' : option)}
          className={cn('h-7 flex-1 whitespace-nowrap rounded-[6px] px-2.5 text-[11px] transition-colors',
            value === option ? 'bg-primary font-normal text-primary-foreground' : 'bg-[var(--app-surface-solid)] font-light text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]')}>
          {option}
        </button>
      ))}
    </div>
  );
}
