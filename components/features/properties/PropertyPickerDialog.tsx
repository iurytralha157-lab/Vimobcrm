import { useId, useState } from 'react';
import NextImage from 'next/image';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { SearchableFilterSelect } from '@/components/shared/SearchableFilterSelect';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Building2, Search, SlidersHorizontal, ChevronRight, ExternalLink, Clock, CheckCircle, KeyRound, Loader2, X, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useQuery } from '@tanstack/react-query';
import { getPropertySiteInfo } from '@/lib/api/property-support';
import { buildPropertySiteUrl } from '@/lib/property-site-url';
import { getSafePropertyImageSource } from '@/lib/property-media';
import { formatPropertyCurrency } from '@/lib/property-display-utils';
import { toast } from 'sonner';
import { useOrganizationModules } from '@/hooks/use-organization-modules';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { VimobAPIError } from '@/lib/api/vimob-error';
import { useProperty } from '@/hooks/use-properties';
import { usePropertyPickerSearch } from '@/hooks/properties/use-property-picker-search';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { usePropertyTypes } from '@/hooks/use-property-types';
import { usePropertyCities, usePropertyNeighborhoods } from '@/hooks/use-property-locations';
import { getPropertyCatalogLocationId, getPropertyNumericFilterErrors } from '@/lib/validation/property-filter-input';
import { parseNumericFilter } from '@/lib/validation/numeric-filter';
import { PROPERTY_STATUS_LABELS, propertyDealLabel } from './property-display';
import styles from './PropertyPickerDialog.module.css';

export interface PropertyPickerProperty {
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
}

interface PropertyPickerDialogProps {
  properties: PropertyPickerProperty[];
  selectedPropertyId?: string | null;
  onSelect: (property: PropertyPickerProperty) => void;
  trigger?: React.ReactNode;
  disabled?: boolean;
  isLoading?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSearchChange?: (search: string) => void;
  getBlockedReason?: (property: PropertyPickerProperty) => string | null;
}

type PropertyStatusBadge = {
  label: string;
  className: string;
  icon: LucideIcon;
};

const EMPTY_FILTERS = { type: '', purpose: '', location: '', status: '', valor_min: '', valor_max: '', quartos_min: '', vagas_min: '' };
const PURPOSE_OPTIONS = ['Venda', 'Aluguel', 'Venda e Aluguel', 'Temporada', 'Lançamento'];
const ROOM_OPTIONS = [1, 2, 3, 4, 5];
const FILTER_CONTROL = cn('h-9 w-full min-w-0 rounded-[6px] border-0 px-2.5 py-0 text-base font-light text-[var(--app-text-primary)] shadow-none focus-visible:ring-1 focus-visible:ring-[var(--app-text-secondary)] focus-visible:ring-offset-0 sm:text-xs md:text-xs', styles.filterControl);

