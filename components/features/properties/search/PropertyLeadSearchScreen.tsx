"use client";

import { useState } from "react";
import { Loader2, MessageCircle, RefreshCw, SearchX, SlidersHorizontal } from "lucide-react";
import { AppLayout } from "@/components/shared/layout/AppLayout";
import { PropertyFilterSheet } from "@/components/features/properties/PropertyFilterSheet";
import { PropertySectionTabs } from "@/components/features/properties/PropertySectionTabs";
import { Button } from "@/components/ui/button";
import { useLead } from "@/hooks/use-leads";
import { useProperty } from "@/hooks/use-properties";
import { usePropertyMatchSearch } from "@/hooks/properties/use-property-match-search";
import { useSendPropertiesToLead } from "@/hooks/properties/use-send-properties";
import { useTenantQueryAccessSignature } from "@/hooks/shared/use-tenant-query-access-signature";
import {
  EMPTY_PROPERTY_CRITERIA,
  criteriaFromLead,
  propertyDeal,
  type PropertySearchCriteria,
} from "@/lib/properties/property-match";
import { LeadSearchPicker, type PickedLead } from "@/components/features/properties/search/LeadSearchPicker";
import { PropertySearchForm } from "@/components/features/properties/search/PropertySearchForm";
import { PropertyMatchCard } from "@/components/features/properties/search/PropertyMatchCard";

type Draft = { leadKey: string; criteria: PropertySearchCriteria };

function countFilters(criteria: PropertySearchCriteria) {
  return [
    criteria.catalog,
    criteria.deal && criteria.catalog !== "rentals" && criteria.catalog !== "launches",
    criteria.types.length,
    criteria.neighborhoods.length,
    criteria.city,
    criteria.bedroomsMin,
    criteria.parkingMin,
    criteria.priceMin || criteria.priceMax,
    criteria.areaMin,
    criteria.needs.length,
  ].filter(Boolean).length;
}

export default function PropertyLeadSearchScreen() {
  const accessSignature = useTenantQueryAccessSignature();
  return <PropertyLeadSearch key={accessSignature} />;
}

