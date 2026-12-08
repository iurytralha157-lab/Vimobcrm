/* eslint-disable @next/next/no-img-element */

import Link from "next/link";

import type { PublicProperty, PublicSiteConfig } from "@/lib/api/public-site-server";
import { FavoriteButton } from "../FavoriteButton";
import {
  buildSiteHref,
  formatPrice,
  getPropertyCode,
  getPropertyPrice,
  getPropertyTitle,
} from "../public-site-utils";
import { buildSpecsLine, getPropertyPhotos, getShortLocation, isRentOnly } from "./editorial-ui";

export function isLaunchProperty(property: PublicProperty) {
  const purpose = (property.finalidade || "").toLowerCase();
  return purpose.includes("lanc") || purpose.includes("lanç") || purpose === "launch";
}

export function getPurposeTag(property: PublicProperty) {
  if (isLaunchProperty(property)) return "Lançamento";
  if (isRentOnly(property)) return "Aluguel";
  if (property.valor_aluguel && property.valor_venda) return "Venda e aluguel";
  return "Venda";
}

export function EditorialPropertyCard({
  basePath,
  preferRental = false,
  property,
  site,
}: Readonly<{
  basePath: string;
  preferRental?: boolean;
  property: PublicProperty;
  site: PublicSiteConfig;
}>) {
  const title = getPropertyTitle(property);
  const code = getPropertyCode(property);
  const href = buildSiteHref(basePath, `/imoveis/${encodeURIComponent(code)}`);
  const photos = getPropertyPhotos(property);
  const image = photos[0];
  const rent = (preferRental && Boolean(property.valor_aluguel)) || isRentOnly(property);
  const price = rent ? property.valor_aluguel : getPropertyPrice(property);
  const launch = isLaunchProperty(property);
  const monthlyTotal = rent
    ? (property.valor_aluguel || 0) + (property.valor_condominio || 0) + (property.iptu || 0)
    : 0;
  const extra = rent
    ? monthlyTotal > (property.valor_aluguel || 0) ? `Total ${formatPrice(monthlyTotal)}` : ""
    : property.valor_condominio
      ? `Cond. ${formatPrice(property.valor_condominio)}`
      : property.aceita_financiamento ? "Aceita financiamento" : "";

  return (
    <article className="ed-card ed-rv">
      <div className="ed-ph">
        {image ? (
          <img src={image} alt={`Foto principal de ${title}`} loading="lazy" decoding="async" />
        ) : (
          <span className="ed-ph-empty ed-mono">Sem foto</span>
        )}
        <Link href={href} aria-label={`Ver detalhes de ${title}`} style={{ position: "absolute", inset: 0, zIndex: 1 }} />
        <div style={{ position: "absolute", left: 12, top: 12, zIndex: 2, display: "flex", gap: 6, pointerEvents: "none" }}>
          <span className="ed-tag">{preferRental && rent ? "Aluguel" : getPurposeTag(property)}</span>
          {property.exclusividade ? <span className="ed-tag ed-tag-ac">Exclusivo</span> : property.destaque ? <span className="ed-tag ed-tag-ac">Destaque</span> : null}
        </div>
        <FavoriteButton className="ed-fav" organizationId={site.organization_id} propertyId={property.id} />
        {photos.length > 1 ? (
          <span className="ed-mono" style={{ position: "absolute", left: 12, bottom: 12, zIndex: 2, color: "#fff", pointerEvents: "none" }}>
            {photos.length} fotos
          </span>
        ) : null}
        <span className="ed-go" aria-hidden="true">→</span>
      </div>
      <Link href={href} style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
        <span className="ed-mono ed-muted ed-t1">{[code, property.tipo_imovel].filter(Boolean).join(" · ")}</span>
        <span className="ed-t1" style={{ fontSize: 16, fontWeight: 400, lineHeight: 1.35 }}>{title}</span>
        <span className="ed-t1 ed-muted" style={{ fontSize: 13 }}>{getShortLocation(property) || " "}</span>
        <span className="ed-specs">{buildSpecsLine(property) || " "}</span>
        <span className="ed-price-row">
          <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
            <span className="ed-muted" style={{ fontSize: 11, minHeight: 14 }}>{launch && !rent ? "A partir de" : ""}</span>
            <span style={{ whiteSpace: "nowrap" }}>
              <span className="ed-serif" style={{ fontSize: 26 }}>{formatPrice(price)}</span>
              {rent ? <span className="ed-muted" style={{ fontSize: 12 }}> /mês</span> : null}
            </span>
          </span>
          <span className="ed-t1 ed-muted" style={{ fontSize: 12, paddingBottom: 5 }}>{extra}</span>
        </span>
      </Link>
    </article>
  );
}
