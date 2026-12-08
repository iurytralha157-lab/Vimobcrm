"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Rótulo pequeno em cima de cada campo da busca. */
export function SearchLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-[11px] font-light text-[var(--app-text-secondary)]">
      {children}
    </label>
  );
}

/** Pílula de liga/desliga (tipo de imóvel, "precisa ter"). */
export function SearchChip({
  active,
  onClick,
  children,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-[6px] bg-[var(--app-surface-soft)] px-2 text-[11px] font-light text-[var(--app-text-secondary)] transition-colors hover:text-[var(--app-text-primary)] max-md:h-9 max-md:text-[12px]",
        active && "bg-primary/10 font-normal text-primary hover:text-primary",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

export const SEARCH_INPUT_CLASS =
  "h-9 min-w-0 rounded-[6px] border-0 bg-[var(--app-surface-soft)] py-0 text-[12px] font-light shadow-none focus-visible:ring-1 focus-visible:ring-primary/30 focus-visible:ring-offset-0 max-md:h-10 max-md:text-base";
