"use client";

/**
 * The pieces of the column movement tab. Classes and measures are the ones of
 * the model screen Configurações › Site (`site-editor-ui.tsx`), copied here
 * because a feature module does not import the inside of another one.
 */

import { useId, type CSSProperties, type ReactNode } from "react";

import { cn } from "@/lib/utils";

export const TEXT = "text-[#151515] dark:text-[var(--app-text-primary)]";
export const SS = "m-0 text-[10px] text-[#666] dark:text-[var(--app-text-secondary)]";
export const ST = "m-0 text-[13px] font-normal";
const SEC = "flex flex-col gap-3 rounded-[8px] bg-[#f4f5f6] p-4 dark:bg-white/[.04]";
const SI = "flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[rgba(255,69,41,.5)] font-normal text-white";
/** `!` because the CRM shell sets a global size on every `label`. */
const FL = "!text-[11px] text-[#5c5c5c] dark:text-[var(--app-text-secondary)]";
/**
 * 34px and 12px on a computer; 44px and 16px on a phone, where iOS zooms into smaller text on focus.
 * `!` on background and focus ring: the sheet is a dialog, and the dialog styles repaint every input
 * (not selects), which would leave the number field and the unit select of one block looking different.
 */
export const IN =
  "block !h-[34px] w-full min-w-0 rounded-[6px] border-0 !bg-white px-[11px] !py-0 !text-[12px] font-light text-[#151515] outline-none placeholder:text-[#8f959b] focus:!shadow-[inset_0_0_0_1px_#ff4529] disabled:cursor-not-allowed max-md:!h-11 max-md:!text-[16px] dark:!bg-white/[.06] dark:text-[var(--app-text-primary)]";
export const SELECT = cn(
  IN,
  "cursor-pointer appearance-none bg-no-repeat pr-[34px] max-md:!text-[14px] [background-image:linear-gradient(45deg,transparent_50%,#666_50%),linear-gradient(135deg,#666_50%,transparent_50%)] [background-position:calc(100%-17px)_52%,calc(100%-13px)_52%] [background-size:4px_4px]",
);
export const ROW = "flex min-h-[42px] items-center gap-[10px] rounded-[6px] bg-white px-[11px] py-2 dark:bg-white/[.06]";
export const B_SM =
  "inline-flex h-7 cursor-pointer items-center justify-center gap-[6px] whitespace-nowrap rounded-[6px] border-0 bg-white px-[13px] text-[11px] font-light text-[#151515] disabled:cursor-not-allowed dark:bg-white/[.08] dark:text-[var(--app-text-primary)]";

export function grid(min: number, gap = 10): CSSProperties {
  return { display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}px, 100%), 1fr))`, gap };
}

/** Icons are inline strokes at 1.6, as in the model screen. */
export function Svg({ size = 15, children }: Readonly<{ size?: number; children: ReactNode }>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export function Section({ icon, title, sub, actions, children }: Readonly<{ icon: ReactNode; title: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode }>) {
  return (
    <section className={SEC}>
      <div className="flex items-center gap-[10px]">
        <span className={SI}>{icon}</span>
        <div className="min-w-0 flex-1">
          <p className={ST}>{title}</p>
          {sub ? <p className={SS}>{sub}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Badge({ tone = "ok", children }: Readonly<{ tone?: "ok" | "o" | "g"; children: ReactNode }>) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-[5px] whitespace-nowrap rounded-[6px] px-2 text-[10px] font-normal",
        tone === "ok" && "bg-[#e8f6ee] text-[#166c3b] dark:bg-emerald-500/15 dark:text-emerald-300",
        tone === "o" && "bg-[#fff1ec] text-[#b3330f] dark:bg-[#ff4529]/15 dark:text-[#ff8a73]",
        tone === "g" && "bg-[rgba(15,23,42,.06)] text-[#5c5c5c] dark:bg-white/[.08] dark:text-[var(--app-text-secondary)]",
      )}
    >
      <i className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function Toggle({ on, label, onClick, disabled }: Readonly<{ on: boolean; label: string; onClick?: () => void; disabled?: boolean }>) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "block h-5 w-[34px] shrink-0 cursor-pointer rounded-full border-0 p-[2px] disabled:cursor-not-allowed",
        on ? "bg-[#ff4529]" : "bg-[rgba(15,23,42,.18)] dark:bg-white/20",
      )}
    >
      <i className={cn("block h-4 w-4 rounded-full bg-white transition-[margin] duration-150", on && "ml-[14px]")} />
    </button>
  );
}

/** Title, helper and switch on one white row. */
export function ToggleRow({ title, sub, on, onToggle, disabled, trailing }: Readonly<{ title: string; sub?: ReactNode; on: boolean; onToggle?: () => void; disabled?: boolean; trailing?: ReactNode }>) {
  return (
    <div className={ROW}>
      <div className="min-w-0 flex-1">
        <div>{title}</div>
        {sub ? <div className={SS}>{sub}</div> : null}
      </div>
      {trailing}
      <Toggle on={on} label={title} onClick={onToggle} disabled={disabled} />
    </div>
  );
}

export function Field({ label, required, help, error, children }: Readonly<{ label: ReactNode; required?: boolean; help?: ReactNode; error?: string | null; children: (id: string, errorId: string | undefined) => ReactNode }>) {
  const id = useId();
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-[5px]">
      <label htmlFor={id} className={FL}>
        {label}
        {required ? <span className="text-[#d6331a]"> *</span> : null}
      </label>
      {children(id, errorId)}
      {error ? <span id={errorId} className="text-[11px] text-destructive" role="alert">{error}</span> : help ? <span className={SS}>{help}</span> : null}
    </div>
  );
}
