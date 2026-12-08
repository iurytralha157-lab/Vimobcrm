"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AlertCircle, BedDouble, Building2, Car, Check, ExternalLink, MapPin, MessageCircle, Ruler } from "lucide-react";
import type { PropertyWithCapabilities } from "@/lib/api/properties";
import { getSafePropertyImageSource } from "@/lib/property-media";
import { PROPERTY_STATUS_LABELS, propertyStatusKind } from "@/components/features/properties/property-display";
import { PropertyChip } from "@/components/features/properties/property-ui";
import {
  formatShortMoney,
  propertyArea,
  propertyDealPrice,
  propertyTypeName,
  type PropertyDeal,
  type PropertyMatch,
} from "@/lib/properties/property-match";
import { cn } from "@/lib/utils";

export function propertyCover(property: PropertyWithCapabilities) {
  const fallback = Array.isArray(property.fotos) && typeof property.fotos[0] === "string" ? property.fotos[0] : null;
  return getSafePropertyImageSource(property.imagem_principal, fallback);
}

export function propertyDisplayTitle(property: PropertyWithCapabilities) {
  return property.title?.trim() || [propertyTypeName(property), property.quartos ? `${property.quartos} quartos` : null].filter(Boolean).join(" ") || "Imóvel";
}

export function PropertyPhoto({ property, className, sizes, children }: { property: PropertyWithCapabilities; className?: string; sizes: string; children?: React.ReactNode }) {
  const source = propertyCover(property);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <div className={cn("relative overflow-hidden bg-[var(--app-surface-soft)]", className)}>
      {source && failed !== source ? (
        <Image src={source} alt="" fill sizes={sizes} className="object-cover" unoptimized loading="lazy" onError={() => setFailed(source)} />
      ) : (
        <div className="flex h-full w-full items-center justify-center"><Building2 className="h-8 w-8 text-[var(--app-text-tertiary)] opacity-40" aria-hidden="true" /></div>
      )}
      {children}
    </div>
  );
}

export function MatchBadge({ score, className }: { score: number | null; className?: string }) {
  if (score === null) return null;
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full bg-[var(--app-surface-solid)]/95 px-2 text-[11px] font-normal text-[var(--app-text-primary)]", className)}>
      <i className={cn("h-1.5 w-1.5 rounded-full", score >= 85 ? "bg-emerald-500" : score >= 70 ? "bg-amber-500" : "bg-[var(--app-text-tertiary)]")} />
      {score}% combina
    </span>
  );
}

export function MatchReasons({ match, limit = 4 }: { match: PropertyMatch; limit?: number }) {
  const checks = [...match.checks].sort((left, right) => (left.state === "ok" ? 1 : 0) - (right.state === "ok" ? 1 : 0)).slice(0, limit);
  if (checks.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {checks.map((check) => (
        <span
          key={check.key}
          className={cn(
            "inline-flex h-5 items-center gap-1 rounded-[4px] px-1.5 text-[10.5px] font-light",
            check.state === "ok" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
            check.state === "near" && "bg-amber-500/10 text-amber-700 dark:text-amber-300",
            check.state === "miss" && "bg-rose-500/10 text-rose-700 dark:text-rose-300",
          )}
        >
          {check.state === "ok" ? <Check strokeWidth={2} className="h-2.5 w-2.5" /> : <AlertCircle strokeWidth={2} className="h-2.5 w-2.5" />}
          {check.label}
        </span>
      ))}
    </div>
  );
}

export function PropertyMatchCard({
  property,
  match,
  deal,
  selected,
  onToggle,
  onSend,
  canSend,
}: {
  property: PropertyWithCapabilities;
  match: PropertyMatch;
  deal: PropertyDeal;
  selected: boolean;
  onToggle: () => void;
  onSend: () => void;
  canSend: boolean;
}) {
  const price = propertyDealPrice(property, deal);
  const area = propertyArea(property);
  const status = propertyStatusKind(property.status);
  const perSquareMeter = price && area && deal === "venda" ? Math.round(price / area) : null;
  return (
    <article className="flex flex-col gap-2.5 rounded-[8px] bg-[var(--app-surface-solid)] p-2">
      <PropertyPhoto property={property} sizes="(max-width: 768px) 100vw, 25vw" className="h-[150px] rounded-[6px]">
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={selected ? "Desmarcar imóvel" : "Marcar imóvel para enviar"}
          onClick={onToggle}
          className={cn(
            "absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-[6px] bg-[var(--app-surface-solid)]/95 text-primary-foreground",
            selected && "bg-primary",
          )}
        >
          {selected ? <Check strokeWidth={2.4} className="h-3.5 w-3.5" /> : null}
        </button>
        <MatchBadge score={match.score} className="absolute right-2 top-2" />
      </PropertyPhoto>
      <div className="flex flex-1 flex-col gap-1.5 px-1 pb-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[16px] font-normal">{price ? `${formatShortMoney(price)}${deal === "locacao" ? "/mês" : ""}` : "Sem preço"}</span>
          {perSquareMeter ? <span className="text-[11px] font-light text-[var(--app-text-tertiary)]">R$ {perSquareMeter.toLocaleString("pt-BR")}/m²</span> : null}
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <p className="min-w-0 flex-1 truncate text-[13px] font-normal">{propertyDisplayTitle(property)}</p>
          {status !== "available" && <PropertyChip className="shrink-0">{PROPERTY_STATUS_LABELS[status]}</PropertyChip>}
        </div>
        <p className="flex items-center gap-1 truncate text-[11.5px] font-light text-[var(--app-text-tertiary)]">
          <MapPin strokeWidth={1.5} className="h-3 w-3 shrink-0" />
          {[property.bairro, property.code].filter(Boolean).join(" · ") || "Sem bairro"}
        </p>
        <div className="flex gap-3 text-[11.5px] font-light text-[var(--app-text-secondary)]">
          {property.quartos ? <span className="flex items-center gap-1"><BedDouble strokeWidth={1.5} className="h-3.5 w-3.5" />{property.quartos}</span> : null}
          {property.vagas ? <span className="flex items-center gap-1"><Car strokeWidth={1.5} className="h-3.5 w-3.5" />{property.vagas}</span> : null}
          {area ? <span className="flex items-center gap-1"><Ruler strokeWidth={1.5} className="h-3.5 w-3.5" />{Math.round(area)} m²</span> : null}
        </div>
        <MatchReasons match={match} />
        <div className="mt-auto flex gap-1.5 pt-1">
          {canSend ? (
            <button type="button" onClick={onSend} className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[6px] bg-primary/10 text-[12px] font-normal text-primary hover:bg-primary/15">
              <MessageCircle strokeWidth={1.5} className="h-3.5 w-3.5" /> Enviar
            </button>
          ) : null}
          <Link href={`/properties/${property.id}`} className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[6px] bg-[var(--app-surface-soft)] text-[12px] font-light hover:bg-[var(--app-surface-hover)]">
            <ExternalLink strokeWidth={1.5} className="h-3.5 w-3.5" /> Ver ficha
          </Link>
        </div>
      </div>
    </article>
  );
}
