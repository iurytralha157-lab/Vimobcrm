"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { AlertCircle, Check } from "lucide-react";

import { cn } from "@/lib/utils";

export type EditorWorkspaceStep = {
  id: string;
  label: string;
  /** Kept for callers; the step list shows only the label. */
  description?: string;
  /** Marks the step as filled; the number turns into a check. */
  done?: boolean;
  disabled?: boolean;
  buttonId?: string;
  panelId?: string;
  tourId?: string;
};

export type EditorWorkspaceStatus = {
  text: ReactNode;
  /** `ready` shows a green check; anything else an orange alert. */
  tone: "ready" | "pending";
};

type EditorWorkspaceProps = {
  steps: readonly EditorWorkspaceStep[];
  activeStep: string;
  onStepChange: (id: string) => void;
  /** Accessible title node (the caller passes its DialogTitle). */
  title: ReactNode;
  breadcrumb?: string;
  leading?: ReactNode;
  titleBadge?: ReactNode;
  headerActions?: ReactNode;
  /** Edit mode indicators shown under the header. */
  overview?: ReactNode;
  aside?: ReactNode;
  asideTitle?: ReactNode;
  asideBadge?: ReactNode;
  status: EditorWorkspaceStatus;
  footerActions: ReactNode;
  children: ReactNode;
  /** Move focus into the new panel when the footer navigation changes step. */
  focusContentOnStepChange?: boolean;
  navTourId?: string;
  spacedSteps?: boolean;
};

/**
 * Editor shell shared by the team and distribution queue editors.
 * Presentation only: each domain owns its state, validation and final action.
 * Desktop: steps | form | preview. Phone: progress bar on top, fixed actions below.
 */
