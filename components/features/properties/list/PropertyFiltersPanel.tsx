"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { SearchableFilterSelect } from "@/components/shared/SearchableFilterSelect";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { FILTER_UI } from "@/config/filter-ui";
import type { PropertyFilters } from "@/hooks/use-properties";
import type { PropertyCity, PropertyCondominium, PropertyNeighborhood } from "@/hooks/use-property-locations";
import type { User } from "@/hooks/use-users";
import { cn } from "@/lib/utils";
import { getUserFilterLabel } from "@/lib/user-display";

import { PropertyOwnerCombobox } from "@/components/features/properties/PropertyOwnerCombobox";
import { PROPERTY_FILTER_LAYER } from "@/components/features/properties/list/PropertyFilterSidebar";
import type { PropertyCatalogPreset } from "@/components/features/properties/list/property-catalog-presets";

export const ALL_FILTER_VALUE = "__all__";

/** Same control and option list as the shared filter sidebar (Pipeline, Contatos, Dashboard). */
const CONTROL_CLASS = FILTER_UI.control;
const SELECT_CONTENT_CLASS =
  "app-header-popover z-[130] rounded-[8px] border-0 p-1 [&_[role=option]]:rounded-[6px] [&_[role=option]]:text-[12px] [&_[role=option]]:font-light";
const COUNT_OPTIONS = ["1", "2", "3", "4", "5"];

type FilterKey = keyof PropertyFilters;
type UpdateFilter = (field: FilterKey, value: string) => void;

function FilterSelect({
  value,
  placeholder,
  label,
  ariaLabel,
  onValueChange,
  children,
}: {
  value: string | undefined;
  placeholder: boolean;
  label: string;
  ariaLabel?: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <Select value={value || ALL_FILTER_VALUE} onValueChange={onValueChange}>
      <SelectTrigger
        aria-label={ariaLabel ?? label}
        data-filter-active={!placeholder}
        className={cn(CONTROL_CLASS, "justify-between gap-2", !placeholder && "text-primary")}
      >
        <span className="truncate">{label}</span>
      </SelectTrigger>
      <SelectContent data-filter-layer={PROPERTY_FILTER_LAYER} className={SELECT_CONTENT_CLASS}>{children}</SelectContent>
    </Select>
  );
}

function BooleanFilter({
  field,
  filters,
  updateFilter,
  placeholder,
  yes,
  no,
}: {
  field: FilterKey;
  filters: PropertyFilters;
  updateFilter: UpdateFilter;
  placeholder: string;
  yes: string;
  no: string;
}) {
  const value = filters[field] as string | undefined;
  return (
    <FilterSelect
      value={value}
      placeholder={!value}
      label={value === "true" ? yes : value === "false" ? no : placeholder}
      ariaLabel={placeholder}
      onValueChange={(next) => updateFilter(field, next)}
    >
      <SelectItem value={ALL_FILTER_VALUE}>Indiferente</SelectItem>
      <SelectItem value="true">{yes}</SelectItem>
      <SelectItem value="false">{no}</SelectItem>
    </FilterSelect>
  );
}

function MinimumFilter({
  field,
  label,
  filters,
  updateFilter,
}: {
  field: FilterKey;
  label: string;
  filters: PropertyFilters;
  updateFilter: UpdateFilter;
}) {
  const value = filters[field] as string | undefined;
  return (
    <FilterSelect
      value={value}
      placeholder={!value}
      label={value ? `${value}+` : label}
      ariaLabel={label}
      onValueChange={(next) => updateFilter(field, next)}
    >
      <SelectItem value={ALL_FILTER_VALUE}>Todos</SelectItem>
      {COUNT_OPTIONS.map((count) => <SelectItem key={count} value={count}>{count}+</SelectItem>)}
    </FilterSelect>
  );
}

