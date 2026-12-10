import { Minus, Plus } from 'lucide-react';
import { SearchableFilterSelect } from '@/components/shared/SearchableFilterSelect';
import { usePropertyCities, usePropertyNeighborhoods } from '@/hooks/use-property-locations';
import { usePropertyTypes } from '@/hooks/use-property-types';
import type { LeadSearchCriteria } from '@/lib/api/lead-search-criteria';
import { searchTextEquals } from '@/lib/search-text';

type LeadSearchCriteriaFieldsProps = {
  criteria: LeadSearchCriteria;
  onChange: (patch: Partial<LeadSearchCriteria>) => void;
  disabled: boolean;
  /** Without access to the property catalog the lists stay closed; the counts and the value still work. */
  canSearch: boolean;
};

const ROW = 'flex h-[34px] max-md:h-11 min-w-0 items-center justify-between gap-2 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5';
const ROW_LABEL = 'shrink-0 text-xs font-light text-[var(--app-text-secondary)]';
const STEP = 'flex h-6 w-6 items-center justify-center rounded-[6px] bg-[var(--app-surface-soft)] text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)] disabled:opacity-35';
/** A value that came with the lead but is not in the catalog still has to show as chosen. */
const CURRENT = 'current-value';

function Count({ label, value, onChange, disabled }: { label: string; value: number; onChange: (value: number) => void; disabled: boolean }) {
  return (
    <div className={ROW}>
      <span className={ROW_LABEL}>{label}</span>
      <span className="flex items-center gap-1.5">
        <button type="button" aria-label={`Menos ${label.toLowerCase()}`} disabled={disabled || value <= 0} onClick={() => onChange(value - 1)} className={STEP}>
          <Minus strokeWidth={1.5} className="size-3.5" />
        </button>
        <span className="w-6 text-center text-xs font-normal tabular-nums">{value > 0 ? `${value}+` : '0'}</span>
        <button type="button" aria-label={`Mais ${label.toLowerCase()}`} disabled={disabled || value >= 9} onClick={() => onChange(value + 1)} className={STEP}>
          <Plus strokeWidth={1.5} className="size-3.5" />
        </button>
      </span>
    </div>
  );
}

/** What the lead is looking for, with the same fields the card shows in "O que procura". Saved with the lead. */
export function LeadSearchCriteriaFields({ criteria, onChange, disabled, canSearch }: LeadSearchCriteriaFieldsProps) {
  const citiesQuery = usePropertyCities({ enabled: canSearch });
  const neighborhoodsQuery = usePropertyNeighborhoods(undefined, { enabled: canSearch });
  const typesQuery = usePropertyTypes({ enabled: canSearch });

  const cities = canSearch ? (citiesQuery.data ?? []).filter((option) => option.is_active) : [];
  const city = cities.find((option) => searchTextEquals(option.name, criteria.cidade));
  const neighborhoods = canSearch ? (neighborhoodsQuery.data ?? []).filter((option) => option.is_active && (!city || option.city_id === city.id)) : [];
  const neighborhood = neighborhoods.find((option) => searchTextEquals(option.name, criteria.bairro));
  const types = canSearch ? typesQuery.data ?? [] : [];
  const type = types.find((option) => searchTextEquals(option, criteria.tipo)) ?? (criteria.tipo || null);
  const withCurrent = (options: Array<{ value: string; label: string }>, current: string, matched: boolean) =>
    (current && !matched ? [...options, { value: CURRENT, label: current }] : options);

  const selectors = [
    {
      label: 'Tipo de imóvel', all: 'Qualquer tipo', query: typesQuery, value: type,
      options: [...new Set([...types, ...(type ? [type] : [])])].map((option) => ({ value: option, label: option })),
      onChange: (value: string | null) => onChange({ tipo: value ?? '' }),
    },
    {
      label: 'Cidade', all: 'Qualquer cidade', query: citiesQuery, value: city?.id ?? (criteria.cidade ? CURRENT : null),
      options: withCurrent(cities.map(({ id, name, uf }) => ({ value: id, label: uf ? `${name} - ${uf}` : name })), criteria.cidade, Boolean(city)),
      onChange: (value: string | null) => {
        if (value === CURRENT) return;
        const next = cities.find((option) => option.id === value);
        // Another city makes the chosen neighborhood meaningless.
        onChange({ cidade: next?.name ?? '', ...(next?.id === city?.id ? {} : { bairro: '' }) });
      },
    },
    {
      label: 'Bairro', all: 'Qualquer bairro', query: neighborhoodsQuery, value: neighborhood?.id ?? (criteria.bairro ? CURRENT : null),
      options: withCurrent(neighborhoods.map(({ id, name, city: parent }) => ({
        value: id, label: [name, !city && parent ? [parent.name, parent.uf].filter(Boolean).join(' - ') : ''].filter(Boolean).join(' · '),
      })), criteria.bairro, Boolean(neighborhood)),
      onChange: (value: string | null) => {
        if (value === CURRENT) return;
        const next = neighborhoods.find((option) => option.id === value);
        const parent = next ? city ?? next.city ?? cities.find((option) => option.id === next.city_id) : undefined;
        onChange({ bairro: next?.name ?? '', ...(parent && !city ? { cidade: parent.name } : {}) });
      },
    },
  ];

  return (
    <div className="mb-2.5 space-y-1.5">
      <p className="text-[11px] font-light text-[var(--app-text-secondary)]">O que o cliente procura</p>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {selectors.map((selector) => (
          <div key={selector.label} className={ROW}>
            <span className={ROW_LABEL}>{selector.label}</span>
            <SearchableFilterSelect
              ariaLabel={selector.label}
              allLabel={selector.all}
              value={selector.value}
              options={selector.options}
              onChange={selector.onChange}
              disabled={disabled || !canSearch}
              loading={canSearch && selector.query.isLoading}
              error={canSearch && selector.query.isError}
              className="h-full flex-1 bg-transparent px-1 !text-[12px] [&>span]:justify-end"
              popupClassName="z-[165]"
              // Inside the dialog only a modal popover receives the mouse wheel; otherwise the list does not scroll.
              modal
            />
          </div>
        ))}
        <label className={ROW}>
          <span className={ROW_LABEL}>Valor até (R$)</span>
          <input
            value={criteria.valor_max ? criteria.valor_max.toLocaleString('pt-BR') : ''}
            inputMode="numeric"
            maxLength={14}
            placeholder="Qualquer"
            disabled={disabled}
            onChange={(event) => onChange({ valor_max: Number(event.target.value.replace(/\D/g, '').slice(0, 11)) || 0 })}
            className="h-full min-w-0 flex-1 bg-transparent text-right text-xs font-light outline-none placeholder:text-[var(--app-text-tertiary)]"
          />
        </label>
        <Count label="Quartos" value={criteria.quartos} disabled={disabled} onChange={(quartos) => onChange({ quartos })} />
        <Count label="Suítes" value={criteria.suites} disabled={disabled} onChange={(suites) => onChange({ suites })} />
        <Count label="Banheiros" value={criteria.banheiros} disabled={disabled} onChange={(banheiros) => onChange({ banheiros })} />
        <Count label="Vagas" value={criteria.vagas} disabled={disabled} onChange={(vagas) => onChange({ vagas })} />
      </div>
    </div>
  );
}
