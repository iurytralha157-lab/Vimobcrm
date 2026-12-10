'use client';

import { useState, type ReactNode } from 'react';
import NextImage from 'next/image';
import { Calendar, Home, Minus, Plus, Search } from 'lucide-react';
import { SearchableFilterSelect } from '@/components/shared/SearchableFilterSelect';
import { Button } from '@/components/ui/button';
import { usePropertyPickerSearch } from '@/hooks/properties';
import { usePropertyCities, usePropertyNeighborhoods } from '@/hooks/use-property-locations';
import { usePropertyTypes } from '@/hooks/use-property-types';
import { useLeadSearchCriteria, useSaveLeadSearchCriteria } from '@/hooks/leads/use-lead-search-criteria';
import { formatLocalizedBRLCurrency } from '@/lib/utils/formatting';
import { getSafePropertyImageSource } from '@/lib/property-media';
import { searchTextEquals } from '@/lib/search-text';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { getPropertyCatalogLocationId } from '@/lib/validation/property-filter-input';

/** The property fields the lead card shows; structurally compatible with the property picker records. */
export type LeadPropertyOption = {
  id: string;
  code?: string | null;
  title?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  preco?: number | null;
  imagem_principal?: string | null;
  tipo_de_imovel?: string | null;
  tipo_de_negocio?: string | null;
  commission_percentage?: number | null;
  status?: string | null;
  updated_at?: string | null;
};

export type LeadLinkedProperty = LeadPropertyOption & {
  quartos?: number | null;
  suites?: number | null;
  banheiros?: number | null;
  vagas?: number | null;
  area_util?: number | null;
};

export interface LeadPropertyProfile {
  cidade?: string | null;
  bairro?: string | null;
  faixaValor?: string | null;
  finalidade?: string | null;
}

type Criteria = { tipo: string; cidade: string; bairro: string; valorMax: string; quartos: number; suites: number; banheiros: number; vagas: number };
type CriteriaOverrides = Partial<Criteria> & { cityId?: string; neighborhoodId?: string };

const TITLE = 'text-[10px]! font-extralight! uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]';
const SECTION = 'space-y-2 rounded-[8px] bg-[var(--app-surface-soft)] p-3';
const SUGGESTION_LIMIT = 4;
const CURRENT_LOCATION = 'current-location';

function withCurrentOption(options: { value: string; label: string }[], current: string, selected: string | null) {
  return current && !selected ? [...options, { value: CURRENT_LOCATION, label: current }] : options;
}

/** "Apartamento · 3 quartos · 1 suíte · 2 vagas" from whatever the record actually has. */
export function describeProperty(property: LeadLinkedProperty) {
  const plural = (value: number | null | undefined, one: string, many: string) =>
    value && value > 0 ? `${value} ${value === 1 ? one : many}` : null;
  return [
    property.tipo_de_imovel,
    plural(property.quartos, 'quarto', 'quartos'),
    plural(property.suites, 'suíte', 'suítes'),
    plural(property.banheiros, 'banheiro', 'banheiros'),
    plural(property.vagas, 'vaga', 'vagas'),
    property.area_util && property.area_util > 0 ? `${property.area_util} m²` : null,
  ].filter(Boolean).join(' · ');
}

export function propertyLocation(property: Pick<LeadPropertyOption, 'bairro' | 'cidade'>) {
  return [property.bairro, property.cidade].filter(Boolean).join(', ');
}

function priceLabel(value: number | null | undefined) {
  return value != null && Number.isFinite(Number(value)) && Number(value) > 0 ? formatLocalizedBRLCurrency(Number(value)) : null;
}

function Stepper({ label, value, onChange, mobile }: { label: string; value: number; onChange: (value: number) => void; mobile: boolean }) {
  const button = cn('flex items-center justify-center rounded-[6px] bg-[var(--app-surface-soft)] text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)] disabled:opacity-35',
    mobile ? 'h-8 w-8' : 'h-6 w-6');
  return (
    <div className={cn('flex items-center justify-between gap-2 rounded-[6px] bg-[var(--app-surface-solid)]', mobile ? 'h-12 px-3' : 'h-9 px-2.5')}>
      <span className={cn('font-light text-[var(--app-text-secondary)]', mobile ? 'text-sm' : 'text-xs')}>{label}</span>
      <span className="flex items-center gap-1.5">
        <button type="button" aria-label={`Menos ${label.toLowerCase()}`} disabled={value <= 0} onClick={() => onChange(value - 1)} className={button}>
          <Minus strokeWidth={1.5} className="size-3.5" />
        </button>
        <span className={cn('text-center font-normal tabular-nums', mobile ? 'w-8 text-sm' : 'w-6 text-xs')}>{value > 0 ? `${value}+` : '0'}</span>
        <button type="button" aria-label={`Mais ${label.toLowerCase()}`} disabled={value >= 9} onClick={() => onChange(value + 1)} className={button}>
          <Plus strokeWidth={1.5} className="size-3.5" />
        </button>
      </span>
    </div>
  );
}