function normalizePropertyStatus(status?: string | null) {
  return (status || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function getPropertyStatusBadge(status?: string | null): PropertyStatusBadge | null {
  switch (normalizePropertyStatus(status)) {
    case 'reservado':
    case 'reserved':
      return {
        label: 'Reservado',
        className: 'bg-[var(--app-surface-solid)] text-warning',
        icon: Clock,
      };
    case 'vendido':
    case 'sold':
      return {
        label: 'Vendido',
        className: 'bg-[var(--app-surface-solid)] text-[var(--app-text-primary)]',
        icon: CheckCircle,
      };
    case 'alugado':
    case 'locado':
    case 'rented':
      return {
        label: 'Alugado',
        className: 'bg-[var(--app-surface-solid)] text-[var(--app-text-primary)]',
        icon: KeyRound,
      };
    default:
      return null;
  }
}

function getSelectionBlockedMessage(status?: string | null) {
  switch (normalizePropertyStatus(status)) {
    case 'vendido':
    case 'sold':
      return 'Imovel vendido nao pode ser selecionado.';
    case 'alugado':
    case 'locado':
    case 'rented':
      return 'Imovel alugado nao pode ser selecionado.';
    default:
      return null;
  }
}

export function PropertyPickerDialog({
  selectedPropertyId,
  onSelect,
  trigger,
  disabled = false,
  isLoading = false,
  open: controlledOpen,
  onOpenChange,
  onSearchChange,
  getBlockedReason,
}: PropertyPickerDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const filtersId = useId();
  const priceErrorId = `${filtersId}-price-error`;
  const updateFilter = (field: keyof typeof filters, value: string) => setFilters(current => ({ ...current, [field]: value }));
  const { user, activeOrganization } = useAuth();
  const { hasModule } = useOrganizationModules();
  const { hasPermission, isLoading: permissionsLoading } = useUserPermissions();
  const hasPropertiesModule = hasModule('properties');
  const organizationId = activeOrganization.organizationId;
  const accessLoading = permissionsLoading || activeOrganization.status !== 'ready';
  const canReadProperties = Boolean(user?.id && organizationId && !accessLoading && hasPropertiesModule
    && (hasPermission('property_view') || hasPermission('property_manage')));
  const { data: persistedProperty } = useProperty(canReadProperties ? selectedPropertyId || null : null);
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const filtersEnabled = open && showFilters && canReadProperties && !disabled;
  const { data: propertyTypes = [] } = usePropertyTypes({ enabled: filtersEnabled });
  const { data: cities = [], isLoading: citiesLoading, isError: citiesError } = usePropertyCities({ enabled: filtersEnabled });
  const { data: neighborhoods = [], isLoading: neighborhoodsLoading, isError: neighborhoodsError } = usePropertyNeighborhoods(undefined, { enabled: filtersEnabled });
  const locationOptions = [
    ...cities.map(city => ({ value: `city:${city.id}`, label: `${city.name}${city.uf ? ` (${city.uf})` : ''}`, cidade: city.name, uf: city.uf || undefined, city_id: getPropertyCatalogLocationId(city), bairro: undefined as string | undefined, neighborhood_id: undefined as string | undefined })),
    ...neighborhoods.map(item => ({ value: `neighborhood:${item.id}`, label: [item.name, item.city?.name, item.city?.uf].filter(Boolean).join(', '), cidade: item.city?.name, uf: item.city?.uf || undefined, city_id: getPropertyCatalogLocationId(item.city), bairro: item.name, neighborhood_id: getPropertyCatalogLocationId(item) })),
  ];
  const selectedLocation = locationOptions.find(item => item.value === filters.location);
  const activeFilterCount = Object.values(filters).filter(value => value.trim()).length;
  const priceErrors = getPropertyNumericFilterErrors(filters);
  const priceError = priceErrors.valor_min || priceErrors.valor_max;
  const minPrice = parseNumericFilter(filters.valor_min);
  const maxPrice = parseNumericFilter(filters.valor_max);
  const debouncedMinPrice = useDebouncedValue(minPrice, 300);
  const debouncedMaxPrice = useDebouncedValue(maxPrice, 300);
  const priceUpdating = minPrice !== debouncedMinPrice || maxPrice !== debouncedMaxPrice;
  const remoteProperties = usePropertyPickerSearch({ search: debouncedSearch, filters: {
    tipo_de_imovel: filters.type || undefined,
    tipo_de_negocio: filters.purpose || undefined,
    cidade: selectedLocation?.cidade, bairro: selectedLocation?.bairro,
    city_id: selectedLocation?.city_id, neighborhood_id: selectedLocation?.neighborhood_id, uf: selectedLocation?.uf,
    status: filters.status || undefined,
    valor_min: debouncedMinPrice, valor_max: debouncedMaxPrice,
    quartos_min: filters.quartos_min || undefined, vagas_min: filters.vagas_min || undefined,
  }, enabled: open && canReadProperties && !disabled && !priceError && !priceUpdating });
  const pickerUpdating = remoteProperties.isFetching || search.trim() !== debouncedSearch || priceUpdating;
  const pickerLoading = isLoading || remoteProperties.isLoading || pickerUpdating;

  const { data: siteInfo } = useQuery({
    queryKey: ['org-site-info', organizationId],
    queryFn: async () => {
      if (!organizationId) return null;
      return getPropertySiteInfo(organizationId);
    },
    enabled: canReadProperties && open && !disabled,
  });

  const filteredProperties = remoteProperties.isError || priceError ? [] : remoteProperties.properties;
  const totalProperties = remoteProperties.data?.pages[0]?.total;
  // The current scoped lookup is authoritative; caller snapshots can belong to
  // an organization that was active before a tenant transition.
  const selectedProperty = canReadProperties ? persistedProperty || filteredProperties.find(p => p.id === selectedPropertyId) : null;
  const pickerError = remoteProperties.error instanceof VimobAPIError && remoteProperties.error.status === 403
    ? 'Seu acesso aos imóveis não foi autorizado. Confira as permissões e tente novamente.'
    : 'Não foi possível carregar os imóveis. Tente novamente.';

  const handleOpen = () => {
    if (disabled || !canReadProperties) return;
    setSearch('');
    onSearchChange?.('');
    setFilters(EMPTY_FILTERS);
    setShowFilters(false);
    if (controlledOpen === undefined) setInternalOpen(true);
    onOpenChange?.(true);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };

  const getDisplayLabel = () => {
    if (!selectedProperty) return 'Selecionar imóvel';
    const code = selectedProperty.code || '';
    const title = selectedProperty.title || 'Sem título';
    const full = code ? `${code} - ${title}` : title;
    return full.length > (code.length + 13) ? full.slice(0, code.length + 13) + '...' : full;
  };

  if (!hasPropertiesModule) return null;
  if (!canReadProperties) return accessLoading ? (
    <Button variant="ghost" className="h-10 w-full justify-start text-xs text-muted-foreground" disabled>
      Carregando acesso aos imóveis...
    </Button>
  ) : null;

  return (
    <>
      {trigger ? (
        <div onClick={handleOpen} aria-disabled={disabled}>{trigger}</div>
      ) : (
        <Button
          variant="ghost"
          className="h-10 w-full justify-between rounded-[8px] border-0 bg-[var(--app-surface-soft)] px-3 text-xs text-[var(--app-text-secondary)] shadow-none hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text-primary)]"
          onClick={handleOpen}
          disabled={disabled}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span className="truncate">{getDisplayLabel()}</span>
          </div>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        </Button>
      )}

      <Dialog open={open && !disabled} onOpenChange={handleOpenChange}>
        <DialogContent data-property-picker className={cn('flex h-[min(740px,calc(100dvh-1rem))] w-[calc(100%-1rem)] max-w-[1040px] flex-col gap-0 overflow-hidden p-0 sm:h-[min(740px,calc(100dvh-2rem))] sm:w-[calc(100%-2rem)]', styles.surface)}>
          <header className="flex shrink-0 items-center gap-1.5 px-3 pt-3 pb-2 sm:gap-2 sm:px-4 sm:pt-4">
            <DialogTitle className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs font-normal leading-5 sm:text-sm">
              <span className="hidden size-6 shrink-0 place-items-center rounded-[6px] bg-primary/50 text-primary-foreground min-[480px]:grid">
                <Building2 aria-hidden="true" strokeWidth={1.5} className="size-3.5" />
              </span>
              Selecionar imóvel
            </DialogTitle>
            <DialogDescription className="sr-only">Busque imóveis por código, nome ou localização e refine pelos filtros do catálogo.</DialogDescription>
            <div className="relative ml-auto min-w-0 max-w-[380px] flex-1">
              <Search aria-hidden="true" strokeWidth={1.5} className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-[var(--app-text-secondary)] sm:left-2.5" />
              <Input
                placeholder="Buscar"
                maxLength={120}
                aria-label="Buscar imóveis"
                className={cn('h-9 rounded-[6px] border-0 py-0 pr-1.5 pl-7 text-base font-light shadow-none sm:pr-3 sm:pl-8 sm:text-xs md:text-xs', styles.search)}
                value={search}
                onChange={event => {
                  setSearch(event.target.value);
                  onSearchChange?.(event.target.value);
                }}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn('relative size-9 shrink-0 gap-1.5 rounded-[6px] bg-[var(--app-surface-soft)] px-0 text-xs font-light text-[var(--app-text-secondary)] shadow-none hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text-primary)] focus-visible:ring-1 focus-visible:ring-[var(--app-text-secondary)] focus-visible:ring-offset-0 min-[480px]:w-auto min-[480px]:px-2.5 [&_svg]:size-3.5', (showFilters || activeFilterCount > 0) && 'bg-[var(--app-surface-hover)] text-[var(--app-text-primary)]')}
              onClick={() => setShowFilters(openFilters => !openFilters)}
              aria-expanded={showFilters}
              aria-controls={showFilters ? filtersId : undefined}
              aria-label={`Filtros de imóveis${activeFilterCount ? `, ${activeFilterCount} ${activeFilterCount === 1 ? 'ativo' : 'ativos'}` : ''}`}
            >
              <SlidersHorizontal aria-hidden="true" strokeWidth={1.5} />
              <span className="hidden min-[480px]:inline">Filtros</span>
              {activeFilterCount > 0 && <span className="absolute top-0 right-0 rounded-[4px] bg-[var(--app-surface-solid)] px-1 text-[10px] tabular-nums min-[480px]:static" aria-hidden="true">{activeFilterCount}</span>}
            </Button>
            <DialogClose asChild>
              <Button type="button" variant="ghost" size="icon" aria-label="Fechar seletor de imóveis" className="size-9 shrink-0 rounded-[6px] bg-[var(--app-surface-soft)] text-xs font-light text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text-primary)] focus-visible:ring-1 focus-visible:ring-[var(--app-text-secondary)] focus-visible:ring-offset-0 [&_svg]:size-3.5">
                <X aria-hidden="true" strokeWidth={1.5} />
              </Button>
            </DialogClose>
          </header>

          <div className="@container/picker min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3 pt-1 sm:px-4 sm:pb-4">
            {showFilters && (
              <section id={filtersId} aria-label="Filtros de imóveis" className="mb-3 space-y-2.5 rounded-[8px] bg-[var(--app-surface-soft)] p-3">
                <div className="grid grid-cols-2 gap-2.5 @min-[680px]/picker:grid-cols-4">
                  <div className="min-w-0 space-y-1">
                    <span className="block text-[11px] text-muted-foreground">Tipo</span>
                    <SearchableFilterSelect modal ariaLabel="Tipo de imóvel" value={filters.type || null} options={propertyTypes.flatMap(type => type ? [{ value: type, label: type }] : [])} allLabel="Todos" onChange={value => updateFilter('type', value || '')} className={FILTER_CONTROL} />
                  </div>
                  <label className="min-w-0 space-y-1 text-[11px] text-muted-foreground">
                    <span className="block">Finalidade</span>
                    <select value={filters.purpose} onChange={event => updateFilter('purpose', event.target.value)} aria-label="Finalidade do imóvel" className={FILTER_CONTROL}>
                      <option value="">Todas</option>
                      {PURPOSE_OPTIONS.map(purpose => <option key={purpose} value={purpose}>{propertyDealLabel(purpose)}</option>)}
                    </select>
                  </label>
                  <div className="min-w-0 space-y-1">
                    <span className="block text-[11px] text-muted-foreground">Localização</span>
                    <SearchableFilterSelect modal ariaLabel="Localização do imóvel" value={filters.location || null} options={locationOptions} allLabel="Cidade ou bairro" loading={citiesLoading || neighborhoodsLoading} error={citiesError || neighborhoodsError} onChange={value => updateFilter('location', value || '')} className={FILTER_CONTROL} />
                  </div>
                  <label className="min-w-0 space-y-1 text-[11px] text-muted-foreground">
                    <span className="block">Status</span>
                    <select value={filters.status} onChange={event => updateFilter('status', event.target.value)} aria-label="Status do imóvel" className={FILTER_CONTROL}>
                      <option value="">Todos</option>
                      {Object.entries(PROPERTY_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                  {([['valor_min', 'Valor mínimo'], ['valor_max', 'Valor máximo']] as const).map(([field, label]) => (
                    <label key={field} className="min-w-0 space-y-1 text-[11px] text-muted-foreground">
                      <span className="block">{label}</span>
                      <Input aria-label={label} aria-invalid={Boolean(priceErrors[field])} aria-describedby={priceErrors[field] ? priceErrorId : undefined} inputMode="decimal" maxLength={24} placeholder="R$" value={filters[field]} onChange={event => updateFilter(field, event.target.value)} className={FILTER_CONTROL} />
                    </label>
                  ))}
                  {([['quartos_min', 'Quartos', 'Quartos mínimos'], ['vagas_min', 'Vagas', 'Vagas mínimas']] as const).map(([field, label, ariaLabel]) => (
                    <label key={field} className="min-w-0 space-y-1 text-[11px] text-muted-foreground">
                      <span className="block">{label}</span>
                      <select aria-label={ariaLabel} value={filters[field]} onChange={event => updateFilter(field, event.target.value)} className={FILTER_CONTROL}>
                        <option value="">Qualquer quantidade</option>
                        {ROOM_OPTIONS.map(count => <option key={count} value={count}>{count}+</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                {activeFilterCount > 0 && <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs font-light text-[var(--app-text-secondary)]" onClick={() => setFilters(EMPTY_FILTERS)}>Limpar filtros</Button>}
              </section>
            )}
            {pickerUpdating && !priceError && filteredProperties.length > 0 && !remoteProperties.isFetchingNextPage && <p role="status" className="pb-2 text-xs text-muted-foreground">Atualizando imóveis...</p>}
            {priceError ? (
              <p id={priceErrorId} role="alert" className="py-2 text-xs text-destructive">{priceError}</p>
            ) : remoteProperties.isError ? (
              <div role="alert" className="space-y-2 py-6 text-[12px] text-muted-foreground">
                <p>{pickerError}</p>
                <Button variant="ghost" size="sm" disabled={pickerUpdating} onClick={() => void remoteProperties.refetch()}>Tentar novamente</Button>
              </div>
            ) : filteredProperties.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                {pickerLoading ? (
                  <Loader2 className="mb-2 h-8 w-8 animate-spin opacity-60" />
                ) : (
                  <Building2 className="h-8 w-8 mb-2 opacity-40" />
                )}
                <p className="text-xs font-light">{pickerLoading ? 'Carregando imóveis...' : 'Nenhum imóvel encontrado'}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 @min-[420px]/picker:grid-cols-2 @min-[640px]/picker:grid-cols-3 @min-[850px]/picker:grid-cols-4">
                {filteredProperties.map(p => {
                  const statusBadge = getPropertyStatusBadge(p.status);
                  const StatusIcon = statusBadge?.icon;
                  const blockedMessage = getBlockedReason
                    ? getBlockedReason(p)
                    : getSelectionBlockedMessage(p.status);
                  const imageSource = getSafePropertyImageSource(p.imagem_principal);

                  return (
                    <div
                      key={p.id}
                      role="button"
                      tabIndex={blockedMessage ? -1 : 0}
                      aria-label={`Selecionar ${p.code ? `${p.code} - ` : ''}${p.title || 'imóvel'}`}
                      aria-pressed={selectedPropertyId === p.id}
                      className={cn(
                        'flex flex-col overflow-hidden rounded-[8px] border-0 bg-[var(--app-surface-soft)] text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40',
                        blockedMessage
                          ? 'cursor-not-allowed opacity-75'
                          : 'cursor-pointer hover:bg-[var(--app-surface-hover)]',
                        selectedPropertyId === p.id && 'ring-1 ring-primary'
                      )}
                      aria-disabled={!!blockedMessage || pickerUpdating}
                      title={blockedMessage || undefined}
                      onClick={() => {
                        if (disabled || !canReadProperties || pickerUpdating) return;
                        if (blockedMessage) {
                          toast.warning(blockedMessage);
                          return;
                        }
                        onSelect(p);
                        handleOpenChange(false);
                      }}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (disabled || !canReadProperties || pickerUpdating || blockedMessage || (event.key !== 'Enter' && event.key !== ' ')) return;
                        event.preventDefault();
                        onSelect(p);
                        handleOpenChange(false);
                      }}
                    >
                      <div className="relative aspect-[4/3] bg-[var(--app-surface-soft)]">
                      {imageSource ? (
                        <NextImage
                          src={imageSource}
                          alt={p.title || 'Imóvel'}
                          fill
                          sizes="(max-width: 450px) 90vw, (max-width: 680px) 45vw, (max-width: 890px) 32vw, 246px"
                          className="object-cover"
                          unoptimized
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Building2 className="h-6 w-6 text-muted-foreground/40" />
                        </div>
                      )}
                      {statusBadge && StatusIcon && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[var(--app-surface-solid)]/75">
                          <Badge className={cn('rounded-[4px] border-0 px-2.5 py-1 text-[10px] font-light shadow-none', statusBadge.className)}>
                            <StatusIcon className="h-3 w-3 mr-1" />
                            {statusBadge.label}
                          </Badge>
                        </div>
                      )}
                      {p.code && (
                        <Badge className="absolute left-1.5 top-1.5 h-4 rounded-[4px] border-0 bg-primary px-1.5 py-0 text-[9px] font-light text-primary-foreground shadow-none">
                          {p.code}
                        </Badge>
                      )}
                      {p.code && (() => {
                        const url = buildPropertySiteUrl(p.code, siteInfo);
                        return url ? (
                          <button
                            type="button"
                            aria-label={`Abrir ${p.code} no site`}
                            className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-[6px] bg-[var(--app-surface-solid)] text-[var(--app-text-secondary)] shadow-none transition-colors hover:bg-[var(--app-surface-hover)]"
                            title="Ver no site"
                            onClick={(e) => {
                              e.stopPropagation();
                              window.open(url, '_blank', 'noopener,noreferrer');
                            }}
                          >
                            <ExternalLink aria-hidden="true" strokeWidth={1.5} className="size-3" />
                          </button>
                        ) : null;
                      })()}
                      </div>
                      <div className="min-w-0 space-y-1 p-2.5">
                      <p className="truncate text-[11px] font-normal">{p.title || 'Sem título'}</p>
                      {p.bairro && (
                        <p className="text-[10px] text-muted-foreground truncate">
                          {p.bairro}{p.cidade ? `, ${p.cidade}` : ''}
                        </p>
                      )}
                      {p.preco && (
                        <p className="text-[11px] font-normal text-primary">
                          {formatPropertyCurrency(Number(p.preco))}
                        </p>
                      )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          {!priceError && !remoteProperties.isError && filteredProperties.length > 0 && (
            <footer className="flex shrink-0 items-center justify-between gap-2 bg-[var(--app-surface-soft)] px-3 py-2 sm:px-4">
              <p className="text-[11px] text-muted-foreground" aria-live="polite">
                {totalProperties != null && totalProperties > filteredProperties.length
                  ? `${filteredProperties.length} de ${totalProperties} imóveis`
                  : `${filteredProperties.length} ${filteredProperties.length === 1 ? 'imóvel' : 'imóveis'}`}
              </p>
              {remoteProperties.hasNextPage && (
                <Button type="button" variant="ghost" size="sm" className="h-9 shrink-0 gap-1.5 rounded-[6px] bg-[var(--app-surface-solid)] px-3 text-xs font-light text-[var(--app-text-secondary)] shadow-none hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text-primary)]" disabled={pickerUpdating} onClick={() => void remoteProperties.fetchNextPage({ cancelRefetch: false })}>
                  {remoteProperties.isFetchingNextPage && <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />}
                  {remoteProperties.isFetchingNextPage ? 'Carregando...' : 'Carregar mais imóveis'}
                </Button>
              )}
            </footer>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
