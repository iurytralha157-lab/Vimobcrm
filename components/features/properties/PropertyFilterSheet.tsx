"use client";

import type { ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

type PropertyFilterSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeCount?: number;
  tourTarget?: string;
  children: ReactNode;
};

export function PropertyFilterSheet({ open, onOpenChange, activeCount = 0, tourTarget, children }: PropertyFilterSheetProps) {
  const isMobile = useIsMobile();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <Button
          data-tour={tourTarget}
          type="button"
          variant="ghost"
          className="h-8 shrink-0 gap-1.5 rounded-[6px] border-0 bg-[var(--app-surface-soft)] px-2.5 text-[10px] font-light text-[var(--app-text-secondary)] shadow-none transition-colors hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text-primary)] focus-visible:ring-1 focus-visible:ring-primary/30 [&_svg]:size-3.5"
        >
          <SlidersHorizontal aria-hidden="true" />
          {activeCount > 0 ? `Filtros (${activeCount})` : "Filtros"}
        </Button>
      </SheetTrigger>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        aria-describedby={undefined}
        className={cn(
          "overflow-hidden border-0 bg-[var(--app-surface-solid)] p-0 shadow-none",
          isMobile ? "h-[92dvh] rounded-t-[8px]" : "w-[380px] rounded-l-[8px] sm:max-w-[380px]",
        )}
      >
        <SheetTitle className="sr-only">Filtros dos imóveis</SheetTitle>
        {children}
      </SheetContent>
    </Sheet>
  );
}
