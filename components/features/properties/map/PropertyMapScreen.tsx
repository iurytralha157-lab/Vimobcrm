"use client";

import { useState } from "react";
import { useTheme } from "next-themes";
import { Home, Loader2, MapPinOff, TrendingUp } from "lucide-react";
import { AppLayout } from "@/components/shared/layout/AppLayout";
import { PropertyFilterSheet } from "@/components/features/properties/PropertyFilterSheet";
import { PropertySectionTabs } from "@/components/features/properties/PropertySectionTabs";
import { Button } from "@/components/ui/button";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useIsMobile } from "@/hooks/use-mobile";
import type { PropertyFilters } from "@/hooks/use-properties";
import { usePropertyTypes } from "@/hooks/use-property-types";
import { useTenantQueryAccessSignature } from "@/hooks/shared/use-tenant-query-access-signature";
import { usePropertyMapData } from "@/hooks/properties/use-property-match-search";
import { useSendPropertiesToLead } from "@/hooks/properties/use-send-properties";
import {
  neighborhoodKey,
  neighborhoodPriceStats,
  priceTone,
  propertyDeal,
} from "@/lib/properties/property-match";
import type { LatLng } from "@/lib/properties/property-geo";
import { cn } from "@/lib/utils";
import { getPropertyNumericFilterErrors } from "@/lib/validation/property-filter-input";
import { PropertyLeafletMap, type MapArea, type MapPin } from "@/components/features/properties/map/PropertyLeafletMap";
import { PropertyMapFilters } from "@/components/features/properties/map/PropertyMapFilters";
import { NeighborhoodPricePanel, PropertyMapDetail, PropertyMapRow, perSquareMeterLabel, priceLabel } from "@/components/features/properties/map/PropertyMapPanels";

const LIST_PAGE_SIZE = 40;
const FLOAT = "rounded-[8px] bg-[var(--app-surface-solid)]";

export default function PropertyMapScreen({ basemapKey }: { basemapKey: string | null }) {
  const accessSignature = useTenantQueryAccessSignature();
  return <PropertyMap key={accessSignature} basemapKey={basemapKey} />;
}