function RangeInputs({
  minField,
  maxField,
  minLabel,
  maxLabel,
  minPlaceholder,
  maxPlaceholder,
  filters,
  errors,
  updateFilter,
}: {
  minField: FilterKey;
  maxField: FilterKey;
  minLabel: string;
  maxLabel: string;
  minPlaceholder: string;
  maxPlaceholder: string;
  filters: PropertyFilters;
  errors: Partial<Record<string, string>>;
  updateFilter: UpdateFilter;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {([[minField, minLabel, minPlaceholder], [maxField, maxLabel, maxPlaceholder]] as const).map(([field, label, placeholder]) => (
        <Input
          key={field}
          value={(filters[field] as string | undefined) || ""}
          aria-label={label}
          aria-invalid={Boolean(errors[field])}
          aria-describedby={errors[field] ? "property-filter-errors" : undefined}
          onChange={(event) => updateFilter(field, event.target.value)}
          inputMode="numeric"
          placeholder={placeholder}
          data-filter-active={Boolean(filters[field])}
          className={cn(CONTROL_CLASS, "font-light placeholder:font-light placeholder:text-[var(--app-text-primary)] md:!text-[12px]")}
        />
      ))}
    </div>
  );
}

function modalityLabel(value: string | undefined) {
  if (value === "rental_catalog") return "Locação e temporada";
  if (value === "Lançamento") return "Lançamento";
  if (value === "Aluguel") return "Locação";
  if (value === "Venda e Aluguel") return "Venda e locação";
  return value || "Modalidade";
}

const STATUS_LABELS: Record<string, string> = {
  available: "Disponível",
  reserved: "Reservado",
  sold: "Vendido",
  rented: "Alugado",
  inactive: "Inativo",
};

const PORTFOLIO_LABELS = {
  ready: "Prontos",
  launch: "Lançamentos",
  third_party: "Terceiros",
};

