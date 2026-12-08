import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Pieces of the agenda form (approved prototype "Vimob — Agenda: nova
 * atividade e editar"). Values mirror the prototype CSS; `dark:` maps them to
 * the CRM tokens.
 */

/** Section label: 11px caps. */
export const LBL =
  "m-0 text-[11px] font-normal uppercase tracking-[.06em] text-[#6f6f6f] dark:text-[var(--app-text-secondary)]";
/** Small secondary text. */
export const SS = "m-0 text-[12px] font-light text-[#6f6f6f] dark:text-[var(--app-text-secondary)]";
/** Section: label + content. */
export const SECT = "flex flex-col gap-2";

export const BTN =
  "inline-flex h-[34px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] border-0 bg-[rgba(15,23,42,.06)] px-3 text-[13px] font-light text-[#151515] outline-none transition-colors hover:bg-[rgba(15,23,42,.1)] focus-visible:shadow-[inset_0_0_0_1px_#ff4529] disabled:cursor-not-allowed dark:bg-white/[.06] dark:text-[var(--app-text-primary)] dark:hover:bg-white/[.1]";
export const BTN_PRIMARY =
  "bg-[#ff4529] font-normal text-white hover:bg-[#ef3a1f] dark:bg-[#ff4529] dark:text-white dark:hover:bg-[#ef3a1f]";
/**
 * Field placed on a grey card: white in light mode. Inside the agenda dialog
 * pair it with `data-field-on-card` (see `.agenda-event-form` in globals.css).
 */
export const FIELD_ON_CARD = "bg-white dark:bg-white/[.06]";
/** White button used inside grey cards ("Trocar"). */
export const BTN_ON_CARD = "h-7 bg-white dark:bg-white/[.08]";

export const CHIP =
  "relative inline-flex h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border-0 bg-[rgba(15,23,42,.06)] px-3 text-[12px] font-light text-[#454545] outline-none transition-colors hover:bg-[rgba(15,23,42,.1)] focus-visible:shadow-[inset_0_0_0_1px_#ff4529] disabled:cursor-not-allowed dark:bg-white/[.06] dark:text-[var(--app-text-secondary)] dark:hover:bg-white/[.1]";
export const CHIP_ON =
  "bg-[#ff4529] font-normal text-white hover:bg-[#ff4529] dark:bg-[#ff4529] dark:text-white dark:hover:bg-[#ff4529]";

export const FIELD =
  "block h-9 w-full rounded-[6px] border-0 bg-[rgba(15,23,42,.055)] px-3 text-[13px] font-light text-[#151515] outline-none placeholder:text-[#8a8a8a] focus:shadow-[inset_0_0_0_1px_#ff4529] disabled:cursor-not-allowed dark:bg-white/[.06] dark:text-[var(--app-text-primary)] dark:placeholder:text-[var(--app-text-tertiary)]";
/** Native select with the prototype's chevron. */
export const SELECT =
  "cursor-pointer appearance-none bg-[length:4px_4px,4px_4px] bg-[position:calc(100%-16px)_52%,calc(100%-12px)_52%] bg-no-repeat pr-[30px] [background-image:linear-gradient(45deg,transparent_50%,#666_50%),linear-gradient(135deg,#666_50%,transparent_50%)]";
export const TEXTAREA = "h-auto resize-none py-2.5";

export const CARD =
  "flex items-center gap-3 rounded-[8px] bg-[#f4f5f6] p-[10px] dark:bg-white/[.04]";
/** Checkbox / option row (`.av2`). */
export const OPTION_ROW =
  "flex items-center gap-2.5 rounded-[8px] bg-[#f4f5f6] px-3 py-2.5 dark:bg-white/[.04]";

export const AVATAR =
  "inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-[rgba(255,69,41,.5)] text-[10px] font-normal text-white";

export function initials(name: string | null | undefined) {
  return (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export function Chip({
  on,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cn(CHIP, on && CHIP_ON, className)}
      {...props}
    >
      {children}
    </button>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "block h-5 w-[34px] shrink-0 cursor-pointer rounded-full border-0 p-0.5 outline-none focus-visible:shadow-[0_0_0_2px_rgba(255,69,41,.35)] disabled:cursor-not-allowed",
        checked ? "bg-[#ff4529]" : "bg-[rgba(15,23,42,.18)] dark:bg-white/[.18]",
      )}
    >
      <i
        className={cn(
          "block h-4 w-4 rounded-full bg-white transition-[margin] duration-150",
          checked && "ml-[14px]",
        )}
      />
    </button>
  );
}

export function Warn({
  title,
  children,
  role = "status",
}: {
  title: ReactNode;
  children?: ReactNode;
  role?: "status" | "alert";
}) {
  return (
    <div
      role={role}
      className="flex items-center gap-2.5 rounded-[8px] bg-[#fff4e0] px-3 py-2.5 dark:bg-amber-500/10"
    >
      <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[6px] bg-[#f5a524] font-normal text-white">
        !
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-light text-[#5c3800] dark:text-amber-200">
          {title}
        </div>
        {children && (
          <div className="text-[12px] font-light text-[#7a4a00] dark:text-amber-200/80">
            {children}
          </div>
        )}
      </div>
    </div>
  );
}

export function ProposalBadge() {
  return (
    <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-[rgba(15,23,42,.06)] px-2 text-[10px] font-normal text-[#5f5f5f] dark:bg-white/[.08] dark:text-[var(--app-text-secondary)]">
      Proposta
    </span>
  );
}

export function SectionLabel({
  children,
  aside,
}: {
  children: ReactNode;
  aside?: ReactNode;
}) {
  if (!aside) return <div className={LBL}>{children}</div>;
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={LBL}>{children}</span>
      {aside}
    </div>
  );
}
