"use client";

/**
 * Pop-up shell shared by the portal integrations (Chaves na Mão and Canal Pro),
 * built from the approved prototype ("Chaves na Mão: integração", Main.dc.html)
 * with the pieces of Configurações › Site (site-editor-ui).
 */

import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { B, B_P, B_SM, Badge, FL, ROW, SI, SS, Svg, useConfirm } from "@/components/shared/settings-ui/settings-ui";
import { cn } from "@/lib/utils";

/** Phone: 44px touch targets; typed text at 16px so iOS does not zoom on focus. */
const MOBILE_CONTROLS = "max-md:[&_input]:!h-11 max-md:[&_input]:!text-[16px] max-md:[&_select]:!h-11 max-md:[&_select]:!text-[14px]";

export type PortalTab = Readonly<{ id: string; label: string }>;

export function portalSectionDomId(prefix: string, id: string) {
  return `${prefix}-${id}`;
}

export async function copyText(value: string, label: string) {
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copiado.`);
  } catch {
    toast.error(`Não foi possível copiar ${label.toLowerCase()}.`);
  }
}

export function formatPortalDate(value?: string | null) {
  if (!value) return "Nunca";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Nunca";
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

/** Hides the secret part of a public URL on screen; "Copiar" still copies it whole. */
export function maskToken(url: string, token?: string | null) {
  const value = token?.trim();
  return value ? url.replace(value, "••••••••") : url;
}

export function CheckIcon() {
  return <Svg size={14}><path d="M5 12l5 5 9-10" /></Svg>;
}

export const ICONS = {
  key: <Svg size={17}><path d="M15 7a4 4 0 1 1-3.9 4.9L4 19v-3h3v-3h3l1.1-1.1A4 4 0 0 1 15 7z" /></Svg>,
  house: <Svg size={17}><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></Svg>,
  steps: <Svg><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></Svg>,
  building: <Svg><path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M8 8h3M8 12h3M8 16h3M3 21h18" /></Svg>,
  person: <Svg><path d="M20 21a8 8 0 0 0-16 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" /></Svg>,
  funnel: <Svg><path d="M3 6h18M6 12h12M10 18h4" /></Svg>,
  mail: <Svg><path d="M3 6h18v12H3zM3 7l9 6 9-6" /></Svg>,
  link: <Svg><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></Svg>,
  homeSmall: <Svg><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></Svg>,
} as const;

/** Numbered step of the "Passo a passo" section. */
export function StepRow({ n, title, sub, action }: Readonly<{ n: number; title: ReactNode; sub: ReactNode; action?: ReactNode }>) {
  return (
    <div className={ROW}>
      <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6px] bg-[rgba(255,69,41,.12)] text-[11px] font-medium text-[#b3330f] dark:text-[#ff8a73]">{n}</span>
      <div className="min-w-0 flex-1">
        <div>{title}</div>
        <p className={SS}>{sub}</p>
      </div>
      {action}
    </div>
  );
}

export function ExternalButton({ href, children }: Readonly<{ href: string; children: ReactNode }>) {
  return <a className={B_SM} href={href} target="_blank" rel="noreferrer">{children}</a>;
}

/** Label + value row ("Para", "Assunto", "URL"…), with an optional copy button. */
export function LabeledRow({ label, labelWidth = 56, children, copy, mono }: Readonly<{ label: string; labelWidth?: number; children: ReactNode; copy?: { value: string; label: string } | null; mono?: boolean }>) {
  return (
    <div className={ROW}>
      <span className={cn(FL, "shrink-0")} style={{ width: labelWidth }}>{label}</span>
      {mono
        ? <code className="min-w-0 flex-1 truncate text-[11px]">{children}</code>
        : <span className="min-w-0 flex-1 break-words">{children}</span>}
      {copy ? <button type="button" className={B_SM} aria-label={`Copiar ${copy.label}`} onClick={() => void copyText(copy.value, copy.label)}>Copiar</button> : null}
    </div>
  );
}

export function StatRow({ label, value }: Readonly<{ label: string; value: ReactNode }>) {
  return (
    <div className={ROW}>
      <span className="flex-1 text-[10px] text-[#666] dark:text-[var(--app-text-secondary)]">{label}</span>
      <span>{value}</span>
    </div>
  );
}

export function WarningRow({ title, sub }: Readonly<{ title: ReactNode; sub: ReactNode }>) {
  return (
    <div className={cn(ROW, "bg-[#fff1ec] dark:bg-[#ff4529]/15")}>
      <div className="min-w-0 flex-1">
        <div className="text-[#b3330f] dark:text-[#ff8a73]">{title}</div>
        <p className={SS}>{sub}</p>
      </div>
    </div>
  );
}

/** States before the form (loading, blocked, error), as the skill asks: orange block, 14px title, 10px text, one button. */
export function PortalState({ icon, title, text, action }: Readonly<{ icon: ReactNode; title: string; text: string; action?: ReactNode }>) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <span className={cn(SI, "h-[34px] w-[34px]")}>{icon}</span>
      <p className="m-0 text-[14px] font-normal">{title}</p>
      <p className={cn(SS, "max-w-[420px]")}>{text}</p>
      {action}
    </div>
  );
}

type ShellProps = Readonly<{
  open: boolean;
  onClose: () => void;
  tourId: string;
  idPrefix: string;
  icon: ReactNode;
  title: string;
  subtitle: string;
  badge?: { tone: "ok" | "o" | "g"; text: string } | null;
  tabs?: ReadonlyArray<PortalTab>;
  dirty: boolean;
  saving?: boolean;
  onSave?: () => void;
  children: ReactNode;
}>;

/**
 * Centered pop-up: header (34px icon, 14px title, badge, close), shortcut tabs,
 * one scrolling page of sections and the footer with "Salvar integração".
 * Leaving with unsaved changes asks first.
 */
export function PortalDialogShell({ open, onClose, tourId, idPrefix, icon, title, subtitle, badge, tabs, dirty, saving, onSave, children }: ShellProps) {
  const [activeTab, setActiveTab] = useState(tabs?.[0]?.id ?? "");
  const confirm = useConfirm();

  const requestClose = () => {
    if (saving) return;
    if (!dirty) {
      onClose();
      return;
    }
    confirm.ask({ title: "Sair sem salvar?", text: "As alterações deste pop-up ainda não foram salvas e serão perdidas.", action: "Sair sem salvar", run: onClose });
  };

  const goTo = (id: string) => {
    setActiveTab(id);
    document.getElementById(portalSectionDomId(idPrefix, id))?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) requestClose(); }}>
      <DialogContent
        data-tour={tourId}
        onOpenAutoFocus={(event) => event.preventDefault()}
        className="flex max-h-[92dvh] w-[calc(100vw-16px)] max-w-[760px] flex-col gap-0 overflow-hidden rounded-[8px] border-0 bg-white/[.97] p-0 text-[12px] font-light leading-[normal] text-[#151515] shadow-[0_24px_60px_rgba(15,23,42,.25)] backdrop-blur-xl dark:bg-[var(--app-surface-solid)] dark:text-[var(--app-text-primary)] [&>button]:hidden"
      >
        <header className="flex shrink-0 items-center gap-3 px-5 pb-3 pt-[18px]">
          <span className={cn(SI, "h-[34px] w-[34px]")}>{icon}</span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="m-0 text-[14px] font-normal leading-tight">{title}</DialogTitle>
              {badge ? <Badge tone={badge.tone}>{badge.text}</Badge> : null}
            </div>
            <DialogDescription className={SS}>{subtitle}</DialogDescription>
          </div>
          <button type="button" className={cn(B, "w-[34px] px-0")} aria-label="Fechar" disabled={saving} onClick={requestClose}>
            <Svg size={14}><path d="M6 6l12 12M18 6L6 18" /></Svg>
          </button>
        </header>

        {tabs && tabs.length > 0 ? (
          <nav aria-label="Partes da integração" className="flex shrink-0 gap-[2px] overflow-x-auto px-5 pb-3 [scrollbar-width:none]">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-current={activeTab === tab.id ? "true" : undefined}
                onClick={() => goTo(tab.id)}
                className={cn(
                  "inline-flex h-7 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-[6px] border-0 bg-transparent px-[10px] text-[12px] font-light text-[#5c5c5c] dark:text-[var(--app-text-secondary)]",
                  activeTab === tab.id && "bg-[#fff1ec] text-[#b3330f] dark:bg-[#ff4529]/15 dark:text-[#ff8a73]",
                )}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        ) : null}

        <div className={cn("flex min-h-0 flex-1 flex-col gap-[14px] overflow-y-auto px-5 pb-4", MOBILE_CONTROLS)}>
          {children}
        </div>

        {onSave ? (
          <footer className="flex shrink-0 items-center gap-2 px-5 pb-[18px] pt-3">
            <span className="flex-1 text-[10px] text-[#b3330f] dark:text-[#ff8a73]" aria-live="polite">{dirty ? "Alterações não salvas" : ""}</span>
            <button type="button" className={B} disabled={saving} onClick={requestClose}>Cancelar</button>
            <button type="button" className={cn(B_P, !dirty && "bg-[rgba(255,69,41,.5)] dark:bg-[rgba(255,69,41,.5)]")} disabled={saving} onClick={onSave}>
              <CheckIcon />
              {saving ? "Salvando…" : "Salvar integração"}
            </button>
          </footer>
        ) : null}
        {confirm.dialog}
      </DialogContent>
    </Dialog>
  );
}

/** Sub-screen opened from the pop-up ("Escolher imóveis", "Ver imóveis"). */
export function PortalSubDialog({ open, onClose, title, subtitle, children }: Readonly<{ open: boolean; onClose: () => void; title: string; subtitle: string; children: ReactNode }>) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-16px)] max-w-6xl flex-col gap-0 overflow-hidden rounded-[8px] border-0 p-0 [&>button]:hidden">
        <header className="flex shrink-0 items-center gap-3 px-5 pb-3 pt-[18px] text-[12px] font-light">
          <span className={cn(SI, "h-[34px] w-[34px]")}>{ICONS.house}</span>
          <div className="min-w-0 flex-1">
            <DialogTitle className="m-0 text-[14px] font-normal leading-tight">{title}</DialogTitle>
            <DialogDescription className={SS}>{subtitle}</DialogDescription>
          </div>
          <button type="button" className={cn(B, "w-[34px] px-0")} aria-label="Fechar" onClick={onClose}>
            <Svg size={14}><path d="M6 6l12 12M18 6L6 18" /></Svg>
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
