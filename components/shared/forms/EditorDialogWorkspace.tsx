"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Check, ChevronRight, LayoutList, PencilLine, X, type LucideIcon } from "lucide-react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AppLayout } from "@/components/shared/layout/AppLayout";
import { cn } from "@/lib/utils";

import { EditorSectionBareContext } from "./EditorSection";

const ICON_BLOCK = "grid shrink-0 place-items-center rounded-[6px] bg-[rgba(255,69,41,.5)] text-white";
const HINT = "m-0 text-[10px] font-light leading-[14px] text-[#666] dark:text-[var(--app-text-secondary)]";

/*
 * A management editor (team, distribution queue) as a centred pop-up, in the format of the new lead form:
 * header with the icon block, shortcut tabs, one scrolling page of sections that
 * open and close, and the footer with the status and the two actions.
 */
const EDITOR_DIALOG_CLASS_NAME =
  "flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 bg-[var(--app-surface-solid)] p-0 text-[12px] font-light text-[var(--app-text-primary)] shadow-none sm:max-w-none md:h-auto md:max-h-[min(88dvh,860px)] md:w-[640px] md:max-w-[calc(100vw-24px)] md:rounded-[8px] [&>button.absolute]:hidden";

export type EditorDialogStep = {
  id: string;
  label: string;
  description?: string;
  icon?: LucideIcon;
  /** Marks the section as filled: a green dot on its shortcut. */
  done?: boolean;
  disabled?: boolean;
  buttonId?: string;
  panelId?: string;
  tourId?: string;
};