export function PropertyFiltersPanel({
  preset,
  filters,
  numericFilterErrors,
  statusFilterValue,
  siteVisibilityValue,
  propertyTypes,
  cities,
  selectedCityId,
  neighborhoods,
  selectedNeighborhoodId,
  hasSelectedCity,
  condominiums,
  users,
  updateFilter,
  updateCityFilter,
  updateNeighborhoodFilter,
  updateStatusFilter,
  updateSiteVisibilityFilter,
}: {
  preset: PropertyCatalogPreset;
  filters: PropertyFilters;
  numericFilterErrors: Partial<Record<string, string>>;
  statusFilterValue: string;
  siteVisibilityValue: string;
  propertyTypes: string[];
  cities: PropertyCity[];
  selectedCityId: string | null;
  neighborhoods: PropertyNeighborhood[];
  selectedNeighborhoodId: string | null;
  hasSelectedCity: boolean;
  condominiums: PropertyCondominium[];
  users: User[];
  updateFilter: UpdateFilter;
  updateCityFilter: (value: string) => void;
  updateNeighborhoodFilter: (value: string) => void;
  updateStatusFilter: (value: string) => void;
  updateSiteVisibilityFilter: (value: string) => void;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [ownerLabel, setOwnerLabel] = useState("");
  // Clearing the filters from the sidebar footer also drops the remembered owner name.
  const selectedOwnerLabel = filters.owner_id ? ownerLabel : "";
  const shared = { filters, updateFilter };

  return (
    <div className="space-y-2.5">
        {Object.keys(numericFilterErrors).length > 0 && (
          <div id="property-filter-errors" role="alert" className="rounded-[6px] bg-destructive/10 p-2 text-[12px] text-destructive">
            {Object.values(numericFilterErrors).map((message) => <p key={message}>{message}</p>)}
            <p>Corrija os valores para atualizar os resultados.</p>
          </div>
        )}
        <div className="grid grid-cols-1 gap-2.5">
          {preset === "all" && (
            <FilterSelect
              value={filters.portfolio_type}
              placeholder={!filters.portfolio_type}
              label={filters.portfolio_type ? PORTFOLIO_LABELS[filters.portfolio_type] : "Categoria da carteira"}
              ariaLabel="Categoria da carteira"
              onValueChange={(value) => updateFilter("portfolio_type", value)}
            >
              <SelectItem value={ALL_FILTER_VALUE}>Todos os imóveis</SelectItem>
              {Object.entries(PORTFOLIO_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>{label}</SelectItem>
              ))}
            </FilterSelect>
          )}
          <div data-tour="properties-filter-modality">
            <FilterSelect
              value={filters.tipo_de_negocio}
              placeholder={!filters.tipo_de_negocio}
              label={modalityLabel(filters.tipo_de_negocio)}
              ariaLabel="Modalidade"
              onValueChange={(value) => updateFilter("tipo_de_negocio", value)}
            >
              {preset === "rentals" ? (
                <>
                  <SelectItem value="rental_catalog">Locação e temporada</SelectItem>
                  <SelectItem value="Aluguel">Locação</SelectItem>
                  <SelectItem value="Temporada">Temporada</SelectItem>
                </>
              ) : preset === "launches" ? (
                <SelectItem value="Lançamento">Lançamento</SelectItem>
              ) : (
                <>
                  <SelectItem value={ALL_FILTER_VALUE}>Todas</SelectItem>
                  <SelectItem value="Venda">Venda</SelectItem>
                  <SelectItem value="Aluguel">Locação</SelectItem>
                  <SelectItem value="rental_catalog">Locação e temporada</SelectItem>
                  <SelectItem value="Venda e Aluguel">Venda e locação</SelectItem>
                  <SelectItem value="Temporada">Temporada</SelectItem>
                  {preset !== "ready" && <SelectItem value="Lançamento">Lançamento</SelectItem>}
                </>
              )}
            </FilterSelect>
          </div>

          <div data-tour="properties-filter-availability">
            <FilterSelect
              value={statusFilterValue}
              placeholder={statusFilterValue === ALL_FILTER_VALUE}
              label={STATUS_LABELS[statusFilterValue] ?? "Status comercial"}
              ariaLabel="Filtrar por status comercial"
              onValueChange={updateStatusFilter}
            >
              <SelectItem value={ALL_FILTER_VALUE}>Todos os status</SelectItem>
              {Object.entries(STATUS_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </FilterSelect>
          </div>

          <div data-tour="properties-filter-site-publication">
            <FilterSelect
              value={siteVisibilityValue}
              placeholder={siteVisibilityValue === ALL_FILTER_VALUE}
              label={siteVisibilityValue === "published" ? "No site" : siteVisibilityValue === "unpublished" ? "Fora do site" : "Publicação no site"}
              ariaLabel="Filtrar por publicação no site"
              onValueChange={updateSiteVisibilityFilter}
            >
              <SelectItem value={ALL_FILTER_VALUE}>Todos</SelectItem>
              <SelectItem value="published">No site</SelectItem>
              <SelectItem value="unpublished">Fora do site</SelectItem>
            </FilterSelect>
          </div>

          <div data-tour="properties-filter-type">
            <SearchableFilterSelect value={filters.tipo_de_imovel || null} onChange={(value) => updateFilter("tipo_de_imovel", value || ALL_FILTER_VALUE)} options={propertyTypes.map((type) => ({ value: type, label: type }))} allLabel="Todos os tipos" ariaLabel="Tipo de imóvel" layerScope={PROPERTY_FILTER_LAYER} />
          </div>

          <div data-tour="properties-filter-location" className="grid grid-cols-2 gap-2">
            <SearchableFilterSelect value={selectedCityId} onChange={(value) => updateCityFilter(value || ALL_FILTER_VALUE)} options={cities.map((city) => ({ value: city.id, label: `${city.name}${city.uf ? ` (${city.uf})` : ""}` }))} allLabel="Todas as cidades" ariaLabel="Cidade" layerScope={PROPERTY_FILTER_LAYER} />
            <SearchableFilterSelect value={selectedNeighborhoodId} onChange={(value) => updateNeighborhoodFilter(value || ALL_FILTER_VALUE)} options={neighborhoods.map((item) => ({ value: item.id, label: hasSelectedCity ? item.name : [item.name, item.city?.name, item.city?.uf].filter(Boolean).join(", ") }))} allLabel="Todos os bairros" ariaLabel="Bairro" layerScope={PROPERTY_FILTER_LAYER} />
          </div>

          <div data-tour="properties-filter-responsible">
            <SearchableFilterSelect value={filters.responsavel_id || null} onChange={(value) => updateFilter("responsavel_id", value || ALL_FILTER_VALUE)} options={users.map((user) => ({ value: user.id, label: getUserFilterLabel(user) }))} allLabel="Todos os responsáveis" ariaLabel="Responsável" layerScope={PROPERTY_FILTER_LAYER} />
          </div>

          <div data-tour="properties-filter-value">
            <RangeInputs {...shared} errors={numericFilterErrors} minField="valor_min" maxField="valor_max" minLabel="Valor mínimo" maxLabel="Valor máximo" minPlaceholder="Valor mín." maxPlaceholder="Valor máx." />
          </div>
        </div>

        <button
          data-tour="properties-filter-more"
          type="button"
          onClick={() => setAdvancedOpen((open) => !open)}
          aria-expanded={advancedOpen}
          data-filter-active={false}
          className={cn(CONTROL_CLASS, "flex items-center justify-between")}
        >
          Mais filtros
          <ChevronDown className={cn("h-4 w-4 transition-transform", advancedOpen && "rotate-180")} aria-hidden="true" />
        </button>

        {advancedOpen && (
          <div data-tour="properties-filter-more-panel" className="space-y-2.5">
            <PropertyOwnerCombobox
              value={filters.owner_id}
              selectedLabel={selectedOwnerLabel || "Proprietário"}
              ariaLabel="Filtrar por proprietário"
              emptyLabel="Todos os proprietários"
              layerScope={PROPERTY_FILTER_LAYER}
              className={cn(CONTROL_CLASS, "h-9 px-2.5", filters.owner_id && "text-primary")}
              onSelect={(owner) => {
                setOwnerLabel(owner?.name || "");
                updateFilter("owner_id", owner?.id || ALL_FILTER_VALUE);
              }}
            />
            <SearchableFilterSelect value={filters.condominium_id || null} onChange={(value) => updateFilter("condominium_id", value || ALL_FILTER_VALUE)} options={condominiums.map((item) => ({ value: item.id, label: item.name }))} allLabel="Todos os condomínios" ariaLabel="Condomínio" layerScope={PROPERTY_FILTER_LAYER} />
            <FilterSelect value={filters.mobilia} placeholder={!filters.mobilia} label={filters.mobilia || "Mobília"} onValueChange={(value) => updateFilter("mobilia", value)}>
              <SelectItem value={ALL_FILTER_VALUE}>Todas</SelectItem>
              <SelectItem value="Mobiliado">Mobiliado</SelectItem>
              <SelectItem value="Semi-mobiliado">Semi-mobiliado</SelectItem>
              <SelectItem value="Sem mobília">Sem mobília</SelectItem>
            </FilterSelect>
            <div className="grid grid-cols-2 gap-2">
              <MinimumFilter {...shared} field="quartos_min" label="Quartos" />
              <MinimumFilter {...shared} field="suites_min" label="Suítes" />
              <MinimumFilter {...shared} field="banheiros_min" label="Banheiros" />
              <MinimumFilter {...shared} field="vagas_min" label="Vagas" />
            </div>
            <RangeInputs {...shared} errors={numericFilterErrors} minField="area_util_min" maxField="area_util_max" minLabel="Área útil mínima" maxLabel="Área útil máxima" minPlaceholder="Área útil mín." maxPlaceholder="Área útil máx." />
            <RangeInputs {...shared} errors={numericFilterErrors} minField="area_total_min" maxField="area_total_max" minLabel="Área total mínima" maxLabel="Área total máxima" minPlaceholder="Área total mín." maxPlaceholder="Área total máx." />
            <BooleanFilter {...shared} field="aceita_financiamento" placeholder="Financiamento" yes="Aceita financiamento" no="Não aceita financiamento" />
            <BooleanFilter {...shared} field="aceita_permuta" placeholder="Permuta" yes="Aceita permuta" no="Não aceita permuta" />
            <BooleanFilter {...shared} field="exclusividade" placeholder="Exclusividade" yes="Com exclusividade" no="Sem exclusividade" />
            <BooleanFilter {...shared} field="placa_no_local" placeholder="Placa no local" yes="Com placa" no="Sem placa" />
            <BooleanFilter {...shared} field="destaque" placeholder="Destaque" yes="Em destaque" no="Sem destaque" />
          </div>
        )}

    </div>
  );
}
