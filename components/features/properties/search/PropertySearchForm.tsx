"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { SearchableFilterSelect } from "@/components/shared/SearchableFilterSelect";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePropertyCities, usePropertyNeighborhoods } from "@/hooks/use-property-locations";
import {
  MAX_SEARCH_NEIGHBORHOODS,
  normalizeSearchText,
  type PropertyDeal,
  type PropertyNeed,
  type PropertySearchCatalog,
  type PropertySearchCriteria,
} from "@/lib/properties/property-match";
import { SEARCH_INPUT_CLASS, SearchChip, SearchLabel } from "@/components/features/properties/search/search-ui";

const COMMON_TYPES = ["Apartamento", "Casa", "Casa de condomínio", "Cobertura", "Kitnet", "Terreno", "Comercial"];
const NEEDS: { value: PropertyNeed; label: string }[] = [
  { value: "financiamento", label: "Aceita financiamento" },
  { value: "permuta", label: "Aceita permuta" },
  { value: "mobiliado", label: "Mobiliado" },
];
const CATALOGS: { value: PropertySearchCatalog; label: string; deal?: PropertyDeal }[] = [
  { value: "ready", label: "Prontos" },
  { value: "launches", label: "Lançamentos", deal: "venda" },
  { value: "rentals", label: "Aluguel e temporada", deal: "locacao" },
  { value: "third_party", label: "Terceiros" },
];
const ALL = "all";
const COUNT_OPTIONS = [1, 2, 3, 4];

const money = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

function parseAmount(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 12);
  return digits ? Number(digits) : null;
}

