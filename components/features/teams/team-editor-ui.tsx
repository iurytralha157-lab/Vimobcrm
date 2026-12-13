import { useContext, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { EditorSectionBareContext } from "@/components/shared/forms/EditorSection";
import { cn } from "@/lib/utils";

/*
 * Measures and colours of Configurações › Site (site/editor/site-editor-ui), the approved model.
 * They are repeated here because one feature may not import another feature's internals.
 * Fields, selects and buttons 34px with 12px text; small buttons and chips 28px with 11px;
 * labels 11px; help 10px; rows at least 42px; 6px corners on controls, 8px on sections.
 */
export const TEAM_CAPTION = "m-0 text-[10px] font-normal uppercase tracking-[.06em] text-[#666] dark:text-[var(--app-text-secondary)]";
export const TEAM_HINT = "m-0 text-[10px] font-light leading-[14px] text-[#666] dark:text-[var(--app-text-secondary)]";
/** `!` because the CRM shell sets a global size on every `label`. */
export const TEAM_LABEL = "!text-[11px] font-light text-[#5c5c5c] dark:text-[var(--app-text-secondary)]";
export const TEAM_ROW = "flex min-h-[42px] min-w-0 items-center gap-[10px] rounded-[6px] bg-white px-[11px] py-2 text-[12px] dark:bg-white/[.06]";
export const TEAM_INPUT =
  "block h-[34px] w-full rounded-[6px] border-0 bg-white px-[11px] text-[12px] font-light text-[#151515] shadow-none outline-none placeholder:text-[#8f959b] focus:shadow-[inset_0_0_0_1px_#ff4529] disabled:cursor-not-allowed dark:bg-white/[.06] dark:text-[var(--app-text-primary)]";
export const TEAM_BUTTON =
  "inline-flex h-[34px] cursor-pointer items-center justify-center gap-[6px] whitespace-nowrap rounded-[6px] border-0 bg-[rgba(15,23,42,.06)] px-[13px] text-[12px] font-light text-[#151515] shadow-none hover:bg-[rgba(15,23,42,.1)] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white/[.08] dark:text-[var(--app-text-primary)]";
/** Action button: orange at 50% with white text, full orange on hover, text stays white. */
export const TEAM_PRIMARY_BUTTON = cn(
  TEAM_BUTTON,
  "min-w-[120px] bg-[rgba(255,69,41,.5)] font-normal !text-white hover:bg-[#ff4529] hover:!text-white disabled:opacity-100 disabled:hover:bg-[rgba(255,69,41,.5)] dark:bg-[rgba(255,69,41,.5)] dark:text-white dark:hover:bg-[#ff4529]",
);
export const TEAM_SMALL_BUTTON = cn(TEAM_BUTTON, "h-7 bg-white px-[10px] text-[11px] dark:bg-white/[.08]");
export const TEAM_ICON_BLOCK = "grid shrink-0 place-items-center rounded-[6px] bg-[rgba(255,69,41,.5)] text-white";

/**
 * Phone (below 768px): 44px touch targets, and typed text at 16px so iOS does not zoom on focus.
 * Computer: every typed or picked control in a block at 34px and 12px.
 */
export const TEAM_EDITOR_CONTROLS = [
  "md:[&_input:not(.sr-only,[type=checkbox],[type=radio],[type=file])]:!h-[34px] md:[&_input:not(.sr-only,[type=checkbox],[type=radio],[type=file])]:!text-[12px]",
  "md:[&_button[role=combobox]]:!h-[34px] md:[&_button[role=combobox]]:!text-[12px]",
  "max-md:[&_input:not(.sr-only,[type=checkbox],[type=radio],[type=file])]:!h-11 max-md:[&_input:not(.sr-only,[type=checkbox],[type=radio],[type=file])]:!text-[16px]",
  "max-md:[&_button[role=combobox]]:!h-11",
].join(" ");

export function teamChipClassName(selected: boolean) {
  return cn(
    "inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[6px] border-0 px-2.5 text-[11px] font-light transition-colors disabled:pointer-events-none disabled:opacity-45",
    selected
      ? "bg-[rgba(255,69,41,.5)] font-normal text-white hover:bg-[#ff4529]"
      : "bg-white text-[#5c5c5c] hover:text-[#151515] dark:bg-white/[.06] dark:text-[var(--app-text-secondary)] dark:hover:text-[var(--app-text-primary)]",
  );
}

type TeamSectionProps = {
  icon: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  tourId?: string;
  "data-team-panel"?: string;
};

/** Inside the pop-up each section already has its own header: the body comes without title and background. */
export const TeamSectionBareContext = EditorSectionBareContext;

/** Grey section with the orange icon block, as `Section` in Configurações › Site. */
export function TeamSection({ icon: Icon, title, description, actions, children, className, tourId, ...rest }: TeamSectionProps) {
  const bare = useContext(TeamSectionBareContext);
  if (bare) {
    return (
      <div data-tour={tourId} data-team-panel={rest["data-team-panel"]} className={cn("flex min-w-0 flex-col gap-[10px]", className)}>
        {actions && (
          <div className="flex min-w-0 flex-wrap items-center gap-[10px]">
            <p className={cn(TEAM_HINT, "min-w-0 flex-1")}>{description}</p>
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
      className={cn("flex min-w-0 flex-col gap-[10px] rounded-[8px] bg-[#f4f5f6] p-4 dark:bg-white/[.04]", className)}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-[10px]">
        <span className={cn(TEAM_ICON_BLOCK, "h-7 w-7")}>
          <Icon className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[13px] font-normal text-[#151515] dark:text-[var(--app-text-primary)]">{title}</h2>
          {description && <p className={TEAM_HINT}>{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** Label and value tile of the review step. */
export function TeamSummaryTile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[42px] min-w-0 flex-col justify-center gap-0.5 rounded-[6px] bg-white px-[11px] py-2 dark:bg-white/[.06]">
      <span className={TEAM_CAPTION}>{label}</span>
      <span className="min-w-0 break-words text-[12px]">{children}</span>
    </div>
  );
}
