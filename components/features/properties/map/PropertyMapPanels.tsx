"use client";

import Link from "next/link";
import { BedDouble, Car, Copy, ExternalLink, Info, MapPin, Ruler, X } from "lucide-react";
import type { PropertyWithCapabilities } from "@/lib/api/properties";
import type { PointPrecision } from "@/lib/properties/property-geo";
import {
  formatShortMoney,
  propertyArea,
  propertyDealPrice,
  type NeighborhoodPriceStat,
  type PropertyDeal,
} from "@/lib/properties/property-match";
import { cn } from "@/lib/utils";
import { PropertyPhoto, propertyDisplayTitle } from "@/components/features/properties/search/PropertyMatchCard";

const PRECISION_NOTE: Record<PointPrecision, string | null> = {
  exact: null,
  condominium: "Posição do condomínio",
  neighborhood: "Posição aproximada pelo bairro",
  city: "Posição aproximada pela cidade",
};

export function priceLabel(property: PropertyWithCapabilities, deal: PropertyDeal) {
  const price = propertyDealPrice(property, deal);
  return price ? `${formatShortMoney(price)}${deal === "locacao" ? "/mês" : ""}` : "Sem preço";
}

export function perSquareMeterLabel(value: number) {
  return `R$ ${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(value / 1000)} mil/m²`;
}

export function PropertyMapRow({
  property,
  deal,
  hasLocation,
  selected,
  onSelect,
}: {
  property: PropertyWithCapabilities;
  deal: PropertyDeal;
  hasLocation: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const area = propertyArea(property);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn("flex w-full gap-2.5 rounded-[8px] p-1.5 text-left transition-colors hover:bg-[var(--app-surface-hover)]", selected && "bg-primary/10 hover:bg-primary/10")}
    >
      <PropertyPhoto property={property} sizes="80px" className="h-[60px] w-[72px] shrink-0 rounded-[6px]" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5">
        <span className="text-[13px] font-normal">{priceLabel(property, deal)}</span>
        <span className="truncate text-[12px] font-light">{propertyDisplayTitle(property)}</span>
        <span className="truncate text-[11px] font-light text-[var(--app-text-tertiary)]">
          {[property.bairro, property.quartos ? `${property.quartos} qts` : null, area ? `${Math.round(area)} m²` : null].filter(Boolean).join(" · ")}
        </span>
        {!hasLocation ? <span className="text-[11px] text-[var(--app-text-tertiary)]">Sem ponto no mapa</span> : null}
      </span>
    </button>
  );
}

