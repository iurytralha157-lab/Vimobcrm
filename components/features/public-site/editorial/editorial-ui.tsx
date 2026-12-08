import type { PublicProperty, PublicSiteConfig } from "@/lib/api/public-site-server";
import { getSiteTitle, normalizePublicImageUrl } from "../public-site-utils";

export function WhatsAppGlyph({ size = 18 }: Readonly<{ size?: number }>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z" />
    </svg>
  );
}

export function HeartGlyph({ size = 18 }: Readonly<{ size?: number }>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />
    </svg>
  );
}

export function SearchGlyph({ size = 18 }: Readonly<{ size?: number }>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function SlidersGlyph({ size = 16 }: Readonly<{ size?: number }>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </svg>
  );
}

/** Cidade usada nos títulos ("Imóveis à venda em …"). */
export function getSitePlace(site: PublicSiteConfig) {
  return site.city?.trim() || "sua região";
}

export function getSiteBrand(site: PublicSiteConfig) {
  return getSiteTitle(site);
}

export function formatCompactPrice(value: number | null | undefined) {
  if (!value || value <= 0 || !Number.isFinite(value)) return "Consulte";
  if (value >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} mi`;
  }
  if (value >= 10_000) {
    return `R$ ${(value / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil`;
  }
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}

export function buildSpecsLine(property: PublicProperty) {
  const parts: string[] = [];
  if (property.quartos) parts.push(`${property.quartos} ${property.quartos === 1 ? "quarto" : "quartos"}`);
  if (property.suites) parts.push(`${property.suites} ${property.suites === 1 ? "suíte" : "suítes"}`);
  if (property.vagas) parts.push(`${property.vagas} ${property.vagas === 1 ? "vaga" : "vagas"}`);
  const area = property.area_construida || property.area_total;
  if (area) parts.push(`${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(area)} m²`);
  return parts.join(" · ");
}

export function getShortLocation(property: PublicProperty) {
  return [property.bairro, property.cidade].filter(Boolean).join(", ");
}

export function getPropertyPhotos(property: PublicProperty) {
  return Array.from(
    new Set(
      [property.imagem_principal, ...(property.fotos || []), ...(property.image_urls || [])]
        .map((image) => normalizePublicImageUrl(image))
        .filter(Boolean),
    ),
  );
}

export function isRentOnly(property: PublicProperty) {
  return Boolean(property.valor_aluguel && !property.valor_venda);
}

export function uniqueNeighborhoods(properties: PublicProperty[], limit = 10) {
  const seen = new Map<string, number>();
  properties.forEach((property) => {
    const name = property.bairro?.trim();
    if (!name) return;
    seen.set(name, (seen.get(name) || 0) + 1);
  });
  return Array.from(seen.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name]) => name);
}