function toggle<T>(list: T[], value: T) {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function NeighborhoodField({
  value,
  city,
  onChange,
}: {
  value: string[];
  city: string | null;
  onChange: (value: string[]) => void;
}) {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const { data: neighborhoods = [] } = usePropertyNeighborhoods();
  const chosen = new Set(value.map(normalizeSearchText));
  const typed = normalizeSearchText(text);
  const sameCity = (name?: string | null) => !city || normalizeSearchText(name) === normalizeSearchText(city);
  const suggestions = [...new Map(neighborhoods
    .filter((item) => sameCity(item.city?.name) && !chosen.has(normalizeSearchText(item.name)))
    .filter((item) => !typed || normalizeSearchText(item.name).includes(typed))
    .map((item) => [normalizeSearchText(item.name), item.name])).values()]
    .slice(0, typed ? 6 : 4);
  const full = value.length >= MAX_SEARCH_NEIGHBORHOODS;
  const add = (name: string) => {
    const clean = name.trim();
    if (!clean || full || chosen.has(normalizeSearchText(clean))) return;
    onChange([...value, clean]);
    setText("");
  };

  return (
    <div onFocus={() => setFocused(true)} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
    }}>
      <SearchLabel htmlFor="property-search-neighborhood">Bairros</SearchLabel>
      <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-[6px] bg-[var(--app-surface-soft)] p-1 max-md:min-h-10">
        {value.map((name) => (
          <span key={name} className="inline-flex h-7 items-center gap-1 rounded-[6px] bg-primary/10 pl-2 pr-1 text-[12px] font-normal text-primary max-md:h-8 max-md:text-[13px]">
            {name}
            <button type="button" aria-label={`Tirar ${name}`} onClick={() => onChange(value.filter((item) => item !== name))} className="flex h-5 w-5 items-center justify-center rounded-[4px] hover:bg-primary/10">
              <X strokeWidth={1.5} className="h-3 w-3" />
            </button>
          </span>
        ))}
        {!full ? (
          <input
            id="property-search-neighborhood"
            value={text}
            maxLength={80}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add(suggestions[0] ?? text);
              }
              if (event.key === "Backspace" && !text && value.length > 0) onChange(value.slice(0, -1));
            }}
            placeholder={value.length ? "+ bairro" : "Qualquer bairro"}
            className="h-7 min-w-[90px] flex-1 bg-transparent px-1.5 text-[12px] font-light outline-none placeholder:text-[var(--app-text-tertiary)] max-md:text-base"
          />
        ) : null}
      </div>
      {suggestions.length > 0 && (focused || value.length > 0) && !full ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {suggestions.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => add(name)}
              className="inline-flex h-6 items-center gap-1 rounded-[6px] bg-[var(--app-surface-soft)] px-2 text-[11px] font-light text-[var(--app-text-secondary)] hover:text-primary max-md:h-8"
            >
              <Plus strokeWidth={1.5} className="h-3 w-3" /> {name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function MoneyInput({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) {
  return (
    <Input
      inputMode="numeric"
      aria-label={label}
      value={value ? money.format(value) : ""}
      placeholder={label}
      onChange={(event) => onChange(parseAmount(event.target.value))}
      className={SEARCH_INPUT_CLASS}
    />
  );
}

function CountSelect({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) {
  const options = value && value > 4 ? [...COUNT_OPTIONS, value] : COUNT_OPTIONS;
  return (
    <Select value={value ? String(value) : ALL} onValueChange={(next) => onChange(next === ALL ? null : Number(next))}>
      <SelectTrigger aria-label={label} className={SEARCH_INPUT_CLASS}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>Qualquer</SelectItem>
        {options.map((count) => <SelectItem key={count} value={String(count)}>{count}+</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function PropertySearchForm({
  criteria,
  onChange,
}: {
  criteria: PropertySearchCriteria;
  onChange: (criteria: PropertySearchCriteria) => void;
}) {
  const set = (patch: Partial<PropertySearchCriteria>) => onChange({ ...criteria, ...patch });
  const { data: cities = [] } = usePropertyCities();
  const cityOptions = [...new Set([...cities.map(({ name }) => name), ...(criteria.city ? [criteria.city] : [])])];
  const typeOptions = [...new Set([...COMMON_TYPES, ...criteria.types])];
  const selectedCatalog = CATALOGS.find(({ value }) => value === criteria.catalog);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 items-end gap-2">
        <div className="min-w-0">
          <SearchLabel htmlFor="property-search-catalog">Carteira</SearchLabel>
          <Select value={criteria.catalog ?? ALL} onValueChange={(next) => {
            const catalog = CATALOGS.find(({ value }) => value === next);
            const deal = catalog?.deal ?? (selectedCatalog?.deal ? null : criteria.deal);
            set({ catalog: catalog?.value, deal, ...(deal !== criteria.deal && { priceMin: null, priceMax: null }) });
          }}>
            <SelectTrigger id="property-search-catalog" className={SEARCH_INPUT_CLASS}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas</SelectItem>
              {CATALOGS.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {!selectedCatalog?.deal && (
          <div className="min-w-0">
            <SearchLabel htmlFor="property-search-deal">Modalidade</SearchLabel>
            <Select value={criteria.deal ?? ALL} onValueChange={(next) => set({ deal: next === ALL ? null : next === "locacao" ? "locacao" : "venda", priceMin: null, priceMax: null })}>
              <SelectTrigger id="property-search-deal" className={SEARCH_INPUT_CLASS}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Todas</SelectItem>
                <SelectItem value="venda">Comprar</SelectItem>
                <SelectItem value="locacao">Alugar</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <SearchableFilterSelect
          allLabel="Todas as cidades"
          ariaLabel="Cidade"
          value={criteria.city}
          options={cityOptions.map((city) => ({ value: city, label: city }))}
          onChange={(city) => set({ city, neighborhoods: [] })}
          className={SEARCH_INPUT_CLASS}
        />
        <NeighborhoodField value={criteria.neighborhoods} city={criteria.city} onChange={(neighborhoods) => set({ neighborhoods })} />
      </div>

      <div>
        <SearchLabel>Tipo de imóvel</SearchLabel>
        <div className="flex flex-wrap gap-1">
          {typeOptions.map((type) => (
            <SearchChip key={type} active={criteria.types.includes(type)} onClick={() => set({ types: toggle(criteria.types, type) })}>{type}</SearchChip>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <SearchLabel>Quartos</SearchLabel>
          <CountSelect label="Quartos" value={criteria.bedroomsMin} onChange={(bedroomsMin) => set({ bedroomsMin })} />
        </div>
        <div>
          <SearchLabel>Vagas</SearchLabel>
          <CountSelect label="Vagas" value={criteria.parkingMin} onChange={(parkingMin) => set({ parkingMin })} />
        </div>
      </div>

      <div>
        <SearchLabel>{criteria.deal === "locacao" ? "Valor do aluguel" : criteria.deal === "venda" ? "Valor de venda" : "Valor"} (R$)</SearchLabel>
        <div className="grid grid-cols-2 gap-2">
          <MoneyInput label="Valor mínimo" value={criteria.priceMin} onChange={(priceMin) => set({ priceMin })} />
          <MoneyInput label="Valor máximo" value={criteria.priceMax} onChange={(priceMax) => set({ priceMax })} />
        </div>
      </div>

      <div>
        <SearchLabel htmlFor="property-search-area">Área útil mínima (m²)</SearchLabel>
        <Input
          id="property-search-area"
          inputMode="numeric"
          value={criteria.areaMin ?? ""}
          placeholder="Qualquer"
          onChange={(event) => set({ areaMin: parseAmount(event.target.value) })}
          className={SEARCH_INPUT_CLASS}
        />
      </div>

      <div>
        <SearchLabel>Características</SearchLabel>
        <div className="flex flex-wrap gap-1">
          {NEEDS.map((need) => (
            <SearchChip key={need.value} active={criteria.needs.includes(need.value)} onClick={() => set({ needs: toggle(criteria.needs, need.value) })}>{need.label}</SearchChip>
          ))}
        </div>
      </div>
    </div>
  );
}