export function LeadPropertiesPanel({
  leadId, leadFirstName, property, profile, picker, canSearch, canLink, canSave, mobile, onLink, onSchedule,
}: {
  /** With the lead id the criteria are read from, and can be saved to, the lead. */
  leadId?: string;
  /** Who may operate the lead may save what it is looking for. */
  canSave?: boolean;
  leadFirstName: string;
  property: LeadLinkedProperty | null;
  profile: LeadPropertyProfile;
  /** The existing property picker (its own trigger button), used to link or replace the property. */
  picker: ReactNode;
  canSearch: boolean;
  canLink: boolean;
  mobile: boolean;
  onLink: (property: LeadPropertyOption) => void;
  onSchedule?: () => void;
}) {
  // Start with the linked property or the lead's existing location, including legacy labels.
  const [overrides, setOverrides] = useState<CriteriaOverrides>({});
  const citiesQuery = usePropertyCities({ enabled: canSearch });
  const neighborhoodsQuery = usePropertyNeighborhoods(undefined, { enabled: canSearch });
  const typesQuery = usePropertyTypes({ enabled: canSearch });
  const pick = <K extends keyof Criteria>(key: K, fallback: Criteria[K]): Criteria[K] => (key in overrides ? overrides[key] as Criteria[K] : fallback);
  // What was saved for the lead comes first; without it, the linked property and the lead's place fill the filter.
  const savedQuery = useLeadSearchCriteria(leadId, { enabled: Boolean(leadId) });
  const saveCriteria = useSaveLeadSearchCriteria(leadId);
  const saved = savedQuery.data;
  const criteria: Criteria = {
    tipo: pick('tipo', saved?.tipo || property?.tipo_de_imovel || ''),
    cidade: pick('cidade', saved?.cidade || property?.cidade || profile.cidade || ''),
    bairro: pick('bairro', saved?.bairro || property?.bairro || profile.bairro || ''),
    valorMax: pick('valorMax', saved?.valor_max ? String(saved.valor_max) : property?.preco && property.preco > 0 ? String(Math.round(property.preco)) : ''),
    quartos: pick('quartos', saved?.quartos || (property?.quartos ?? 0)),
    suites: pick('suites', saved?.suites || (property?.suites ?? 0)),
    banheiros: pick('banheiros', saved?.banheiros || (property?.banheiros ?? 0)),
    vagas: pick('vagas', saved?.vagas || (property?.vagas ?? 0)),
  };
  const cidade = criteria.cidade.trim() || undefined;
  const bairro = criteria.bairro.trim() || undefined;
  const tipo = criteria.tipo.trim() || undefined;
  const cities = canSearch ? (citiesQuery.data ?? []).filter((city) => city.is_active) : [];
  const matchingCities = cities.filter((city) => overrides.cityId ? city.id === overrides.cityId : searchTextEquals(city.name, cidade));
  const city = matchingCities.length === 1 ? matchingCities[0] : undefined;
  const neighborhoods = canSearch ? (neighborhoodsQuery.data ?? []).filter((option) => {
    if (!option.is_active) return false;
    if (!cidade) return true;
    if (city && option.city_id === city.id) return true;
    return searchTextEquals(option.city?.name, cidade) && (!city?.uf || searchTextEquals(option.city?.uf, city.uf));
  }) : [];
  const matchingNeighborhoods = neighborhoods.filter((option) => overrides.neighborhoodId ? option.id === overrides.neighborhoodId : searchTextEquals(option.name, bairro));
  const neighborhood = matchingNeighborhoods.length === 1 ? matchingNeighborhoods[0] : undefined;
  const types = canSearch ? typesQuery.data ?? [] : [];
  const selectedType = types.find((option) => searchTextEquals(option, tipo)) ?? tipo;
  const valorMax = Number(criteria.valorMax.replace(/\D/g, '')) || undefined;
  const hasCriteria = Boolean(cidade || bairro || tipo || valorMax || criteria.quartos || criteria.suites || criteria.banheiros || criteria.vagas);
  const baseFilters = {
    status: 'active', tipo_de_imovel: tipo, cidade, valor_max: valorMax,
    city_id: overrides.cityId ? getPropertyCatalogLocationId(city) : undefined,
    uf: overrides.cityId ? city?.uf || undefined : undefined,
    quartos_min: criteria.quartos || undefined, suites_min: criteria.suites || undefined, banheiros_min: criteria.banheiros || undefined,
    vagas_min: criteria.vagas || undefined,
  };
  const searchNeighborhood = canSearch && hasCriteria && Boolean(bairro);
  const sameNeighborhood = usePropertyPickerSearch({
    filters: { ...baseFilters, bairro, neighborhood_id: overrides.neighborhoodId ? getPropertyCatalogLocationId(neighborhood) : undefined },
    pageSize: SUGGESTION_LIMIT + 1, enabled: searchNeighborhood,
  });
  const neighborhoodHits = sameNeighborhood.properties.filter((item) => item.id !== property?.id);
  const needsCityFallback = !bairro || (sameNeighborhood.isSuccess && neighborhoodHits.length < SUGGESTION_LIMIT);
  const searchCity = canSearch && hasCriteria && needsCityFallback;
  const sameCity = usePropertyPickerSearch({
    filters: baseFilters, pageSize: SUGGESTION_LIMIT * 2, enabled: searchCity,
  });
  const hits = [...neighborhoodHits, ...(needsCityFallback ? sameCity.properties : [])]
    .filter((item, index, list) => item.id !== property?.id && list.findIndex((other) => other.id === item.id) === index)
    .slice(0, SUGGESTION_LIMIT);
  const searching = (searchNeighborhood && sameNeighborhood.isFetching) || (searchCity && sameCity.isFetching);
  const neighborhoodFailed = searchNeighborhood && sameNeighborhood.isError;
  const cityFailed = searchCity && sameCity.isError;
  const searchFailed = neighborhoodFailed || cityFailed;
  const retrySearch = () => {
    if (neighborhoodFailed) void sameNeighborhood.refetch();
    if (cityFailed) void sameCity.refetch();
  };
  const imageSource = property ? getSafePropertyImageSource(property.imagem_principal) : null;
  const setCount = (key: 'quartos' | 'suites' | 'banheiros' | 'vagas') => (value: number) =>
    setOverrides((current) => ({ ...current, [key]: Math.max(0, Math.min(9, value)) }));
  const selectCity = (id: string | null) => {
    if (id === CURRENT_LOCATION || (id && id === city?.id && overrides.cityId)) return;
    const nextCity = cities.find((option) => option.id === id);
    const keepNeighborhood = Boolean(nextCity && nextCity.id === city?.id);
    setOverrides((current) => ({
      ...current, cidade: nextCity?.name ?? '', cityId: nextCity?.id,
      bairro: keepNeighborhood ? criteria.bairro : '',
      neighborhoodId: keepNeighborhood ? current.neighborhoodId : undefined,
    }));
  };
  const selectNeighborhood = (id: string | null) => {
    if (id === CURRENT_LOCATION) return;
    const next = neighborhoods.find((option) => option.id === id);
    const nextCity = next ? city ?? next.city ?? cities.find((option) => option.id === next.city_id) : undefined;
    setOverrides((current) => ({
      ...current, bairro: next?.name ?? '', neighborhoodId: next?.id,
      ...(nextCity ? { cidade: nextCity.name, cityId: nextCity.id } : {}),
    }));
  };
  const edited = Object.keys(overrides).length > 0;
  const profileRows: Array<[string, string | null | undefined]> = [['Faixa de valor', profile.faixaValor], ['Finalidade', profile.finalidade]];
  const selectors = [
    {
      label: 'Tipo de imóvel', value: selectedType ?? null, all: 'Qualquer tipo', query: typesQuery,
      options: [...new Set([...types, ...(selectedType ? [selectedType] : [])])].map((type) => ({ value: type, label: type })),
      onChange: (value: string | null) => setOverrides((current) => ({ ...current, tipo: value ?? '' })),
    },
    {
      label: 'Cidade', value: city?.id ?? (cidade ? CURRENT_LOCATION : null), all: 'Qualquer cidade', query: citiesQuery,
      options: withCurrentOption(cities.map(({ id, name, uf }) => ({ value: id, label: uf ? `${name} - ${uf}` : name })), cidade ?? '', city?.id ?? null),
      onChange: selectCity,
    },
    {
      label: 'Bairro', value: neighborhood?.id ?? (bairro ? CURRENT_LOCATION : null), all: 'Qualquer bairro', query: neighborhoodsQuery,
      options: withCurrentOption(neighborhoods.map(({ id, name, city: parent }) => ({
        value: id, label: [name, !city && parent && [parent.name, parent.uf].filter(Boolean).join(' - ')].filter(Boolean).join(' · '),
      })), bairro ?? '', neighborhood?.id ?? null),
      onChange: selectNeighborhood,
    },
  ];
  const fieldClass = cn('flex min-w-0 items-center justify-between gap-2 rounded-[6px] bg-[var(--app-surface-solid)]', mobile ? 'h-12 px-3' : 'h-9 px-2.5');
  const fieldLabelClass = cn('shrink-0 font-light text-[var(--app-text-secondary)]', mobile ? 'text-sm' : 'text-xs');

  return (
    <div className="flex min-h-full flex-col gap-2.5">
      <section className={SECTION}>
        <h3 className={TITLE}>Imóvel vinculado</h3>
        {property ? (
          <>
            <article className="flex items-center gap-3 rounded-[8px] bg-[var(--app-surface-solid)] p-2.5">
              <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-[var(--app-surface-soft)]', mobile ? 'h-12 w-16' : 'h-11 w-14')}>
                {imageSource
                  ? <span className="relative block h-full w-full"><NextImage src={imageSource} alt="" fill sizes="64px" className="object-cover" /></span>
                  : <Home strokeWidth={1.5} className="h-5 w-5 text-[var(--app-text-tertiary)]" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn('truncate font-normal', mobile ? 'text-sm' : 'text-[13px]')}>{property.title || property.code || 'Imóvel'}</p>
                <p className="truncate text-xs font-light text-[var(--app-text-tertiary)]">{[propertyLocation(property), describeProperty(property)].filter(Boolean).join(' · ')}</p>
                {priceLabel(property.preco) && <p className="text-xs font-normal text-primary tabular-nums">{priceLabel(property.preco)}</p>}
              </div>
            </article>
            <div className="flex flex-wrap gap-1.5">
              {onSchedule && (
                <Button type="button" size="sm" variant="ghost" onClick={onSchedule}
                  className={cn('gap-1 rounded-[6px] bg-[var(--app-surface-solid)] px-3 text-xs font-extralight! shadow-none [&_svg]:size-3.5', mobile ? 'h-9 flex-1' : 'h-7')}>
                  <Calendar strokeWidth={1.5} /> Agendar visita
                </Button>
              )}
              <div className={mobile ? 'flex-1 [&>*]:w-full [&_button]:w-full' : undefined}>{picker}</div>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3 rounded-[8px] bg-[var(--app-surface-solid)] p-2.5">
            <span className={cn('flex shrink-0 items-center justify-center rounded-[6px] bg-[var(--app-surface-soft)] text-[var(--app-text-tertiary)]', mobile ? 'h-10 w-10' : 'h-9 w-9')}>
              <Home strokeWidth={1.5} className="h-4 w-4" />
            </span>
            <p className={cn('min-w-0 flex-1 font-light text-[var(--app-text-secondary)]', mobile ? 'text-sm' : 'text-[13px]')}>Nenhum imóvel vinculado</p>
            {picker}
          </div>
        )}
      </section>

      <section className={SECTION}>
        <div className="flex items-center justify-between gap-2">
          <h3 className={TITLE}>O que {leadFirstName} procura</h3>
          {edited && (
            <span className="flex items-center gap-3">
              <button type="button" onClick={() => setOverrides({})} className="text-xs font-extralight! text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]">Desfazer mudanças</button>
              {leadId && canSave && savedQuery.isSuccess && (
                <button
                  type="button"
                  disabled={saveCriteria.isPending}
                  onClick={() => saveCriteria.mutate({
                    tipo: criteria.tipo.trim(), cidade: criteria.cidade.trim(), bairro: criteria.bairro.trim(),
                    valor_max: Number(criteria.valorMax.replace(/\D/g, '')) || 0,
                    quartos: criteria.quartos, suites: criteria.suites, banheiros: criteria.banheiros, vagas: criteria.vagas,
                  }, {
                    onSuccess: () => { setOverrides({}); toast.success('O que o lead procura foi salvo.'); },
                    onError: () => { toast.error('Não foi possível salvar o que o lead procura.'); },
                  })}
                  className="text-xs font-extralight! text-primary hover:opacity-80 disabled:opacity-50"
                >
                  {saveCriteria.isPending ? 'Salvando…' : 'Salvar'}
                </button>
              )}
            </span>
          )}
        </div>
        <div className={cn('grid', mobile ? 'grid-cols-1 gap-2' : 'grid-cols-2 gap-1.5')}>
          {selectors.map(({ label, value, all, query, options, onChange }) => (
            <div key={label} className={fieldClass}>
              <span className={fieldLabelClass}>{label}</span>
              <SearchableFilterSelect
                ariaLabel={label}
                allLabel={all}
                value={value}
                options={options}
                onChange={onChange}
                disabled={!canSearch}
                loading={canSearch && query.isLoading}
                error={canSearch && query.isError}
                className={cn('h-full flex-1 bg-transparent px-1 [&>span]:justify-end', mobile ? 'text-sm' : '!text-[12px]')}
                popupClassName="z-[165]"
                // Inside the card (a dialog) only a modal popover receives the mouse wheel.
                modal
              />
            </div>
          ))}
          <label className={fieldClass}>
            <span className={fieldLabelClass}>Valor até (R$)</span>
            <input value={criteria.valorMax ? Number(criteria.valorMax).toLocaleString('pt-BR') : ''} inputMode="numeric" maxLength={12}
              placeholder="Qualquer" onChange={(event) => setOverrides((current) => ({ ...current, valorMax: event.target.value.replace(/\D/g, '') }))}
              className={cn('h-full min-w-0 flex-1 bg-transparent text-right font-light outline-none placeholder:text-[var(--app-text-tertiary)]', mobile ? 'text-base' : 'text-xs')} />
          </label>
          <Stepper label="Quartos" value={criteria.quartos} onChange={setCount('quartos')} mobile={mobile} />
          <Stepper label="Suítes" value={criteria.suites} onChange={setCount('suites')} mobile={mobile} />
          <Stepper label="Banheiros" value={criteria.banheiros} onChange={setCount('banheiros')} mobile={mobile} />
          <Stepper label="Vagas" value={criteria.vagas} onChange={setCount('vagas')} mobile={mobile} />
        </div>
        {profileRows.some(([, value]) => value) && (
          <dl className="flex flex-wrap gap-x-3 gap-y-0.5">
            {profileRows.filter(([, value]) => value).map(([label, value]) => (
              <div key={label} className="flex items-baseline gap-1">
                <dt className="text-[11px] font-light text-[var(--app-text-tertiary)]">{label}:</dt>
                <dd className="text-[11px] font-light">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {canSearch && (
        <section className={cn(SECTION, 'min-h-24 flex-1')}>
          <div className="flex items-center gap-1">
            <Search strokeWidth={1.25} className="h-3.5 w-3.5 shrink-0 text-[var(--app-text-tertiary)]" />
            <h3 className={TITLE}>Do seu estoque, combinam com {leadFirstName}</h3>
          </div>
          {!hasCriteria ? (
            <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">Vincule um imóvel ou preencha um campo acima para ver sugestões aqui.</p>
          ) : searching && hits.length === 0 ? (
            <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">Buscando no estoque…</p>
          ) : hits.length === 0 ? (
            !searchFailed && <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">Nenhum imóvel ativo com esses filtros. Tente diminuir quartos, suítes ou vagas.</p>
          ) : (
            <>
              <ul className="space-y-2">
                {hits.map((hit) => (
                  <li key={hit.id} className={cn('flex items-center gap-2.5 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 py-2', mobile ? 'min-h-14' : 'min-h-12')}>
                    <Home strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-[var(--app-text-tertiary)]" />
                    <div className="min-w-0 flex-1">
                      <p className={cn('truncate font-normal', mobile ? 'text-sm' : 'text-xs')}>{hit.title || hit.code || 'Imóvel'}</p>
                      <p className="truncate text-[11px] font-light text-[var(--app-text-tertiary)]">
                        {[bairro && hit.bairro === bairro ? 'Mesmo bairro' : null, propertyLocation(hit), priceLabel(hit.preco)].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    {canLink && (
                      <Button type="button" size="sm" variant="ghost" onClick={() => onLink(hit)}
                        className={cn('shrink-0 rounded-[6px] bg-[var(--app-surface-soft)] text-xs font-extralight! shadow-none', mobile ? 'h-9 px-3' : 'h-6 px-2')}>
                        {property ? 'Usar este' : 'Vincular'}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          {searchFailed && !searching && (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-[var(--app-text-secondary)]">
              <p>Não foi possível consultar o estoque.</p>
              <Button type="button" size="sm" variant="ghost" onClick={retrySearch}
                className={cn('rounded-[6px] bg-[var(--app-surface-solid)] px-3 text-xs font-extralight! shadow-none', mobile ? 'h-9' : 'h-7')}>
                Tentar novamente
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
