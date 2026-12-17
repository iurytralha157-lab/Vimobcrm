"use client";

/**
 * Building blocks of the settings pages and pop-ups (model: Configurações › Site). Every class mirrors the approved
 * prototype ("Vimob — Configurações do site", Main.dc.html) one to one, in Tailwind:
 * .sec, .sh, .si, .f, .fl, .in, .seg, .b, .badge, .tog, .row, .tile, .sw, .drop.
 * Light mode uses the prototype's exact values; dark mode maps them to the CRM tokens.
 */

import { useId, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

/* ---------------------------------------------------------------- class names */

export const TEXT = "text-[#151515] dark:text-[var(--app-text-primary)]";
export const LBL = "m-0 text-[10px] font-normal uppercase tracking-[.06em] text-[#666] dark:text-[var(--app-text-secondary)]";
export const SS = "m-0 text-[10px] text-[#666] dark:text-[var(--app-text-secondary)]";
export const ST = "m-0 text-[13px] font-normal";
export const SEC = "flex flex-col gap-3 rounded-[8px] bg-[#f4f5f6] p-4 dark:bg-white/[.04]";
export const SI = "flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[rgba(255,69,41,.5)] font-normal text-white";
/** `!` because the CRM shell sets a global size on every `label` (`.app-shell label`), which would win over the utility. */
export const FL = "!text-[11px] text-[#5c5c5c] dark:text-[var(--app-text-secondary)]";
export const IN =
  "block h-[34px] w-full rounded-[6px] border-0 bg-white px-[11px] text-[12px] font-light text-[#151515] outline-none placeholder:text-[#8f959b] focus:shadow-[inset_0_0_0_1px_#ff4529] disabled:cursor-not-allowed dark:bg-white/[.06] dark:text-[var(--app-text-primary)]";
export const TEXTAREA = cn(IN, "h-[76px] resize-none py-[10px] leading-[1.45]");
export const SELECT = cn(
  IN,
  "cursor-pointer appearance-none bg-no-repeat pr-[34px] [background-image:linear-gradient(45deg,transparent_50%,#666_50%),linear-gradient(135deg,#666_50%,transparent_50%)] [background-position:calc(100%-17px)_52%,calc(100%-13px)_52%] [background-size:4px_4px]",
);
export const ROW = "flex min-h-[42px] items-center gap-[10px] rounded-[6px] bg-white px-[11px] py-2 dark:bg-white/[.06]";
export const B =
  "inline-flex h-[34px] cursor-pointer items-center justify-center gap-[6px] whitespace-nowrap rounded-[6px] border-0 bg-[rgba(15,23,42,.06)] px-[13px] text-[12px] font-light text-[#151515] no-underline disabled:cursor-not-allowed dark:bg-white/[.08] dark:text-[var(--app-text-primary)]";
export const B_P = cn(B, "bg-[#ff4529] font-normal text-white dark:bg-[#ff4529] dark:text-white");
export const B_W = cn(B, "bg-white dark:bg-white/[.08]");
export const B_SM = cn(B_W, "h-7 text-[11px]");
export const B_I = cn(B, "w-[30px] bg-transparent px-0 text-[#666] dark:bg-transparent dark:text-[var(--app-text-secondary)]");

export function grid(min: number, gap = 10): CSSProperties {
  return { display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}px, 100%), 1fr))`, gap };
}

/* ---------------------------------------------------------------- icons */

/** The prototype draws its icons as inline strokes at 1.6. */
export function Svg({ size = 15, children, fill }: Readonly<{ size?: number; children: ReactNode; fill?: boolean }>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? "currentColor" : "none"}
      stroke={fill ? undefined : "currentColor"}
      strokeWidth={fill ? undefined : 1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function GripIcon() {
  return (
    <span className="cursor-grab text-[#9aa0a6]" aria-hidden="true">
      <Svg size={14}><path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" /></Svg>
    </span>
  );
}

export function PlusIcon() {
  return <Svg size={13}><path d="M12 5v14M5 12h14" /></Svg>;
}

/* ---------------------------------------------------------------- pieces */

export function Section({
  icon,
  iconStyle,
  title,
  sub,
  actions,
  children,
  tourId,
}: Readonly<{ icon: ReactNode; iconStyle?: CSSProperties; title: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode; tourId?: string }>) {
  return (
    <section className={SEC} data-tour={tourId}>
      <div className="flex items-center gap-[10px]">
        <span className={SI} style={iconStyle}>{icon}</span>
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

export function Badge({ tone = "ok", dot = true, children, className }: Readonly<{ tone?: "ok" | "o" | "g"; dot?: boolean; children: ReactNode; className?: string }>) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-[5px] whitespace-nowrap rounded-[6px] px-2 text-[10px] font-normal",
        tone === "ok" && "bg-[#e8f6ee] text-[#166c3b] dark:bg-emerald-500/15 dark:text-emerald-300",
        tone === "o" && "bg-[#fff1ec] text-[#b3330f] dark:bg-[#ff4529]/15 dark:text-[#ff8a73]",
        tone === "g" && "bg-[rgba(15,23,42,.06)] text-[#5c5c5c] dark:bg-white/[.08] dark:text-[var(--app-text-secondary)]",
        className,
      )}
    >
      {dot ? <i className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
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

export function Seg<T extends string>({
  value,
  options,
  onChange,
  width,
  disabled,
  label,
}: Readonly<{ value: T; options: ReadonlyArray<readonly [T, string]>; onChange?: (value: T) => void; width?: number; disabled?: boolean; label?: string }>) {
  return (
    <div className="flex gap-[2px] rounded-[8px] bg-[rgba(15,23,42,.06)] p-[3px] dark:bg-white/[.08]" style={width ? { width, maxWidth: "100%" } : undefined} role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          disabled={disabled}
          onClick={() => onChange?.(id)}
          className={cn(
            "h-7 flex-1 cursor-pointer whitespace-nowrap rounded-[6px] border-0 bg-transparent px-[10px] text-[11px] font-light text-[#5c5c5c] disabled:cursor-not-allowed dark:text-[var(--app-text-secondary)]",
            value === id && "bg-white font-normal text-[#151515] dark:bg-white/[.12] dark:text-[var(--app-text-primary)]",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, required, help, children, className }: Readonly<{ label: ReactNode; required?: boolean; help?: ReactNode; children: (id: string) => ReactNode; className?: string }>) {
  const id = useId();
  return (
    <div className={cn("flex min-w-0 flex-col gap-[5px]", className)}>
      <label htmlFor={id} className={FL}>
        {label}
        {required ? <span className="text-[#d6331a]"> *</span> : null}
      </label>
      {children(id)}
      {help ? <span className={SS}>{help}</span> : null}
    </div>
  );
}

type TextProps = Readonly<{
  label: ReactNode;
  value: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  help?: ReactNode;
  error?: string;
  disabled?: boolean;
  maxLength?: number;
  inputMode?: "text" | "email" | "tel" | "url" | "numeric";
  type?: string;
}>;

export function TextField({ label, value, onChange, placeholder, required, help, error, disabled, maxLength, inputMode, type = "text" }: TextProps) {
  return (
    <Field label={label} required={required} help={help}>
      {(id) => (
        <>
          <input
            id={id}
            className={IN}
            type={type}
            inputMode={inputMode}
            value={value}
            placeholder={placeholder}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            disabled={disabled}
            readOnly={!onChange}
            maxLength={maxLength}
            onChange={(event) => onChange?.(event.target.value)}
          />
          {error ? <span id={`${id}-error`} className="text-[11px] text-destructive" role="alert">{error}</span> : null}
        </>
      )}
    </Field>
  );
}

export function AreaField({ label, value, onChange, placeholder, help, disabled, maxLength, height, mono }: TextProps & Readonly<{ height?: number; mono?: boolean }>) {
  return (
    <Field label={label} help={help}>
      {(id) => (
        <textarea
          id={id}
          className={cn(TEXTAREA, mono && "font-mono text-[11px]")}
          style={height ? { height } : undefined}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={!onChange}
          maxLength={maxLength}
          onChange={(event) => onChange?.(event.target.value)}
        />
      )}
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  required,
  help,
  disabled,
}: Readonly<{ label: ReactNode; value: T; options: ReadonlyArray<readonly [T, string]>; onChange?: (value: T) => void; required?: boolean; help?: ReactNode; disabled?: boolean }>) {
  return (
    <Field label={label} required={required} help={help}>
      {(id) => (
        <select id={id} className={SELECT} value={value} disabled={disabled} onChange={(event) => onChange?.(event.target.value as T)}>
          {options.map(([optionId, text]) => <option key={optionId} value={optionId}>{text}</option>)}
        </select>
      )}
    </Field>
  );
}

/** Toggle row: title, helper and switch, as `.row` in the prototype. */
export function ToggleRow({
  title,
  sub,
  on,
  onToggle,
  disabled,
  label,
  leading,
}: Readonly<{ title: ReactNode; sub?: ReactNode; on: boolean; onToggle?: () => void; disabled?: boolean; label?: string; leading?: ReactNode }>) {
  return (
    <div className={ROW}>
      {leading}
      <div className="min-w-0 flex-1">
        <div>{title}</div>
        {sub ? <div className={SS}>{sub}</div> : null}
      </div>
      <Toggle on={on} label={label || (typeof title === "string" ? title : "Ativar")} onClick={onToggle} disabled={disabled} />
    </div>
  );
}

type ConfirmRequest = Readonly<{ title: string; text: string; action: string; run: () => void }>;

/** Asks before an action that takes effect on the site right away (removing an image, a filter, a link). */
export function useConfirm() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [open, setOpen] = useState(false);
  const ask = (next: ConfirmRequest) => { setRequest(next); setOpen(true); };
  const dialog = (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{request?.title}</AlertDialogTitle>
          <AlertDialogDescription>{request?.text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={() => { setOpen(false); request?.run(); }}
          >
            {request?.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { ask, dialog };
}

/** Hidden file input driven by any button ("Trocar foto", a `.drop` box…). */
export function useFilePicker(onFile: (file: File) => Promise<unknown>, accept: string) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const run = (action: () => Promise<unknown>) => {
    setBusy(true);
    // The mutation provides the error feedback.
    void action().catch(() => undefined).finally(() => setBusy(false));
  };
  const handle = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) run(() => onFile(file));
  };
  const input = <input ref={inputRef} type="file" accept={accept} className="hidden" tabIndex={-1} aria-hidden="true" onChange={handle} />;
  return { open: () => inputRef.current?.click(), run, busy, input };
}

/** `.drop` box that opens the file picker; the parent uploads and saves the file. */
export function UploadDrop({
  children,
  onFile,
  onRemove,
  disabled,
  className,
  style,
  label,
  accept,
}: Readonly<{ children: ReactNode; onFile: (file: File) => Promise<unknown>; onRemove?: () => Promise<unknown>; disabled?: boolean; className?: string; style?: CSSProperties; label: string; accept: string }>) {
  const picker = useFilePicker(onFile, accept);
  const confirm = useConfirm();
  const action = `${onRemove ? "Trocar" : "Enviar"} ${label}`;
  return (
    <div className="flex min-w-0 flex-col gap-[5px]">
      <button
        type="button"
        aria-label={action}
        title={action}
        disabled={disabled || picker.busy}
        onClick={picker.open}
        className={cn(
          "relative flex cursor-pointer flex-col items-center justify-center gap-[6px] overflow-hidden rounded-[8px] border-0 bg-white p-[14px] text-center font-light text-[#666] shadow-[inset_0_0_0_1px_rgba(15,23,42,.12)] disabled:cursor-not-allowed dark:bg-white/[.06] dark:text-[var(--app-text-secondary)] dark:shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)]",
          className,
        )}
        style={style}
      >
        {children}
        {picker.busy ? <span className="absolute inset-0 grid place-items-center bg-white/70 text-[11px] text-[#151515] dark:bg-black/60 dark:text-white">Salvando…</span> : null}
      </button>
      {picker.input}
      {onRemove ? (
        <button type="button" className={cn(B_SM, "self-end")} aria-label={`Remover ${label}`} disabled={disabled || picker.busy} onClick={() => confirm.ask({ title: `Remover ${label}?`, text: "A imagem sai do site na hora. Você pode enviar outra depois.", action: "Remover", run: () => picker.run(onRemove) })}>
          Remover
        </button>
      ) : null}
      {confirm.dialog}
    </div>
  );
}
