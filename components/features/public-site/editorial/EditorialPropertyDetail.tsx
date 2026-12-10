import type { ReactNode } from "react";
import Link from "next/link";

import type { PublicProperty, PublicSiteConfig } from "@/lib/api/public-site-server";
import { FavoriteButton } from "../FavoriteButton";
import { PublicContactForm } from "../PublicContactForm";
import { PublicContactLeadDialog } from "../PublicContactLeadDialog";
import {
  buildSiteHref,
  formatPrice,
  getPropertyCode,
  getPropertyLocation,
  getPropertyPrice,
  getPropertyTitle,
  getPublicMediaEmbedUrl,
  getSiteTitle,
} from "../public-site-utils";
import { EditorialGallery } from "./EditorialGallery";
import { EditorialPropertyCard, getPurposeTag, isLaunchProperty } from "./EditorialPropertyCard";
import { EditorialReadMore } from "./EditorialReadMore";
import { getEditorialColors } from "./editorial-theme";
import { WhatsAppGlyph, getPropertyPhotos, isRentOnly } from "./editorial-ui";

export function EditorialPropertyDetail({
  basePath,
  property,
  relatedProperties = [],
  site,
}: Readonly<{
  basePath: string;
  property: PublicProperty;
  relatedProperties?: PublicProperty[];
  site: PublicSiteConfig;
}>) {
  const href = (path: string) => buildSiteHref(basePath, path);
  const colors = getEditorialColors(site);
  const title = getPropertyTitle(property);
  const code = getPropertyCode(property);
  const location = getPropertyLocation(property);
  const photos = getPropertyPhotos(property);
  const rent = isRentOnly(property);
  const launch = isLaunchProperty(property);
  const embedUrl = getPublicMediaEmbedUrl(property.video_imovel, property.tour_virtual);
  const mapSrc = location ? `https://www.google.com/maps?q=${encodeURIComponent(location)}&output=embed` : "";
  const contactMessage = `Olá, vim pelo site e tenho interesse no imóvel ${title}${code ? ` (ref. ${code})` : ""}. Gostaria de receber mais informações.`;
  const privacyHref = href("/politica-de-privacidade");
  const listHref = href(rent ? "/imoveis?finalidade=locacao" : launch ? "/imoveis?finalidade=lancamento" : "/imoveis?finalidade=venda");
  const listLabel = rent ? "Imóveis para alugar" : launch ? "Lançamentos" : "Imóveis à venda";
  const stats = buildStats(property);
  const features = buildFeatures(property);
  const proximities = (property.proximidades || []).map((item) => item.trim()).filter(Boolean);
  const values = [
    { label: "Condomínio", value: property.valor_condominio, suffix: " /mês" },
    { label: "IPTU", value: property.iptu, suffix: "" },
    { label: "ITR", value: property.valor_itr, suffix: "" },
    { label: "Seguro incêndio", value: property.seguro_incendio, suffix: "" },
    { label: "Taxa de serviço", value: property.taxa_de_servico, suffix: "" },
  ].filter((item) => typeof item.value === "number" && item.value > 0);
  const monthlyTotal = rent ? (property.valor_aluguel || 0) + (property.valor_condominio || 0) + (property.iptu || 0) : 0;
  const conditions = [
    property.aceita_financiamento ? "Aceita financiamento" : "",
    property.usou_fgts ? "Aceita FGTS" : "",
    property.aceita_permuta ? "Aceita permuta" : "",
  ].filter(Boolean);
  const titleWords = title.trim().split(/\s+/);
  const titleHead = titleWords.length > 3 ? titleWords.slice(0, -2).join(" ") : title;
  const titleTail = titleWords.length > 3 ? titleWords.slice(-2).join(" ") : "";
  let sectionNumber = 0;
  const nextNumber = () => String(++sectionNumber).padStart(2, "0");

  return (
    <article>
      <section style={{ padding: "124px 0 28px" }}>
        <div className="ed-wrap" style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <nav className="ed-mono ed-muted" aria-label="Você está em">
            <Link href={href("/")}><span className="ed-ul">Início</span></Link> / <Link href={listHref}><span className="ed-ul">{listLabel}</span></Link>
            {property.bairro ? <> / {property.bairro}</> : null} / {code}
          </nav>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 24, flexWrap: "wrap" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 900, minWidth: 0 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span className="ed-tag" style={{ background: "var(--ed-ink)", color: "var(--ed-paper)" }}>{getPurposeTag(property)}</span>
                {property.exclusividade ? <span className="ed-tag ed-tag-ac">Exclusivo</span> : null}
                <span className="ed-tag ed-tag-soft">Ref. {code}</span>
              </div>
              <h1 className="ed-serif ed-h2" style={{ margin: 0, fontSize: 46, lineHeight: 1.05 }}>
                <span className="ed-lm"><span>{titleHead}{titleTail ? <> <em>{titleTail}</em></> : null}</span></span>
              </h1>
              {location ? <p className="ed-muted" style={{ margin: 0, fontSize: 15 }}>{location}</p> : null}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span className="ed-muted" style={{ fontSize: 13 }}>Salvar</span>
              <FavoriteButton className="ed-btn-line" organizationId={site.organization_id} propertyId={property.id} />
            </div>
          </div>
        </div>
      </section>

      <section>
        <div className="ed-wrap">
          <EditorialGallery hasTour={Boolean(property.tour_virtual)} hasVideo={Boolean(property.video_imovel)} images={photos} title={title} />
        </div>
      </section>

      {stats.length > 0 ? (
        <section style={{ paddingTop: 40 }}>
          <div className="ed-wrap">
            <div className="ed-g4" style={{ display: "grid", gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))`, borderTop: "1px solid var(--ed-line)", borderBottom: "1px solid var(--ed-line)" }}>
              {stats.map((stat) => (
                <div key={stat.label} style={{ padding: "24px 0" }}>
                  <div className="ed-serif" style={{ fontSize: 36, lineHeight: 1 }}>{stat.value}{stat.unit ? <span style={{ fontSize: 18 }}> {stat.unit}</span> : null}</div>
                  <div className="ed-mono ed-muted" style={{ marginTop: 8 }}>{stat.label}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section style={{ padding: "56px 0 100px" }}>
        <div className="ed-wrap ed-split" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 400px", gap: 64, alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 56, minWidth: 0 }}>
            <Block number={nextNumber()} title="Descrição">
              <EditorialReadMore text={property.descricao?.trim() || "Entre em contato para saber mais detalhes sobre este imóvel."} />
            </Block>

            {features.length > 0 ? (
              <Block number={nextNumber()} title="Características">
                <div className="ed-chips">
                  {features.map((item) => <span key={item} className="ed-chip" style={{ background: "var(--ed-paper2)", cursor: "default" }}>{item}</span>)}
                </div>
              </Block>
            ) : null}

            {proximities.length > 0 ? (
              <Block number={nextNumber()} title="Proximidades">
                <div className="ed-g2s" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "0 32px", fontSize: 15 }}>
                  {proximities.map((item) => <span key={item} style={{ padding: "14px 0", borderTop: "1px solid var(--ed-line)" }}>{item}</span>)}
                </div>
              </Block>
            ) : null}

            {embedUrl ? (
              <Block number={nextNumber()} title={property.tour_virtual && !property.video_imovel ? "Tour virtual" : "Vídeo"}>
                <div style={{ overflow: "hidden", borderRadius: 8, background: "var(--ed-paper3)" }}>
                  <iframe
                    src={embedUrl}
                    title={`Vídeo do imóvel ${title}`}
                    style={{ display: "block", width: "100%", aspectRatio: "16 / 9", border: 0 }}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                    loading="lazy"
                    referrerPolicy="strict-origin-when-cross-origin"
                    sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                  />
                </div>
              </Block>
            ) : null}

            {mapSrc ? (
              <Block number={nextNumber()} title="Localização">
                <div style={{ overflow: "hidden", borderRadius: 8, background: "var(--ed-paper3)" }}>
                  <iframe src={mapSrc} title={`Mapa aproximado de ${location}`} style={{ display: "block", width: "100%", height: 380, border: 0 }} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                </div>
                <span className="ed-mono ed-muted">Localização aproximada · {location}</span>
              </Block>
            ) : null}
          </div>

          <aside style={{ position: "sticky", top: 112, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ background: "#fff", borderRadius: 8, padding: 28, display: "flex", flexDirection: "column", gap: 18 }}>
              <div>
                <span className="ed-mono ed-muted">{launch ? "A partir de" : rent ? "Aluguel" : "Valor de venda"}</span>
                <div className="ed-serif" style={{ fontSize: 44, lineHeight: 1.05, whiteSpace: "nowrap" }}>
                  {formatPrice(getPropertyPrice(property))}
                  {rent ? <span className="ed-muted" style={{ fontSize: 16 }}> /mês</span> : null}
                </div>
                {property.valor_venda && property.valor_aluguel ? (
                  <div className="ed-muted" style={{ fontSize: 13, marginTop: 4 }}>ou aluguel de {formatPrice(property.valor_aluguel)} /mês</div>
                ) : null}
              </div>
              {values.length > 0 || monthlyTotal ? (
                <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: 10, fontSize: 14, borderTop: "1px solid var(--ed-line)", paddingTop: 16 }}>
                  {values.map((item) => (
                    <div key={item.label} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                      <dt className="ed-muted">{item.label}</dt>
                      <dd style={{ margin: 0 }}>{formatPrice(item.value)}{item.suffix}</dd>
                    </div>
                  ))}
                  {rent && monthlyTotal > (property.valor_aluguel || 0) ? (
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontWeight: 400 }}>
                      <dt>Total do mês</dt>
                      <dd style={{ margin: 0 }}>{formatPrice(monthlyTotal)}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
              {conditions.length > 0 ? (
                <div className="ed-chips">{conditions.map((item) => <span key={item} className="ed-tag ed-tag-soft">{item}</span>)}</div>
              ) : null}
              <a className="ed-btn ed-btn-ac" href="#ed-contato-imovel">Agendar uma visita <span className="ed-arr">→</span></a>
              {site.whatsapp ? (
                <PublicContactLeadDialog extras={site.extras}
                  className="ed-btn ed-btn-wa"
                  defaultMessage={contactMessage}
                  organizationId={site.organization_id}
                  primaryColor="#25D366"
                  privacyHref={privacyHref}
                  propertyCode={code}
                  propertyId={property.id}
                  siteTitle={getSiteTitle(site)}
                  triggerLabel="Chamar no WhatsApp"
                  variant="button"
                />
              ) : null}
            </div>
            <div id="ed-contato-imovel" className="ed-form" style={{ background: "var(--ed-paper2)", borderRadius: 8, padding: 24, scrollMarginTop: 110 }}>
              <div style={{ fontSize: 15, fontWeight: 400, marginBottom: 12 }}>Prefere que a gente ligue?</div>
              <PublicContactForm extras={site.extras}
                defaultMessage={contactMessage}
                organizationId={site.organization_id}
                primaryColor={colors.accent}
                privacyHref={privacyHref}
                propertyCode={code}
                propertyId={property.id}
                siteTitle={getSiteTitle(site)}
              />
            </div>
          </aside>
        </div>
      </section>

      {relatedProperties.length > 0 ? (
        <section style={{ background: "var(--ed-paper2)", padding: "100px 0" }}>
          <div className="ed-wrap">
            <div className="ed-rv" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 24, flexWrap: "wrap", marginBottom: 44 }}>
              <h2 className="ed-serif ed-h2" style={{ margin: 0, fontSize: 40, lineHeight: 1.05 }}>Você também <em>pode gostar</em>.</h2>
              <Link href={property.bairro ? href(`/imoveis?bairro=${encodeURIComponent(property.bairro)}`) : listHref} style={{ fontSize: 14 }}>
                <span className="ed-ul">{property.bairro ? `Ver mais em ${property.bairro}` : "Ver mais imóveis"}</span> <span className="ed-arr">→</span>
              </Link>
            </div>
            <div className="ed-g3" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 28 }}>
              {relatedProperties.slice(0, 3).map((item) => <EditorialPropertyCard key={item.id} basePath={basePath} property={item} site={site} />)}
            </div>
            <RelatedSearches basePath={basePath} property={property} />
          </div>
        </section>
      ) : (
        <section style={{ padding: "0 0 100px" }}>
          <div className="ed-wrap"><RelatedSearches basePath={basePath} property={property} /></div>
        </section>
      )}
    </article>
  );
}

function Block({ children, number, title }: Readonly<{ children: ReactNode; number: string; title: string }>) {
  return (
    <div className="ed-rv" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <span className="ed-mono ed-muted">{number} — {title}</span>
      {children}
    </div>
  );
}

function RelatedSearches({ basePath, property }: Readonly<{ basePath: string; property: PublicProperty }>) {
  const type = property.tipo_imovel || "Imóvel";
  const rent = isRentOnly(property);
  const purposeLabel = rent ? "para alugar" : "à venda";
  const finalidade = rent ? "locacao" : "venda";
  type RelatedItem = { label: string; params: Record<string, string> } | null;
  const candidates: RelatedItem[] = [
    property.quartos && property.bairro ? { label: `${type} ${property.quartos} quartos ${purposeLabel} ${property.bairro ? `em ${property.bairro}` : ""}`.trim(), params: { tipo: property.tipo_imovel || "", quartos: String(property.quartos), bairro: property.bairro || "", finalidade } } : null,
    property.cidade ? { label: `${type} ${purposeLabel} em ${property.cidade}`, params: { tipo: property.tipo_imovel || "", cidade: property.cidade, finalidade } } : null,
    property.bairro ? { label: `${type} ${purposeLabel} em ${property.bairro}`, params: { tipo: property.tipo_imovel || "", bairro: property.bairro, finalidade } } : null,
  ];
  const items = candidates.filter((item): item is NonNullable<RelatedItem> => item !== null);

  if (items.length === 0) return null;
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 56, alignItems: "center" }}>
      <span className="ed-mono ed-muted" style={{ marginRight: 6 }}>Buscas relacionadas</span>
      {items.map((item) => {
        const params = new URLSearchParams(Object.entries(item.params).filter(([, value]) => value));
        return (
          <Link key={item.label} className="ed-chip" href={buildSiteHref(basePath, `/imoveis?${params.toString()}`)}>{item.label}</Link>
        );
      })}
    </div>
  );
}

function buildStats(property: PublicProperty) {
  const format = (value: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value);
  const stats: Array<{ label: string; value: string; unit?: string }> = [];
  if (property.area_construida) stats.push({ label: "Área útil", value: format(property.area_construida), unit: "m²" });
  if (property.area_total && property.area_total !== property.area_construida) stats.push({ label: "Área total", value: format(property.area_total), unit: "m²" });
  if (property.quartos) stats.push({ label: "Quartos", value: String(property.quartos) });
  if (property.suites) stats.push({ label: "Suítes", value: String(property.suites) });
  if (property.banheiros) stats.push({ label: "Banheiros", value: String(property.banheiros) });
  if (property.vagas) stats.push({ label: "Vagas", value: String(property.vagas) });
  if (property.andar) stats.push({ label: "Andar", value: `${property.andar}º` });
  return stats.slice(0, 7);
}

function buildFeatures(property: PublicProperty) {
  const items = (property.detalhes_extras || []).map((item) => item.trim()).filter(Boolean);
  if (property.mobiliado) items.push("Mobiliado");
  if (property.exclusividade) items.push("Exclusivo");
  return Array.from(new Set(items));
}
