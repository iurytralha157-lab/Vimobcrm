"use client";

import type { ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";

import { FilterSidebar } from "@/components/shared/filters/FilterSidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FILTER_UI } from "@/config/filter-ui";
import { cn } from "@/lib/utils";

/** Nested selects and popovers carry this layer so picking an option never closes the sidebar. */
export const PROPERTY_FILTER_LAYER = "sidebar-properties";

/** The catalog filters in the same sidebar as Pipeline, Contatos and Dashboard. */
export function PropertyFilterSidebar({
  open,
  onOpenChange,
  activeCount,
  isMobile,
  onClear,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeCount: number;
  isMobile: boolean;
  onClear: () => void;
  children: ReactNode;
}) {
  const hasActiveFilters = activeCount > 0;
  const trigger = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-tour="properties-filter-button"
      aria-expanded={open}
      aria-label={`${open ? "Fechar" : "Abrir"} filtros avançados${hasActiveFilters ? `, ${activeCount} filtros aplicados` : ""}`}
      className={cn(
        FILTER_UI.trigger,
        "shrink-0",
        hasActiveFilters && "bg-primary/50 !text-white hover:bg-primary hover:!text-white",
      )}
    >
      <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
      Filtros
      {hasActiveFilters && (
        <Badge variant="default" className="ml-1 flex h-4 min-w-[16px] items-center justify-center bg-primary px-1 text-[9px]">
          {activeCount}
        </Badge>
      )}
    </Button>
  );

  return (
    <FilterSidebar
      open={open}
      onOpenChange={onOpenChange}
      onRequestClose={() => {
        onOpenChange(false);
        return true;
      }}
      trigger={trigger}
      layerScope={PROPERTY_FILTER_LAYER}
      title="Filtros"
      tourPrefix="properties"
      isMobile={isMobile}
      count={activeCount}
      hasActiveFilters={hasActiveFilters}
      onClear={onClear}
      onOpenAutoFocus={(event) => event.preventDefault()}
    >
      {children}
    </FilterSidebar>
  );
}