export function PropertyMapDetail({
  property,
  deal,
  precision,
  neighborhood,
  onClose,
  onCopy,
  className,
}: {
  property: PropertyWithCapabilities;
  deal: PropertyDeal;
  precision: PointPrecision | null;
  neighborhood: NeighborhoodPriceStat | null;
  onClose: () => void;
  onCopy: () => void;
  className?: string;
}) {
  const price = propertyDealPrice(property, deal);
  const area = propertyArea(property);
  const perSquareMeter = price && area ? Math.round(price / area) : null;
  const difference = perSquareMeter && neighborhood && neighborhood.count >= 2 ? Math.round(((perSquareMeter - neighborhood.medianPerSquareMeter) / neighborhood.medianPerSquareMeter) * 100) : null;
  const note = precision ? PRECISION_NOTE[precision] : "Localização indisponível";
  const position = difference === null ? 50 : Math.max(6, Math.min(94, 50 + difference * 1.5));
  return (
    <aside className={cn("flex flex-col gap-3 rounded-[8px] bg-[var(--app-surface-solid)] p-2.5", className)}>
      <PropertyPhoto property={property} sizes="340px" className="h-[170px] shrink-0 rounded-[6px]">
        <button type="button" onClick={onClose} aria-label="Fechar" className="absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-[6px] bg-[var(--app-surface-solid)]/95 hover:bg-[var(--app-surface-solid)]">
          <X strokeWidth={1.5} className="h-4 w-4" />
        </button>
      </PropertyPhoto>
      <div className="flex flex-col gap-0.5 px-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[22px] font-light tracking-tight">{priceLabel(property, deal)}</span>
          {perSquareMeter && deal === "venda" ? <span className="text-[11px] font-light text-[var(--app-text-tertiary)]">R$ {perSquareMeter.toLocaleString("pt-BR")}/m²</span> : null}
        </div>
        <span className="text-[14px] font-normal">{propertyDisplayTitle(property)}</span>
        <span className="flex items-center gap-1 text-[11.5px] font-light text-[var(--app-text-tertiary)]">
          <MapPin strokeWidth={1.5} className="h-3 w-3" /> {[property.bairro, property.cidade, property.code].filter(Boolean).join(" · ")}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {[
          { icon: BedDouble, value: property.quartos, label: "quartos" },
          { icon: Car, value: property.vagas, label: "vagas" },
          { icon: Ruler, value: area ? Math.round(area) : null, label: "m²" },
        ].map(({ icon: Icon, value, label }) => (
          <div key={label} className="flex flex-col items-center gap-0.5 rounded-[6px] bg-[var(--app-surface-soft)] py-2">
            <Icon strokeWidth={1.5} className="h-3.5 w-3.5 text-[var(--app-text-tertiary)]" />
            <span className="text-[14px] font-normal">{value ?? "—"}</span>
            <span className="text-[10px] font-light text-[var(--app-text-tertiary)]">{label}</span>
          </div>
        ))}
      </div>
      {difference !== null && neighborhood ? (
        <div className="flex flex-col gap-2 rounded-[6px] bg-[var(--app-surface-soft)] px-3 py-2.5">
          <div className="flex items-center justify-between gap-2 text-[11.5px] font-light">
            <span>Preço do m² em {neighborhood.name}</span>
            <span className={cn("rounded-full px-2 py-0.5 text-[10.5px]", difference <= 0 ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-amber-500/10 text-amber-700 dark:text-amber-300")}>
              {difference === 0 ? "na média" : `${Math.abs(difference)}% ${difference < 0 ? "abaixo" : "acima"}`}
            </span>
          </div>
          <div className="relative h-3">
            <div className="absolute inset-x-0 top-1 h-1 rounded-full bg-gradient-to-r from-emerald-500/30 via-[var(--app-surface-hover)] to-amber-500/30" />
            <span className="absolute top-[-1px] h-3.5 w-px bg-[var(--app-text-primary)]" style={{ left: "50%" }} />
            <span className="absolute top-0 h-3 w-3 -translate-x-1/2 rounded-full bg-primary ring-2 ring-[var(--app-surface-soft)]" style={{ left: `${position}%` }} />
          </div>
          <div className="flex justify-between text-[10.5px] font-light text-[var(--app-text-tertiary)]">
            <span>este R$ {perSquareMeter?.toLocaleString("pt-BR")}</span>
            <span>média R$ {neighborhood.medianPerSquareMeter.toLocaleString("pt-BR")} ({neighborhood.count})</span>
          </div>
        </div>
      ) : null}
      {note ? (
        <p className="flex items-center gap-1.5 px-1 text-[11px] font-light text-[var(--app-text-tertiary)]">
          <Info strokeWidth={1.5} className="h-3.5 w-3.5" /> {note}. Marque o ponto exato no cadastro do imóvel.
        </p>
      ) : null}
      <div className="mt-auto flex gap-1.5">
        <Link href={`/properties/${property.id}`} className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-primary text-[13px] font-normal text-primary-foreground hover:bg-primary/90">
          <ExternalLink strokeWidth={1.5} className="h-4 w-4" /> Ver ficha
        </Link>
        <button type="button" onClick={onCopy} className="flex h-10 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--app-surface-soft)] px-3 text-[12.5px] font-light hover:bg-[var(--app-surface-hover)]">
          <Copy strokeWidth={1.5} className="h-4 w-4" /> Copiar mensagem
        </button>
      </div>
    </aside>
  );
}

export function NeighborhoodPricePanel({
  stats,
  selectedKey,
  onSelect,
  deal,
  className,
}: {
  stats: NeighborhoodPriceStat[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  deal: PropertyDeal;
  className?: string;
}) {
  const selected = stats.find((stat) => stat.key === selectedKey) ?? stats[0] ?? null;
  const max = stats[0]?.medianPerSquareMeter ?? 1;
  return (
    <aside className={cn("flex flex-col gap-3 rounded-[8px] bg-[var(--app-surface-solid)] p-4", className)}>
      {selected ? (
        <div>
          <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">{selected.name} · {selected.count} {selected.count === 1 ? "imóvel" : "imóveis"} com preço e área</p>
          <p className="mt-1 text-[26px] font-light tracking-tight">
            R$ {selected.medianPerSquareMeter.toLocaleString("pt-BR")} <span className="text-[13px] text-[var(--app-text-tertiary)]">por m²{deal === "locacao" ? " ao mês" : ""}</span>
          </p>
          <p className="text-[12px] font-light text-[var(--app-text-secondary)]">Preço médio {deal === "locacao" ? "do aluguel" : "de venda"}: {formatShortMoney(selected.averagePrice)}</p>
        </div>
      ) : (
        <p className="text-[13px] font-light text-[var(--app-text-secondary)]">Nenhum bairro com preço e área cadastrados nesse filtro.</p>
      )}
      {stats.length > 0 ? (
        <>
          <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">Todos os bairros</p>
          <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
            {stats.map((stat) => (
              <button
                key={stat.key}
                type="button"
                onClick={() => onSelect(stat.key)}
                className={cn("flex items-center gap-2 rounded-[6px] px-1.5 py-1.5 text-left text-[12px] font-light hover:bg-[var(--app-surface-hover)]", stat.key === selected?.key && "bg-primary/10 hover:bg-primary/10")}
              >
                <span className="w-[100px] truncate">{stat.name}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--app-surface-soft)]">
                  <i className="block h-full rounded-full bg-primary/60" style={{ width: `${Math.max(6, (stat.medianPerSquareMeter / max) * 100)}%` }} />
                </span>
                <span className="w-[86px] text-right font-normal">{perSquareMeterLabel(stat.medianPerSquareMeter).replace(" mil/m²", " mil")}</span>
              </button>
            ))}
          </div>
        </>
      ) : null}
      <p className="text-[10.5px] font-light leading-4 text-[var(--app-text-tertiary)]">
        Mediana do preço {deal === "locacao" ? "de locação" : "de venda"} por área útil dos imóveis deste recorte.
      </p>
    </aside>
  );
}
