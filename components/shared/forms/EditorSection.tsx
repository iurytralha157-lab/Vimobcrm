import { createContext, useContext, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** Type scale and surfaces shared by the full-screen editors (see EditorWorkspace). */
export const EDITOR_CAPTION_CLASS_NAME = "text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]";
export const EDITOR_HINT_CLASS_NAME = "text-[11px] font-light leading-4 text-[var(--app-text-tertiary)]";
export const EDITOR_FIELD_LABEL_CLASS_NAME = "text-[11px] font-light text-[var(--app-text-secondary)]";
/** A white row inside a grey section. */
export const EDITOR_ROW_CLASS_NAME = "flex min-h-10 min-w-0 items-center gap-2.5 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2 text-[12px]";
export const EDITOR_INPUT_CLASS_NAME = "h-9 rounded-[6px] border-0 bg-[var(--app-surface-solid)] text-[12px] font-light shadow-none focus-visible:ring-1 focus-visible:ring-primary/40";
export const EDITOR_SECONDARY_BUTTON_CLASS_NAME = "h-9 rounded-[6px] border-0 bg-[var(--app-surface-soft)] px-3.5 text-[12px] font-light text-[var(--app-text-primary)] shadow-none hover:bg-[var(--app-surface-hover)] disabled:opacity-40";
export const EDITOR_PRIMARY_BUTTON_CLASS_NAME = "h-9 min-w-[120px] rounded-[6px] border-0 bg-primary px-4 text-[12px] font-normal text-white shadow-none hover:bg-primary/85 disabled:opacity-40";
/** Small switch for dense rows (schedules): keeps a whole day on one line. */
export const COMPACT_SWITCH_CLASS_NAME = "h-4 w-7 [&>span]:h-3 [&>span]:w-3 [&>span]:data-[state=checked]:translate-x-3";

export function editorChipClassName(selected: boolean) {
  return cn(
    "inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[6px] border-0 px-2.5 text-[11px] font-light transition-colors disabled:pointer-events-none disabled:opacity-45",
    selected ? "bg-primary font-normal text-white" : "bg-[var(--app-surface-solid)] text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]",
  );
}

type EditorSectionProps = {
  icon: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  /** Right side of the header (a switch, a counter, a segmented control). */
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  tourId?: string;
  "data-team-panel"?: string;
};

/**
 * Inside the management pop-up (EditorDialogWorkspace) each section already has its own
 * header that opens and closes it: the body comes without title and background.
 */
export const EditorSectionBareContext = createContext(false);

/** Grey block with an orange icon header, as in the approved prototypes. */
export function EditorSection({ icon: Icon, title, description, actions, children, className, tourId, ...rest }: EditorSectionProps) {
  const bare = useContext(EditorSectionBareContext);
  if (bare) {
    return (
      <div data-tour={tourId} data-team-panel={rest["data-team-panel"]} className={cn("flex min-w-0 flex-col gap-[10px]", className)}>
        {actions && (
          <div className="flex min-w-0 flex-wrap items-center gap-[10px]">
            <p className="m-0 min-w-0 flex-1 text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">{description}</p>
            {actions}
          </div>
        )}
        {children}
      </div>
    );
  }
  return (
    <section
      data-tour={tourId}
      data-team-panel={rest["data-team-panel"]}
      className={cn("flex min-w-0 flex-col gap-3 rounded-[8px] bg-[var(--app-surface-soft)] p-3.5 sm:p-4", className)}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[6px] bg-primary/50 text-white">
          <Icon className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-normal leading-5 text-[var(--app-text-primary)]">{title}</h2>
          {description && <p className={EDITOR_HINT_CLASS_NAME}>{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** Small label/value tile used by the review step. */
export function EditorSummaryTile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2">
      <span className={EDITOR_CAPTION_CLASS_NAME}>{label}</span>
      <span className="min-w-0 break-words text-[12px]">{children}</span>
    </div>
  );
}

/** Edit-mode indicator tile. */
export function EditorMetric({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-[8px] bg-[var(--app-surface-soft)] px-3.5 py-3">
      <p className={cn(EDITOR_CAPTION_CLASS_NAME, "truncate")}>{label}</p>
      <p className="mt-1 truncate text-[15px] font-normal leading-5 tabular-nums">{value}</p>
      {hint && <p className={cn(EDITOR_HINT_CLASS_NAME, "truncate")}>{hint}</p>}
    </div>
  );
}