/** Mapa da carteira: preço em cada imóvel, grupos quando estão juntos e o preço do m² por bairro. */
function PropertyMap({ basemapKey }: { basemapKey: string | null }) {
  const isMobile = useIsMobile();
  const { resolvedTheme } = useTheme();
  const copyMessage = useSendPropertiesToLead();
  const [filters, setFilters] = useState<PropertyFilters>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [listSize, setListSize] = useState(LIST_PAGE_SIZE);
  const [layer, setLayer] = useState<"properties" | "price">("properties");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [areaKey, setAreaKey] = useState<string | null>(null);
  const [visibleIds, setVisibleIds] = useState<string[] | null>(null);

  const { data: propertyTypes = [] } = usePropertyTypes({ enabled: filtersOpen });
  const debouncedFilters = useDebouncedValue(filters, 200);
  const numericError = getPropertyNumericFilterErrors(filters).valor_max;
  const data = usePropertyMapData(debouncedFilters, { enabled: !numericError });
  const selectedDeal = debouncedFilters.tipo_de_negocio === "Aluguel" || debouncedFilters.tipo_de_negocio === "Temporada"
    ? "locacao"
    : debouncedFilters.tipo_de_negocio === "Venda" ? "venda" : undefined;
  const statsDeal = selectedDeal ?? "venda";
  const pins: MapPin[] = data.mapped.map(({ property, point }) => ({
    id: property.id,
    point: point.point,
    label: priceLabel(property, selectedDeal ?? propertyDeal(property)),
  }));
  const stats = neighborhoodPriceStats(data.properties, statsDeal);
  const centers = new Map<string, LatLng[]>();
  for (const { property, point } of data.mapped) {
    const key = neighborhoodKey(property.bairro, property.cidade);
    centers.set(key, [...(centers.get(key) ?? []), point.point]);
  }
  const lowest = stats.at(-1)?.medianPerSquareMeter ?? 0;
  const highest = stats[0]?.medianPerSquareMeter ?? 0;
  const areas: MapArea[] = stats.flatMap((stat) => {
    const points = centers.get(stat.key);
    if (!points?.length) return [];
    const center: LatLng = [points.reduce((sum, point) => sum + point[0], 0) / points.length, points.reduce((sum, point) => sum + point[1], 0) / points.length];
    return [{ key: stat.key, point: center, name: stat.name, value: perSquareMeterLabel(stat.medianPerSquareMeter), tone: priceTone(stat.medianPerSquareMeter, lowest, highest) }];
  });

  const visible = new Set(visibleIds ?? pins.map((pin) => pin.id));
  const inView = data.mapped.filter(({ property }) => visible.has(property.id));
  const listed = [...inView, ...data.unmapped.map((property) => ({ property, point: null }))];
  const selected = data.properties.find((property) => property.id === selectedId) ?? null;
  const selectedPoint = data.mapped.find(({ property }) => property.id === selectedId)?.point;
  const detailDeal = selectedDeal ?? (selected ? propertyDeal(selected) : statsDeal);
  const selectedStat = selected && detailDeal === statsDeal
    ? stats.find((stat) => stat.key === neighborhoodKey(selected.bairro, selected.cidade)) ?? null
    : null;
  const fitSignature = JSON.stringify([debouncedFilters, layer, data.properties.length, data.mapped.length > 0, data.locating]);
  const updateFilters = (next: PropertyFilters) => {
    setFilters(next);
    setSelectedId(null);
    setAreaKey(null);
    setVisibleIds(null);
    setListSize(LIST_PAGE_SIZE);
  };

  const layerToggle = (
    <div role="radiogroup" aria-label="O que mostrar no mapa" className={cn(FLOAT, "flex shrink-0 gap-0.5 p-0.5")}>
      {([["properties", "Imóveis", Home], ["price", "Preço do m²", TrendingUp]] as const).map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={layer === value}
          onClick={() => setLayer(value)}
          className={cn("flex h-8 items-center gap-1.5 rounded-[6px] px-3 text-[12px] font-light text-[var(--app-text-secondary)]", layer === value && "bg-primary/10 font-normal text-primary")}
        >
          <Icon strokeWidth={1.5} className="h-3.5 w-3.5" /> {label}
        </button>
      ))}
    </div>
  );

  const hasFilters = Object.values(filters).filter(Boolean).length;
  const mapCoverage = `${data.mapped.length} com ponto · ${inView.length} nesta área`;
  const locationStatus = data.locating
    ? "Localizando imóveis…"
    : data.unmapped.length ? `${data.unmapped.length} sem ponto no mapa` : null;

  return (
    <AppLayout title="Mapa de imóveis">
      <div className="animate-in space-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1"><PropertySectionTabs activeSection="map" /></div>
          <PropertyFilterSheet open={filtersOpen} onOpenChange={setFiltersOpen} activeCount={hasFilters}>
            <PropertyMapFilters filters={filters} propertyTypes={propertyTypes} numericError={numericError} onChange={updateFilters} onClose={() => setFiltersOpen(false)} />
          </PropertyFilterSheet>
        </div>
        <div className="relative isolate h-[calc(100dvh-170px)] min-h-[520px] overflow-hidden rounded-[8px] bg-[var(--app-surface-soft)] max-md:-mx-3 max-md:h-[calc(100dvh-150px)] max-md:rounded-none">
          <PropertyLeafletMap
            className="absolute inset-0 z-0"
            pins={pins}
            areas={areas}
            layer={layer}
            selectedId={selectedId}
            selectedAreaKey={areaKey ?? areas[0]?.key ?? null}
            fitSignature={fitSignature}
            dark={resolvedTheme === "dark"}
            basemapKey={basemapKey}
            onSelect={setSelectedId}
            onSelectArea={setAreaKey}
            onVisibleChange={(ids) => setVisibleIds((current) => (current && current.length === ids.length && current.every((id, index) => id === ids[index]) ? current : ids))}
            controlsClassName={cn(
              "absolute z-[1000] flex flex-col gap-1",
              isMobile ? "right-3 top-16" : layer === "price" || selected ? "bottom-3 right-[364px]" : "bottom-3 right-3",
            )}
          />

          <div className="pointer-events-none absolute inset-x-3 top-3 z-[500] flex justify-end">
            <div className="pointer-events-auto">{layerToggle}</div>
          </div>

          {layer === "properties" && (!isMobile || !selected) ? (
            <div className={cn(FLOAT, "absolute bottom-3 left-3 z-[500] flex flex-col gap-1 p-2", isMobile ? "right-3 max-h-[32%]" : "top-3 w-[320px]")}>
              <div className="flex items-center justify-between px-1.5 pb-1 pt-0.5">
                <div>
                  <p className="text-[14px] font-normal">
                    {data.isLoading ? "Carregando imóveis…" : `${data.total} ${data.total === 1 ? "imóvel" : "imóveis"} ${hasFilters ? "no filtro" : "na carteira"}`}
                  </p>
                  <p className="flex items-center gap-1.5 text-[11px] font-light text-[var(--app-text-tertiary)]">
                    {data.isFetching ? <Loader2 className="h-3 w-3 animate-spin text-primary" /> : null}
                    {!data.isLoading ? mapCoverage : null}
                  </p>
                  {locationStatus ? <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">{locationStatus}</p> : null}
                </div>
              </div>
              {data.error ? (
                <div className="flex items-center justify-between gap-2 px-1.5 text-[12px]" role="alert">
                  <span>Não foi possível carregar todos os imóveis.</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => void data.retry()}>Tentar de novo</Button>
                </div>
              ) : null}
              <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
                {listed.slice(0, listSize).map(({ property, point }) => (
                  <PropertyMapRow key={property.id} property={property} deal={selectedDeal ?? propertyDeal(property)} hasLocation={point !== null} selected={property.id === selectedId} onSelect={() => setSelectedId(property.id)} />
                ))}
                {listed.length > listSize ? <Button type="button" variant="ghost" size="sm" onClick={() => setListSize((size) => size + LIST_PAGE_SIZE)}>Mostrar mais imóveis</Button> : null}
                {!data.isLoading && !data.error && listed.length === 0 ? (
                  <p className="flex flex-col items-center gap-2 px-4 py-10 text-center text-[12px] font-light text-[var(--app-text-tertiary)]">
                    <MapPinOff strokeWidth={1.5} className="h-5 w-5" /> {data.total ? "Nenhum imóvel nesta parte do mapa." : "Nenhum imóvel encontrado."}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {layer === "properties" && selected ? (
            <PropertyMapDetail
              className={cn("absolute z-[600]", isMobile ? "inset-x-3 bottom-3 max-h-[70%] overflow-y-auto" : "bottom-3 right-3 top-16 w-[340px] overflow-y-auto")}
              property={selected}
              deal={detailDeal}
              precision={selectedPoint?.precision ?? null}
              neighborhood={selectedStat}
              onClose={() => setSelectedId(null)}
              onCopy={() => void copyMessage(null, [selected])}
            />
          ) : null}

          {layer === "price" ? (
            <NeighborhoodPricePanel
              className={cn("absolute z-[600]", isMobile ? "inset-x-3 bottom-3 max-h-[45%]" : "bottom-3 right-3 top-16 w-[340px]")}
              stats={stats}
              deal={statsDeal}
              selectedKey={areaKey ?? stats[0]?.key ?? null}
              onSelect={setAreaKey}
            />
          ) : null}

        </div>
      </div>
    </AppLayout>
  );
}