function EditorDialogFrame({ title, subtitle, leading, badge, onClose, busy, embedded, editor, tourId, children }: {
  /** Value of `data-management-editor`, read by styles and tests. */
  editor?: string;
  tourId?: string;
  /** Opened over a page that is already on screen: no page shell of its own. */
  embedded?: boolean;
  title: string;
  subtitle: ReactNode;
  leading?: ReactNode;
  badge?: ReactNode;
  onClose: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  const dialog = (
      <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
        <DialogContent
          data-management-editor={editor ?? ""}
          data-tour={tourId}
          // The distribution queue has more parts than a team: its pop-up is wider so the shortcuts fit.
          className={cn(EDITOR_DIALOG_CLASS_NAME, editor === "distribution" && "md:w-[780px]")}
          onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <header className="flex shrink-0 items-center gap-2.5 px-4 pb-2 pt-4">
            {leading ?? (
              <span className={cn(ICON_BLOCK, "h-[34px] w-[34px]")}>
                <PencilLine className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <DialogTitle className="truncate text-[14px] font-normal leading-tight">{title}</DialogTitle>
                {badge}
              </div>
              <DialogDescription className="truncate text-[10px] font-light text-[var(--app-text-tertiary)]">{subtitle}</DialogDescription>
            </div>
            <button
              type="button"
              aria-label="Fechar"
              onClick={onClose}
              disabled={busy}
              className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[6px] bg-[var(--app-surface-soft)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text-primary)] disabled:cursor-not-allowed"
            >
              <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </header>
          {children}
        </DialogContent>
      </Dialog>
  );
  if (embedded) return dialog;
  return (
    <AppLayout title={title} disableMainScroll>
      {dialog}
    </AppLayout>
  );
}

/** Loading, error and no-access states, in the same pop-up. */
export function EditorDialogShell({ title, subtitle, leading, onClose, busy = false, embedded, editor, children }: {
  embedded?: boolean;
  subtitle?: ReactNode;
  leading?: ReactNode;
  editor?: string;
  title: string;
  onClose: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <EditorDialogFrame title={title} subtitle={subtitle ?? "Gestão"} leading={leading} onClose={onClose} busy={busy} embedded={embedded} editor={editor}>
      <div className="app-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-4">{children}</div>
    </EditorDialogFrame>
  );
}

type EditorDialogWorkspaceProps = {
  steps: readonly EditorDialogStep[];
  editor?: string;
  tourId?: string;
  /** The open section; the others stay closed, showing only their header. */
  activeStep: string;
  onStepChange: (id: string) => void;
  title: string;
  subtitle: ReactNode;
  leading?: ReactNode;
  titleBadge?: ReactNode;
  /** Edit mode indicators, on top of the sections. */
  overview?: ReactNode;
  /** Summary of the team being built, shown inside the review section. */
  aside?: ReactNode;
  status: { text: ReactNode; tone: "ready" | "pending" };
  /** Cancel and save, in the footer. */
  actions: ReactNode;
  onClose: () => void;
  busy: boolean;
  embedded?: boolean;
  /** Fields of the open section. */
  children: ReactNode;
};

export function EditorDialogWorkspace({
  steps,
  activeStep,
  onStepChange,
  title,
  subtitle,
  leading,
  titleBadge,
  overview,
  aside,
  status,
  actions,
  onClose,
  busy,
  embedded,
  editor,
  tourId,
  children,
}: EditorDialogWorkspaceProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [closedStep, setClosedStep] = useState<string | null>(null);
  const previousStepRef = useRef(activeStep);

  useEffect(() => {
    if (previousStepRef.current === activeStep) return;
    previousStepRef.current = activeStep;
    const section = bodyRef.current?.querySelector<HTMLElement>(`[data-editor-section="${activeStep}"]`);
    section?.scrollIntoView({ block: "nearest" });
  }, [activeStep]);

  const openStep = (id: string) => {
    if (id === activeStep) {
      setClosedStep((current) => (current === id ? null : id));
      return;
    }
    setClosedStep(null);
    onStepChange(id);
  };

  return (
    <EditorDialogFrame title={title} subtitle={subtitle} leading={leading} badge={titleBadge} onClose={onClose} busy={busy} embedded={embedded} editor={editor} tourId={tourId}>
      <nav aria-label="Partes do formulário" className={cn("flex shrink-0 gap-1 px-4 pb-2.5", editor === "distribution" ? "max-md:overflow-x-auto max-md:[scrollbar-width:none] md:flex-wrap" : "overflow-x-auto [scrollbar-width:none]")}>
        {steps.map((step) => {
          const on = step.id === activeStep && closedStep !== step.id;
          return (
            <button
              key={step.id}
              type="button"
              aria-current={on ? "true" : undefined}
              disabled={step.disabled}
              onClick={() => { setClosedStep(null); onStepChange(step.id); }}
              className={cn(
                "flex h-7 shrink-0 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] transition-colors disabled:cursor-not-allowed",
                on ? "bg-[var(--app-surface-soft)] font-normal text-[var(--app-text-primary)]" : "font-light text-[var(--app-text-tertiary)] hover:text-[var(--app-text-primary)]",
              )}
            >
              {step.done && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
              {step.label}
            </button>
          );
        })}
      </nav>

      <div ref={bodyRef} data-team-editor-content className="app-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
        <div className="flex flex-col gap-2">
          {overview}
          {steps.map((step) => {
            const open = step.id === activeStep && closedStep !== step.id;
            const Icon = step.icon ?? LayoutList;
            return (
              <section
                key={step.id}
                data-editor-section={step.id}
                data-team-section={step.id}
                aria-label={step.label}
                className="rounded-[8px] bg-[var(--app-surface-soft)]"
              >
                <h3 className="m-0">
                  <button
                    id={step.buttonId}
                    data-step-id={step.id}
                    data-tour={step.tourId}
                    type="button"
                    aria-label={step.label}
                    aria-expanded={open}
                    aria-controls={step.panelId}
                    disabled={step.disabled}
                    onClick={() => openStep(step.id)}
                    className="flex min-h-12 w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left hover:bg-[var(--app-surface-hover)] disabled:cursor-not-allowed"
                  >
                    <span className={cn(ICON_BLOCK, "h-7 w-7")}>
                      <Icon className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-normal text-[var(--app-text-primary)]">{step.label}</span>
                      {step.description ? <span className={cn(HINT, "block truncate")}>{step.description}</span> : null}
                    </span>
                    <ChevronRight aria-hidden="true" strokeWidth={1.5} className={cn("size-4 shrink-0 text-[var(--app-text-tertiary)]", open && "rotate-90")} />
                  </button>
                </h3>
                {open && (
                  <div className="px-3 pb-3 pt-1.5">
                    <EditorSectionBareContext.Provider value>
                      {children}
                      {step.id === "review" && aside ? <div className="mt-[10px]">{aside}</div> : null}
                    </EditorSectionBareContext.Provider>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>

      <footer className="flex shrink-0 flex-col gap-2 border-t border-[var(--app-border)] px-4 pb-4 pt-3">
        <p
          aria-live="polite"
          className={cn(
            "m-0 flex min-h-5 min-w-0 items-center gap-1.5 text-[11px]",
            status.tone === "ready" ? "text-[#166c3b] dark:text-emerald-300" : "text-[var(--app-text-tertiary)]",
          )}
        >
          {status.tone === "ready"
            ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            : <AlertCircle className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
          <span className="min-w-0">{status.text}</span>
        </p>
        <div className="flex gap-2 [&>*:last-child]:flex-1">{actions}</div>
      </footer>
    </EditorDialogFrame>
  );
}
