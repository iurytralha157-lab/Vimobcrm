"use client";

import type { KeyboardEvent, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { AppLayout } from "@/components/shared/layout/AppLayout";
import { cn } from "@/lib/utils";

import styles from "./property-form-fields.module.css";

/*
 * Same values as the pieces of Configurações › Site (site/editor/site-editor-ui).
 * They are repeated here because one feature may not import another feature's internals.
 */
const SI = "flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[rgba(255,69,41,.5)] font-normal text-white";
export const PROPERTY_FORM_HELP = "m-0 text-[10px] text-[#666] dark:text-[var(--app-text-secondary)]";
const SS = PROPERTY_FORM_HELP;
export const PROPERTY_FORM_BUTTON =
  "inline-flex h-[34px] cursor-pointer items-center justify-center gap-[6px] whitespace-nowrap rounded-[6px] border-0 bg-[rgba(15,23,42,.06)] px-[13px] text-[12px] font-light text-[#151515] no-underline disabled:cursor-not-allowed dark:bg-white/[.08] dark:text-[var(--app-text-primary)]";
export const PROPERTY_FORM_PRIMARY_BUTTON = cn(PROPERTY_FORM_BUTTON, "bg-[#ff4529] font-normal text-white dark:bg-[#ff4529] dark:text-white");
export const PROPERTY_FORM_NOTE_BADGE =
  "inline-flex h-5 items-center whitespace-nowrap rounded-[6px] bg-[rgba(15,23,42,.06)] px-2 text-[10px] font-normal text-[#5c5c5c] dark:bg-white/[.08] dark:text-[var(--app-text-secondary)]";

export type PropertyFormPageTab = {
  value: string;
  label: string;
  description: string;
  icon: LucideIcon;
};

/**
 * The property form as a page, in the layout of Configurações › Site:
 * filling the page height: a slim top bar of its own (title and the save action) and, below it, a separate block
 * the side menu and the sections, each in its own block.
 */
export function PropertyFormPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <AppLayout title={title} disableMainScroll>
      <div
        className={cn(
          styles.page,
          "h-full min-h-0 pb-3 text-[12px] font-light leading-[normal] text-[#151515] antialiased dark:text-[var(--app-text-primary)]",
        )}
      >
        {children}
      </div>
    </AppLayout>
  );
}

export function PropertyFormHeader({ icon: Icon, title, subtitle, children }: {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-[8px] bg-white px-4 py-[10px] dark:bg-[var(--app-surface-solid)]">
      <div className="flex min-w-0 flex-[1_1_320px] items-center gap-3">
        <span className={SI} style={{ width: 34, height: 34 }}>
          <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h1 className="m-0 truncate text-[14px] font-normal">{title}</h1>
          {subtitle ? <p className={cn(SS, "truncate")}>{subtitle}</p> : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 max-[760px]:w-full">{children}</div>
    </header>
  );
}

export function PropertyFormBody({ tabs, activeTab, onTabChange, children }: {
  tabs: readonly PropertyFormPageTab[];
  activeTab: string;
  onTabChange: (value: string) => void;
  children: ReactNode;
}) {
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = tabs.length - 1;
    const next =
      event.key === "ArrowDown" || event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
        : event.key === "ArrowUp" || event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
          : event.key === "Home" ? 0
            : event.key === "End" ? last
              : -1;
    if (next < 0) return;
    event.preventDefault();
    onTabChange(tabs[next].value);
    document.getElementById(`property-tab-${tabs[next].value}`)?.focus();
  };

  return (
    <div className="flex min-h-0 flex-1 gap-3 max-[760px]:flex-col">
      <nav data-tour="property-form-tabs" aria-label="Seções do imóvel" className="app-scrollbar max-h-full w-[220px] shrink-0 self-start overflow-y-auto rounded-[8px] bg-white p-2 dark:bg-[var(--app-surface-solid)] max-[760px]:w-full max-[760px]:p-1">
        {/* Narrow: one bar of icons; only the open section shows its name. */}
        <div
          role="tablist"
          aria-orientation="vertical"
          className="flex flex-col gap-[2px] max-[760px]:flex-row max-[760px]:overflow-x-auto max-[760px]:rounded-[8px] max-[760px]:bg-[#f4f5f6] max-[760px]:p-[3px] max-[760px]:[scrollbar-width:none] max-[760px]:[&::-webkit-scrollbar]:hidden max-[760px]:dark:bg-white/[.04]"
        >
          {tabs.map((tab, index) => {
            const on = tab.value === activeTab;
            const Icon = tab.icon;
            return (
              <button
                key={tab.value}
                id={`property-tab-${tab.value}`}
                data-tour={`property-tab-${tab.value}`}
                type="button"
                role="tab"
                aria-selected={on}
                aria-label={tab.label}
                title={tab.label}
                aria-controls={`property-panel-${tab.value}`}
                tabIndex={on ? 0 : -1}
                onClick={() => onTabChange(tab.value)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-[10px] rounded-[8px] border-0 bg-transparent px-[10px] py-[9px] text-left text-[#454545] dark:text-[var(--app-text-secondary)] max-[760px]:w-auto max-[760px]:shrink-0 max-[760px]:rounded-[6px] max-[760px]:px-[6px] max-[760px]:py-[5px]",
                  on && "bg-[#f4f5f6] text-[#151515] dark:bg-white/[.06] dark:text-[var(--app-text-primary)] max-[760px]:bg-white max-[760px]:pr-[10px] max-[760px]:dark:bg-white/[.12]",
                )}
              >
                <span className={cn(SI, "h-[26px] w-[26px]", !on && "bg-[rgba(15,23,42,.18)] dark:bg-white/15")}>
                  <Icon size={14} strokeWidth={1.6} aria-hidden="true" />
                </span>
                <span className={cn("min-w-0 flex-1", !on && "max-[760px]:hidden")}>
                  <span className="block whitespace-nowrap text-[12px]">{tab.label}</span>
                  <span className={cn(SS, "block truncate max-[760px]:hidden")}>{tab.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Content block: fills the page height and scrolls inside. */}
      <div className="app-scrollbar @container flex min-h-0 min-w-0 flex-1 flex-wrap content-start items-start gap-5 overflow-y-auto rounded-[8px] bg-white p-5 dark:bg-[var(--app-surface-solid)] max-[760px]:p-3">
      <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-[14px]">{children}</div>

      </div>
    </div>
  );
}
