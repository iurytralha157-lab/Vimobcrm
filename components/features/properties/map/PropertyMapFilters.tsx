"use client";

import type { PropertyFilters } from "@/hooks/use-properties";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const ALL = "__all__";
const CONTROL_CLASS = "h-9 w-full rounded-[6px] border-0 bg-[var(--app-surface-soft)] px-3 text-[12px] font-light shadow-none";

const PORTFOLIO_OPTIONS = [
  { value: "ready", label: "Imóveis prontos" },
  { value: "launch", label: "Lançamentos" },
  { value: "third_party", label: "Imóveis de terceiros" },
] as const;
const DEAL_OPTIONS = [
  { value: "Venda", label: "Venda" },
  { value: "Aluguel", label: "Locação" },
  { value: "Venda e Aluguel", label: "Venda e locação" },
  { value: "Temporada", label: "Temporada" },
] as const;
const STATUS_OPTIONS = [
  { value: "ativo", label: "Disponível" },
  { value: "reservado", label: "Reservado" },
  { value: "vendido", label: "Vendido" },
  { value: "alugado", label: "Alugado" },
  { value: "inativo", label: "Inativo" },
] as const;
const BEDROOM_OPTIONS = [1, 2, 3, 4, 5].map((count) => ({ value: String(count), label: `${count}+` }));

function MapFilterSelect<Value extends string>({ label, all, value, options, onChange }: {
  label: string;
  all: string;
  value: Value | undefined;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value | undefined) => void;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <span className="text-[11px] font-normal text-[var(--app-text-secondary)]">{label}</span>
      <Select value={value ?? ALL} onValueChange={(next) => onChange(options.find((option) => option.value === next)?.value)}>
        <SelectTrigger aria-label={label} className={CONTROL_CLASS}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{all}</SelectItem>
          {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

export function PropertyMapFilters({ filters, propertyTypes, numericError, onChange, onClose }: {
  filters: PropertyFilters;
  propertyTypes: string[];
  numericError?: string;
  onChange: (filters: PropertyFilters) => void;
  onClose: () => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-3 px-4 py-3 pr-12">
        <h2 className="flex-1 text-[14px] font-normal">Filtros</h2>
        {Object.values(filters).some(Boolean) && (
          <Button type="button" variant="ghost" size="sm" className="h-8 rounded-[6px] px-3 text-[12px] font-light" onClick={() => onChange({})}>
            Limpar
          </Button>
        )}
      </div>

      <div className="app-scrollbar grid min-h-0 flex-1 auto-rows-min gap-3 overflow-y-auto px-4 pb-4">
        <MapFilterSelect label="Carteira" all="Todos os imóveis" value={filters.portfolio_type} options={PORTFOLIO_OPTIONS} onChange={(portfolio_type) => onChange({ ...filters, portfolio_type })} />
        <MapFilterSelect label="Modalidade" all="Todas as modalidades" value={filters.tipo_de_negocio} options={DEAL_OPTIONS} onChange={(tipo_de_negocio) => onChange({ ...filters, tipo_de_negocio })} />
        <MapFilterSelect label="Status comercial" all="Todos os status" value={filters.status} options={STATUS_OPTIONS} onChange={(status) => onChange({ ...filters, status })} />
        <MapFilterSelect label="Tipo de imóvel" all="Todos os tipos" value={filters.tipo_de_imovel} options={propertyTypes.map((type) => ({ value: type, label: type }))} onChange={(tipo_de_imovel) => onChange({ ...filters, tipo_de_imovel })} />
        <div className="grid grid-cols-2 gap-2">
          <MapFilterSelect label="Quartos" all="Todos" value={filters.quartos_min} options={BEDROOM_OPTIONS} onChange={(quartos_min) => onChange({ ...filters, quartos_min })} />
          <label className="space-y-1 text-[11px] font-normal text-[var(--app-text-secondary)]">
            Valor máximo
            <Input
              className={CONTROL_CLASS}
              inputMode="decimal"
              placeholder="Qualquer valor"
              value={filters.valor_max ?? ""}
              aria-invalid={Boolean(numericError)}
              aria-describedby={numericError ? "map-filter-error" : undefined}
              onChange={(event) => onChange({ ...filters, valor_max: event.target.value || undefined })}
            />
          </label>
        </div>
        {numericError ? <p id="map-filter-error" role="alert" className="text-[12px] text-destructive">{numericError}</p> : null}
      </div>

      <div className="shrink-0 px-4 pb-4">
        <Button type="button" className="h-9 w-full rounded-[6px] text-[12px] font-normal" onClick={onClose} disabled={Boolean(numericError)}>
          Ver imóveis
        </Button>
      </div>
    </div>
  );
}