/** Busca de imóvel para um lead: escolhe o lead, a busca vem preenchida e o resultado diz quanto combina. */
function PropertyLeadSearch() {
  const [lead, setLead] = useState<PickedLead | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterDraft, setFilterDraft] = useState<PropertySearchCriteria | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const send = useSendPropertiesToLead();

  const leadQuery = useLead(lead?.id ?? null);
  const interestPropertyId = lead ? (leadQuery.data?.interest_property_id || lead.interest_property_id || lead.property_id || null) : null;
  const propertyQuery = useProperty(interestPropertyId);
  const leadKey = lead?.id ?? "none";
  const leadReady = !lead || (!leadQuery.isLoading && (!interestPropertyId || !propertyQuery.isLoading));
  const fromLead = lead && leadReady
    ? criteriaFromLead(
      { faixa_valor_imovel: leadQuery.data?.faixa_valor_imovel, valor_interesse: leadQuery.data?.valor_interesse },
      propertyQuery.data ?? null,
    )
    : EMPTY_PROPERTY_CRITERIA;
  const criteria = draft?.leadKey === leadKey ? draft.criteria : fromLead;
  const pendingCriteria = filterDraft ?? criteria;
  const invalidPriceRange = pendingCriteria.priceMin != null && pendingCriteria.priceMax != null
    && pendingCriteria.priceMin > pendingCriteria.priceMax;

  const search = usePropertyMatchSearch(criteria, { enabled: leadReady, activeOnly: Boolean(lead) });
  const results = search.ranked;
  const selected = results.filter((item) => selectedIds.includes(item.property.id)).map((item) => item.property);
  const firstName = lead?.name.split(" ")[0] ?? null;
  const isLoading = !leadReady || search.isLoading;
  const resultLabel = results.length === 1 ? "imóvel" : "imóveis";
  const matchLabel = firstName ? ` ${results.length === 1 ? "combina" : "combinam"} com ${firstName}` : "";
  const changeFiltersOpen = (open: boolean) => {
    setFiltersOpen(open);
    setFilterDraft(null);
  };

  const pickLead = (next: PickedLead) => {
    setLead(next);
    setSelectedIds([]);
  };
  const clearLead = () => {
    setLead(null);
    setSelectedIds([]);
  };
  const toggle = (id: string) => setSelectedIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  return (
    <AppLayout title="Buscar imóvel">
      <div className="animate-in space-y-3">
        <PropertySectionTabs activeSection="search" />

        <div className="app-toolbar flex min-w-0 items-center justify-between gap-2 p-2">
          <div className="flex min-w-0 items-center gap-2">
            <LeadSearchPicker lead={lead} onPick={pickLead} onClear={clearLead} className="min-w-0" />
            {lead && !leadReady ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" aria-label="Lendo o que o lead pediu" /> : null}
          </div>
          <PropertyFilterSheet
            open={filtersOpen}
            onOpenChange={changeFiltersOpen}
            activeCount={countFilters(criteria)}
          >
            <div className="flex h-full min-h-0 flex-col">
              <h2 className="flex shrink-0 items-center gap-2 px-4 py-3 text-[14px] font-normal">
                <SlidersHorizontal className="h-4 w-4 text-[var(--app-text-secondary)]" aria-hidden="true" />
                Filtros
              </h2>
              <div className="app-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-3">
                <PropertySearchForm criteria={pendingCriteria} onChange={setFilterDraft} />
              </div>
              {invalidPriceRange && (
                <p className="px-4 pt-2 text-[12px] text-destructive" role="alert">O valor máximo deve ser maior ou igual ao mínimo.</p>
              )}
              <div className="flex shrink-0 items-center justify-end gap-2 px-4 py-3">
                <Button type="button" variant="ghost" size="sm" onClick={() => setFilterDraft(EMPTY_PROPERTY_CRITERIA)} className="h-8 rounded-[6px] text-[12px] font-light">
                  Limpar
                </Button>
                <Button type="button" size="sm" disabled={invalidPriceRange || !leadReady} className="h-8 rounded-[6px] text-[12px] font-light" onClick={() => {
                  setDraft({ leadKey, criteria: pendingCriteria });
                  changeFiltersOpen(false);
                }}>
                  Aplicar filtros
                </Button>
              </div>
            </div>
          </PropertyFilterSheet>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-[15px] font-normal">
              {isLoading ? "Buscando imóveis…" : `${results.length} ${resultLabel}${matchLabel}`}
              {search.isFetching && !isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> : null}
            </h2>
            {!isLoading && search.limited && (
              <p className="text-[11px] font-light text-[var(--app-text-secondary)]">Refine os filtros para ver outros imóveis.</p>
            )}
          </div>
          <span className="flex-1" />
          {selected.length > 0 ? (
            <>
              <button type="button" onClick={() => setSelectedIds([])} className="text-[12px] font-light text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]">
                {selected.length} {selected.length === 1 ? "marcado" : "marcados"} · desmarcar
              </button>
              <button type="button" onClick={() => void send(lead, selected)} className="flex h-9 items-center gap-1.5 rounded-[8px] bg-primary px-3.5 text-[12.5px] font-normal text-primary-foreground hover:bg-primary/90">
                <MessageCircle strokeWidth={1.5} className="h-4 w-4" />
                {lead ? `Enviar ${selected.length} para ${firstName}` : `Copiar mensagem com ${selected.length}`}
              </button>
            </>
          ) : null}
        </div>

        {search.error ? (
          <div className="flex items-center gap-3 rounded-[8px] bg-[var(--app-surface-soft)] p-4">
            <p className="flex-1 text-[13px] font-light">Não foi possível buscar os imóveis agora.</p>
            <button type="button" onClick={search.refetch} className="flex h-8 items-center gap-1.5 rounded-[6px] bg-[var(--app-surface-solid)] px-3 text-[12px] font-light hover:bg-[var(--app-surface-hover)]">
              <RefreshCw strokeWidth={1.5} className="h-3.5 w-3.5" /> Tentar de novo
            </button>
          </div>
        ) : !isLoading && results.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-[8px] bg-[var(--app-surface-soft)] px-4 py-12 text-center">
            <SearchX strokeWidth={1.5} className="h-6 w-6 text-[var(--app-text-tertiary)]" />
            <p className="text-[14px] font-normal">{lead ? "Nenhum imóvel ativo combina com essa busca" : "Nenhum imóvel encontrado"}</p>
            <p className="text-[12px] font-light text-[var(--app-text-tertiary)]">Tire um bairro, aumente o valor ou diminua os quartos.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {results.map(({ property, match }) => (
              <PropertyMatchCard
                key={property.id}
                property={property}
                match={match}
                deal={criteria.deal ?? propertyDeal(property)}
                selected={selectedIds.includes(property.id)}
                onToggle={() => toggle(property.id)}
                onSend={() => void send(lead, [property])}
                canSend={Boolean(lead)}
              />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