export function EditorWorkspace({
  steps,
  activeStep,
  onStepChange,
  title,
  breadcrumb,
  leading,
  titleBadge,
  headerActions,
  overview,
  aside,
  asideTitle,
  asideBadge,
  status,
  footerActions,
  children,
  focusContentOnStepChange = false,
  navTourId,
  spacedSteps = false,
}: EditorWorkspaceProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const navigationRef = useRef<HTMLElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const footerActivationRef = useRef<{ step: string; control: HTMLElement } | null>(null);
  const previousStepRef = useRef(activeStep);
  const activeIndex = Math.max(0, steps.findIndex((step) => step.id === activeStep));
  const active = steps[activeIndex];

  useEffect(() => {
    if (previousStepRef.current === activeStep) return;
    const previousStep = previousStepRef.current;
    previousStepRef.current = activeStep;
    const activation = footerActivationRef.current;
    footerActivationRef.current = null;
    // The phone scrolls the whole page, while desktop scrolls only the form column.
    scrollRef.current?.scrollTo({ top: 0 });
    contentRef.current?.scrollTo({ top: 0 });
    const focusedElement = document.activeElement;
    if (focusedElement instanceof HTMLElement && navigationRef.current?.contains(focusedElement)) {
      focusedElement.scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    }
    // Review may replace Next, and Back may become disabled before effects run.
    const lostFooterControl = focusedElement === document.body && activation?.step === previousStep &&
      (!activation.control.isConnected || activation.control.matches(":disabled"));
    if (!focusContentOnStepChange || (!footerRef.current?.contains(focusedElement) && !lostFooterControl)) return;
    const panel = contentRef.current?.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])');
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: "start", inline: "nearest" });
  }, [activeStep, focusContentOnStepChange]);

  const handleStepKeyDown = (event: KeyboardEvent<HTMLButtonElement>, stepId: string) => {
    const enabledSteps = steps.filter((step) => !step.disabled);
    const currentIndex = enabledSteps.findIndex((step) => step.id === stepId);
    if (currentIndex < 0 || enabledSteps.length === 0) return;
    let nextIndex: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        nextIndex = (currentIndex + 1) % enabledSteps.length;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        nextIndex = (currentIndex - 1 + enabledSteps.length) % enabledSteps.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = enabledSteps.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextStep = enabledSteps[nextIndex];
    onStepChange(nextStep.id);
    const button = Array.from(navigationRef.current?.querySelectorAll<HTMLButtonElement>("[data-step-id]") || [])
      .find((item) => item.dataset.stepId === nextStep.id);
    button?.focus();
  };

  return (
    <div data-form-wizard className="flex min-h-0 flex-1 flex-col text-[12px] font-light text-[var(--app-text-primary)]">
      <div ref={scrollRef} className="app-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto lg:overflow-hidden">
        <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-3 px-4 pb-3 pt-4 pr-14 lg:px-7 lg:pb-4 lg:pt-5 lg:pr-16">
          <div className="flex min-w-0 flex-1 basis-[280px] items-center gap-3">
            {leading}
            <div className="min-w-0">
              {breadcrumb && <p className="truncate text-[11px] text-[var(--app-text-tertiary)]">{breadcrumb}</p>}
              <div className="flex min-w-0 items-center gap-2">
                <div className="min-w-0 truncate [&>*]:truncate [&>*]:text-[14px] [&>*]:font-normal [&>*]:leading-5">{title}</div>
                {titleBadge}
              </div>
              <p className="truncate text-[11px] text-[var(--app-text-tertiary)] lg:hidden">
                Passo {activeIndex + 1} de {steps.length}{active ? ` · ${active.label}` : ""}
              </p>
            </div>
          </div>
          {headerActions && <div className="hidden shrink-0 items-center gap-2 lg:flex">{headerActions}</div>}
        </header>

        {overview && <div className="shrink-0 px-4 pb-4 lg:px-7">{overview}</div>}

        <div className="flex min-h-0 flex-1 flex-col gap-4 px-4 pb-4 lg:grid lg:grid-cols-[204px_minmax(0,1fr)_300px] lg:gap-5 lg:px-7 lg:pb-5 xl:grid-cols-[244px_minmax(0,1fr)_400px] 2xl:grid-cols-[264px_minmax(0,1fr)_460px]">
          <nav
            ref={navigationRef}
            data-tour={navTourId}
            aria-label="Etapas do formulário"
            role="tablist"
            className={cn("app-scrollbar app-scrollbar-hover flex shrink-0 gap-1 lg:min-h-0 lg:flex-col lg:overflow-y-auto", spacedSteps ? "lg:gap-2" : "lg:gap-0.5")}
          >
            {steps.map((step, index) => {
              const selected = step.id === activeStep;
              const reached = step.done || selected;
              return (
                <button
                  key={step.id}
                  id={step.buttonId}
                  data-step-id={step.id}
                  data-tour={step.tourId}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={step.panelId}
                  aria-label={step.label}
                  tabIndex={selected ? 0 : -1}
                  disabled={step.disabled}
                  onClick={() => onStepChange(step.id)}
                  onKeyDown={(event) => handleStepKeyDown(event, step.id)}
                  className={cn(
                    "group flex min-w-0 flex-1 items-center py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/35 disabled:pointer-events-none disabled:opacity-40",
                    "lg:flex-none lg:rounded-[8px] lg:hover:bg-[var(--app-surface-hover)]",
                    spacedSteps ? "lg:min-h-11 lg:gap-3 lg:px-3 lg:py-2.5" : "lg:gap-2.5 lg:px-2.5 lg:py-2",
                    selected ? "lg:bg-[var(--app-surface-soft)] lg:text-[var(--app-text-primary)]" : "lg:text-[var(--app-text-secondary)]",
                  )}
                >
                  <span aria-hidden="true" className={cn("block h-1 w-full rounded-full lg:hidden", reached ? "bg-primary" : "bg-[var(--app-surface-soft)]")} />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "hidden h-[22px] w-[22px] shrink-0 place-items-center rounded-full text-[10px] font-normal lg:grid",
                      step.done ? "bg-primary/50 text-white" : "bg-[var(--app-surface-soft)] text-[var(--app-text-secondary)]",
                    )}
                  >
                    {step.done ? <Check className="h-3 w-3" strokeWidth={2} /> : index + 1}
                  </span>
                  <span className="hidden min-w-0 lg:block">
                    <span className="block truncate text-[12px]">{step.label}</span>
                  </span>
                </button>
              );
            })}
          </nav>

          <div
            ref={contentRef}
            data-form-wizard-content
            className="app-scrollbar flex min-w-0 flex-1 flex-col lg:min-h-0 lg:overflow-y-auto lg:pr-1"
          >
            {children}
          </div>

          {aside && (
            <aside className="hidden min-w-0 flex-col gap-3 rounded-[8px] bg-[var(--app-surface-soft)] p-4 lg:flex lg:min-h-0">
              {(asideTitle || asideBadge) && (
                <div className="flex shrink-0 items-center gap-2">
                  <span className="flex-1 text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">{asideTitle}</span>
                  {asideBadge}
                </div>
              )}
              <div data-form-wizard-aside className="scrollbar-hidden flex min-h-0 flex-1 flex-col overflow-y-auto">
                {aside}
              </div>
            </aside>
          )}
        </div>
      </div>

      <div
        ref={footerRef}
        onClickCapture={(event) => {
          const control = event.target instanceof Element ? event.target.closest<HTMLElement>("button") : null;
          footerActivationRef.current = control ? { step: activeStep, control } : null;
        }}
        className="flex shrink-0 flex-col gap-2 border-t border-[var(--app-border)] bg-[var(--app-surface-solid)] px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 sm:flex-row sm:items-center sm:justify-between lg:px-7"
      >
        <p aria-live="polite" className="flex min-w-0 items-center justify-center gap-1.5 text-[11px] text-[var(--app-text-secondary)] sm:justify-start">
          {status.tone === "ready"
            ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            : <AlertCircle className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
          <span className="min-w-0">{status.text}</span>
        </p>
        <div className="flex min-w-0 items-center gap-2 [&>*:last-child]:flex-1 sm:[&>*:last-child]:flex-none">{footerActions}</div>
      </div>
    </div>
  );
}
