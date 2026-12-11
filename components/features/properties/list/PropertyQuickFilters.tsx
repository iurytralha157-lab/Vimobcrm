"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { FILTER_UI } from "@/config/filter-ui";
import type { PropertyFilters } from "@/hooks/use-properties";
import { cn } from "@/lib/utils";

import { ALL_FILTER_VALUE } from "@/components/features/properties/list/PropertyFiltersPanel";
import type { PropertyCatalogPreset } from "@/components/features/properties/list/property-catalog-presets";

const CATEGORY_LABELS: Record<string, string> = {
  ready: "Prontos",
  launch: "Lançamentos",
  third_party: "Terceiros",
};

const MODALITY_LABELS: Record<string, string> = {
  Venda: "Venda",
  Aluguel: "Locação",
  rental_catalog: "Locação e temporada",
  "Venda e Aluguel": "Venda e locação",
  Temporada: "Temporada",
  "Lançamento": "Lançamento",
};

const CONTENT_CLASS =
  "app-header-popover z-[130] rounded-[8px] border-0 p-1 [&_[role=option]]:rounded-[6px] [&_[role=option]]:text-[12px] [&_[role=option]]:font-light";

function QuickFilter({ label, value, valueLabel, onChange, children }: {
  label: string;
  value: string | undefined;
  valueLabel: string | undefined;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const active = Boolean(value);
  return (
    <Select value={value || ALL_FILTER_VALUE} onValueChange={onChange}>
      <SelectTrigger
        aria-label={active ? `${label}: ${valueLabel}` : label}
        className={cn(
          FILTER_UI.trigger,
          "h-8 w-auto min-w-[124px] 2xl:min-w-[150px] shrink-0 justify-between gap-3 px-3 !text-[11px] [&>svg]:hidden",
          active && "bg-primary/50 !text-white hover:bg-primary hover:!text-white",
        )}
      >
        <span className="max-w-[180px] truncate">{active ? valueLabel : label}</span>
        <ChevronDown className="!block opacity-60" aria-hidden="true" />
      </SelectTrigger>
      <SelectContent className={CONTENT_CLASS}>{children}</SelectContent>
    </Select>
  );
}

/** The three filters people reach for most, beside the Filtros button. They share state with the full panel. */
export function PropertyQuickFilters({ preset, filters, propertyTypes, updateFilter }: {
  preset: PropertyCatalogPreset;
  filters: PropertyFilters;
  propertyTypes: string[];
  updateFilter: (field: keyof PropertyFilters, value: string) => void;
}) {
  const showModality = preset !== "rentals" && preset !== "launches";
  return (
    <div className="hidden min-w-0 items-center gap-2 lg:flex">
      {preset === "all" && (
        <QuickFilter
          label="Categoria"
          value={filters.portfolio_type}
          valueLabel={filters.portfolio_type ? CATEGORY_LABELS[filters.portfolio_type] : undefined}
          onChange={(value) => updateFilter("portfolio_type", value)}
        >
          <SelectItem value={ALL_FILTER_VALUE}>Todas as categorias</SelectItem>
          {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
            <SelectItem key={value} value={value}>{label}</SelectItem>
          ))}
        </QuickFilter>
      )}
      {showModality && (
        <QuickFilter
          label="Modalidade"
          value={filters.tipo_de_negocio}
          valueLabel={filters.tipo_de_negocio ? MODALITY_LABELS[filters.tipo_de_negocio] ?? filters.tipo_de_negocio : undefined}
          onChange={(value) => updateFilter("tipo_de_negocio", value)}
        >
          <SelectItem value={ALL_FILTER_VALUE}>Todas as modalidades</SelectItem>
          {Object.entries(MODALITY_LABELS)
            .filter(([value]) => preset !== "ready" || value !== "Lançamento")
            .map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
        </QuickFilter>
      )}
      <QuickFilter
        label="Tipo"
        value={filters.tipo_de_imovel}
        valueLabel={filters.tipo_de_imovel}
        onChange={(value) => updateFilter("tipo_de_imovel", value)}
      >
        <SelectItem value={ALL_FILTER_VALUE}>Todos os tipos</SelectItem>
        {propertyTypes.map((type) => <SelectItem key={type} value={type}>{type}</SelectItem>)}
      </QuickFilter>
    </div>
  );
}
