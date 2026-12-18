"use client";

/**
 * Pop-up shell for the integrations that do not have a portal flow (webhooks, API, Google, IA).
 * Same look as the portal pop-ups (Modelo 2 of the settings standard): 34px icon block,
 * 14px title, badge, close button, 12px shortcut tabs, one scrolling body and an optional footer.
 * The width changes per integration: narrow for a single field, wide for webhooks and the API.
 */

import { useState, type ReactNode } from "react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { B, B_P, Badge, SI, SS, Svg, useConfirm } from "@/components/shared/settings-ui/settings-ui";
import { cn } from "@/lib/utils";

/** Phone: 44px touch targets; typed text at 16px so iOS does not zoom on focus. */
const MOBILE_CONTROLS =
  "max-md:[&_input:not([type=checkbox])]:!h-11 max-md:[&_input]:!text-[16px] max-md:[&_select]:!h-11 max-md:[&_select]:!text-[14px] max-md:[&_textarea]:!text-[16px]";

const WIDTHS = {
  narrow: "max-w-[560px]",
  default: "max-w-[760px]",
  wide: "max-w-[1000px]",
} as const;

export type IntegrationDialogTab = Readonly<{ id: string; label: string; tourId?: string }>;

export function integrationSectionDomId(prefix: string, id: string) {
  return `${prefix}-${id}`;
}

export function CloseIcon() {
  return <Svg size={14}><path d="M6 6l12 12M18 6L6 18" /></Svg>;
}

type ShellProps = Readonly<{
  open: boolean;
  onClose: () => void;
  tourId: string;
  idPrefix: string;
  icon: ReactNode;
  title: string;
  subtitle: string;
  size?: keyof typeof WIDTHS;
  badge?: { tone: "ok" | "o" | "g"; text: string } | null;
  headerActions?: ReactNode;
  tabs?: ReadonlyArray<IntegrationDialogTab>;
  /** Controlled tabs switch the content; without it the tabs scroll to the section with the same id. */
  activeTab?: string;
  onTabChange?: (id: string) => void;
  tabsTourId?: string;
  dirty?: boolean;
  saving?: boolean;
  onSave?: () => void;
  saveLabel?: string;
  footerNote?: ReactNode;
  children: ReactNode;
}>;

export function IntegrationDialogShell({
  open,
  onClose,
  tourId,
  idPrefix,
  icon,
  title,
  subtitle,
  size = "default",
  badge,
  headerActions,
  tabs,
  activeTab: controlledTab,
  onTabChange,
  tabsTourId,
  dirty = false,
  saving = false,
  onSave,
  saveLabel = "Salvar",
  footerNote,
  children,
}: ShellProps) {
  const [scrollTab, setScrollTab] = useState(tabs?.[0]?.id ?? "");
  const activeTab = controlledTab ?? scrollTab;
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
    if (onTabChange) {
      onTabChange(id);
      return;
    }
    setScrollTab(id);
    document.getElementById(integrationSectionDomId(idPrefix, id))?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) requestClose(); }}>
      <DialogContent
        data-tour={tourId}
        onOpenAutoFocus={(event) => event.preventDefault()}
        className={cn(
          "flex max-h-[92dvh] w-[calc(100vw-16px)] flex-col gap-0 overflow-hidden rounded-[8px] border-0 bg-white/[.97] p-0 text-[12px] font-light leading-[normal] text-[#151515] shadow-[0_24px_60px_rgba(15,23,42,.25)] backdrop-blur-xl dark:bg-[var(--app-surface-solid)] dark:text-[var(--app-text-primary)] [&>button]:hidden",
          WIDTHS[size],
        )}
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
          {headerActions}
          <button type="button" className={cn(B, "w-[34px] px-0")} aria-label="Fechar" disabled={saving} onClick={requestClose}>
            <CloseIcon />
          </button>
        </header>

        {tabs && tabs.length > 0 ? (
          <nav aria-label={`Partes de ${title}`} data-tour={tabsTourId} className="flex shrink-0 gap-[2px] overflow-x-auto px-5 pb-3 [scrollbar-width:none]">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-tour={tab.tourId}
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
            <span className="flex-1 text-[10px] text-[#b3330f] dark:text-[#ff8a73]" aria-live="polite">
              {dirty ? "Alterações não salvas" : footerNote}
            </span>
            <button type="button" className={B} disabled={saving} onClick={requestClose}>Cancelar</button>
            <button type="button" className={cn(B_P, !dirty && "bg-[rgba(255,69,41,.5)] dark:bg-[rgba(255,69,41,.5)]")} disabled={saving} onClick={onSave}>
              <Svg size={14}><path d="M5 12l5 5 9-10" /></Svg>
              {saving ? "Salvando…" : saveLabel}
            </button>
          </footer>
        ) : null}
        {confirm.dialog}
      </DialogContent>
    </Dialog>
  );
}

/** Code block (curl, JSON) in the gray section: white box, 11px mono, copy button. */
export function CodeBlock({ code, label, onCopy }: Readonly<{ code: string; label: string; onCopy: (value: string, label: string) => void }>) {
  return (
    <div className="relative min-w-0 rounded-[6px] bg-white dark:bg-white/[.06]">
      <button type="button" className="absolute right-2 top-2 inline-flex h-7 cursor-pointer items-center rounded-[6px] border-0 bg-[rgba(15,23,42,.06)] px-[10px] text-[11px] font-light dark:bg-white/[.08]" onClick={() => onCopy(code, label)}>
        Copiar
      </button>
      <pre className="m-0 overflow-x-auto px-[11px] py-[10px] pr-[76px] font-mono text-[11px] leading-[1.55] text-[#151515] dark:text-[var(--app-text-primary)]"><code>{code}</code></pre>
    </div>
  );
}

/** Small status code chip used in the "Respostas" tables. */
export function StatusCode({ code }: Readonly<{ code: number }>) {
  const ok = code < 300;
  const client = code >= 400 && code < 500;
  return (
    <span
      className={cn(
        "inline-flex h-5 w-[38px] shrink-0 items-center justify-center rounded-[6px] font-mono text-[10px] font-normal",
        ok && "bg-[#e8f6ee] text-[#166c3b] dark:bg-emerald-500/15 dark:text-emerald-300",
        client && "bg-[#fff1ec] text-[#b3330f] dark:bg-[#ff4529]/15 dark:text-[#ff8a73]",
        !ok && !client && "bg-[rgba(15,23,42,.06)] text-[#5c5c5c] dark:bg-white/[.08] dark:text-[var(--app-text-secondary)]",
      )}
    >
      {code}
    </span>
  );
}

