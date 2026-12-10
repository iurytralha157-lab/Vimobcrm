/* eslint-disable @next/next/no-img-element */

import { Fragment, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";

import type { PublicHomeData, PublicProperty, PublicSiteConfig } from "@/lib/api/public-site-server";
import { PublicContactForm } from "../PublicContactForm";
import {
  DEFAULT_HERO_IMAGE,
  buildSiteHref,
  formatPrice,
  getPropertyCode,
  getPropertyPrice,
  getPropertyTitle,
  getPublicPhoneHref,
  getSiteTitle,
  getWhatsAppHref,
  normalizePublicImageUrl,
} from "../public-site-utils";
import type { EditorialPurposes } from "@/lib/site/editorial-menu";
import { SITE_HOME_SECTION_IDS, type SiteHomeSectionId } from "@/lib/site/site-extras";
import { EditorialHeroSearch } from "./EditorialHeroSearch";
import { EditorialPropertyCard, getPurposeTag, isLaunchProperty } from "./EditorialPropertyCard";
import { EditorialSpotlight, type EditorialSpotlightItem } from "./EditorialSpotlight";
import { getEditorialColors } from "./editorial-theme";
import {
  buildSpecsLine,
  getPropertyPhotos,
  getShortLocation,
  getSitePlace,
  isRentOnly,
  uniqueNeighborhoods,
} from "./editorial-ui";

const CATEGORY_SHORTCUTS = [
  { label: "Apartamentos", types: ["apartamento"] },
  { label: "Casas", types: ["casa"] },
  { label: "Casas em condomínio", types: ["casa de condomínio", "casa em condomínio"] },
  { label: "Terrenos", types: ["terreno", "lote", "terreno em condomínio", "terreno de condomínio"] },
  { label: "Sobrados", types: ["sobrado"] },
  { label: "Coberturas", types: ["cobertura"] },
  { label: "Studios", types: ["studio", "estúdio", "loft", "flat"] },
  { label: "Comerciais", types: ["comercial", "sala comercial", "loja"] },
];

export function EditorialHome({
  basePath,
  data,
  purposes = { rent: true, launch: true },
  site,
}: Readonly<{
  basePath: string;
  data: PublicHomeData;
  purposes?: EditorialPurposes;
  site: PublicSiteConfig;
}>) {
  const href = (path: string) => buildSiteHref(basePath, path);
  const colors = getEditorialColors(site);
  const place = getSitePlace(site);
  const phoneHref = getPublicPhoneHref(site.phone);
  const whatsAppHref = getWhatsAppHref(site);
  const address = site.address?.trim() ? [site.address, site.city, site.state].filter(Boolean).join(", ") : "";
  const heroImage = normalizePublicImageUrl(site.hero_image_url || data.featured[0]?.imagem_principal, DEFAULT_HERO_IMAGE);
  const all = dedupe([...data.featured, ...data.exclusive, ...data.latest]);
  const spotlightSource = (data.featured.length ? data.featured : data.exclusive).slice(0, 6);
  const latest = dedupe(data.latest).slice(0, 6);
  const rentals = purposes.rent ? all.filter(isRentOnly).slice(0, 8) : [];
  const neighborhoods = uniqueNeighborhoods(all, 10);
  const categories = buildCategories(data.types, all).slice(0, 5);
  const mosaic = categories.length === 5;
  const kicker = site.hero_subtitle?.trim() || `Imóveis para ${purposes.rent ? "comprar e alugar" : "comprar"} em ${[site.city, site.state].filter(Boolean).join(" · ") || place}`;
  const spotlight = spotlightSource.map((property) => toSpotlightItem(basePath, property));

  // Seções do meio da página: a conta escolhe quais aparecem e em que ordem (Configurações › Site).
  // "Nossa história" segue o seu próprio liga/desliga (show_about_on_home).
  const order = (site.extras?.home_sections ?? SITE_HOME_SECTION_IDS.map((id) => ({ id, on: true })))
    .filter((section) => section.id === "sobre" || section.on)
    .map((section) => section.id);
  const previous = (id: SiteHomeSectionId) => order[order.indexOf(id) - 1];
  const sections: Record<SiteHomeSectionId, ReactNode> = {
    destaque: spotlight.length > 0 ? (
        <section className="ed-dark" style={{ padding: "100px 0 110px" }}>
          <div className="ed-wrap">
            <EditorialSpotlight contactHref={href("/contato")} items={spotlight} />
          </div>
        </section>
      ) : null,
    novos: latest.length > 0 ? (
        <section aria-labelledby="editorial-latest-title" style={{ padding: "110px 0 100px" }}>
          <div className="ed-wrap">
            <SectionHead titleId="editorial-latest-title" eyebrow="Novidades" title={<>Chegaram <em>agora</em>.</>} linkHref={href("/imoveis")} linkLabel="Ver todos os imóveis" />
            <div className="ed-g3" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "40px 28px" }}>
              {latest.map((property) => <EditorialPropertyCard key={property.id} basePath={basePath} property={property} site={site} />)}
            </div>
          </div>
        </section>
      ) : null,
    categorias: categories.length > 0 ? (
        <section style={{ padding: latest.length && previous("categorias") === "novos" ? "0 0 120px" : "110px 0 120px" }}>
          <div className="ed-wrap">
            <div className="ed-g4" style={{ display: "grid", gridTemplateColumns: mosaic ? "1.4fr 1fr 1fr" : `repeat(${categories.length === 4 ? 2 : categories.length}, minmax(0, 1fr))`, gridAutoRows: 260, gap: 20 }}>
              {categories.map((category, index) => (
                <Link
                  key={category.tipo}
                  href={href(`/imoveis?tipo=${encodeURIComponent(category.tipo)}`)}
                  className={`ed-card ed-ph ed-rv-img ed-category${category.image ? "" : " ed-category-text"}`}
                  style={{ display: "block", gridRow: index === 0 && mosaic ? "span 2" : undefined }}
                >
                  {category.image ? <img src={category.image} alt="" loading="lazy" decoding="async" /> : null}
                  <span className="ed-category-label">
                    <span className="ed-serif" style={{ fontSize: index === 0 ? 40 : 30, lineHeight: 1 }}>{category.label}</span>
                    <span className="ed-arr" aria-hidden="true">→</span>
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      ) : null,
    aluguel: rentals.length >= 2 ? (
        <section style={{ background: "var(--ed-paper2)", padding: "110px 0" }}>
          <div className="ed-wrap">
            <SectionHead eyebrow="Para alugar" title={<>Prontos para <em>morar agora</em>.</>} linkHref={href("/imoveis?finalidade=locacao")} linkLabel="Ver todos para alugar" />
            <div className="ed-hscroll">
              {rentals.map((property) => <EditorialPropertyCard key={property.id} basePath={basePath} property={property} site={site} />)}
            </div>
          </div>
        </section>
      ) : null,
    ajuda: (
      <section style={{ padding: "120px 0" }}>
        <div className="ed-wrap">
          <div className="ed-rv" style={{ display: "flex", flexDirection: "column", gap: 18, marginBottom: 56, maxWidth: 760 }}>
            <span className="ed-mono ed-muted">Como podemos ajudar</span>
            <h2 className="ed-serif ed-h2" style={{ margin: 0, fontSize: 48, lineHeight: 1 }}>Um caminho <em>para cada</em> momento.</h2>
          </div>
          <div className="ed-g3" style={{ display: "grid", gridTemplateColumns: `repeat(${purposes.rent ? 3 : 2}, minmax(0, 1fr))`, gap: 20 }}>
            <HelpCard tone="dark" eyebrow="Para quem quer comprar" title="Encontre seu imóvel com curadoria." text="Opções selecionadas e atendimento do primeiro contato às chaves." cta="Ver imóveis à venda" href={href("/imoveis?finalidade=venda")} />
            {purposes.rent ? <HelpCard tone="soft" eyebrow="Para quem quer alugar" title="Mude sem burocracia." text="Imóveis prontos para morar, com visita agendada direto pelo site." cta="Ver imóveis para alugar" href={href("/imoveis?finalidade=locacao")} /> : null}
            <HelpCard tone="accent" eyebrow="Para proprietários" title="Anuncie seu imóvel com a gente." text="Avaliação, fotos e divulgação para quem procura no seu bairro." cta="Quero anunciar" href={href("/contato")} />
          </div>
        </div>
      </section>
    ),
    sobre: site.show_about_on_home ? <EditorialAboutTeaser basePath={basePath} site={site} /> : null,
    bairros: neighborhoods.length >= 3 ? (
        <section className="ed-dark" style={{ padding: site.show_about_on_home && previous("bairros") === "sobre" ? "0 0 120px" : "120px 0" }}>
          <div className="ed-wrap">
            <div className="ed-rv" style={{ display: "flex", flexDirection: "column", gap: 18, marginBottom: 40 }}>
              <span className="ed-mono" style={{ color: "var(--ed-ac)" }}>Explore por região</span>
              <h2 className="ed-serif ed-h2" style={{ margin: 0, fontSize: 48, lineHeight: 1 }}>{place} muda <em>a cada bairro</em>.</h2>
            </div>
            <div style={{ borderBottom: "1px solid var(--ed-line-d)" }}>
              {neighborhoods.slice(0, 6).map((name, index) => (
                <Link key={name} href={href(`/imoveis?bairro=${encodeURIComponent(name)}`)} className="ed-row">
                  <span className="ed-mono ed-muted-d">{String(index + 1).padStart(2, "0")}</span>
                  <span className="ed-serif" style={{ fontSize: 32, lineHeight: 1 }}>{name}</span>
                  <span className="ed-hide-md ed-muted-d" style={{ fontSize: 13 }}>Ver imóveis</span>
                  <span className="ed-arr" style={{ fontSize: 22 }}>→</span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      ) : null,
  };

  return (
    <>
      {/* TOPO */}
      <section className="ed-dark" style={{ position: "relative", minHeight: "max(800px, 100vh)", display: "flex", flexDirection: "column", justifyContent: "flex-end", overflow: "hidden" }}>
        <div className="ed-kb"><img src={heroImage} alt="" fetchPriority="high" decoding="async" style={{ objectPosition: "center 60%" }} /></div>
        <div className="ed-shade" />
        <div className="ed-wrap" style={{ position: "relative", zIndex: 2, paddingTop: 150, paddingBottom: 72, display: "flex", flexDirection: "column", gap: 30 }}>
          <p className="ed-mono ed-fade-in" style={{ margin: 0, opacity: 0.85 }}>{kicker}</p>
          <h1 className="ed-serif ed-h1" style={{ margin: 0, fontSize: 68, lineHeight: 1, maxWidth: 820 }}>
            {site.hero_title?.trim() ? (
              <span className="ed-lm"><span>{site.hero_title.trim()}</span></span>
            ) : (
              <>
                <span className="ed-lm"><span>Encontre o imóvel dos seus</span></span>
                <span className="ed-lm"><span><em>sonhos</em>, com exclusividade.</span></span>
              </>
            )}
          </h1>
          <EditorialHeroSearch propertiesHref={href("/imoveis")} purposes={purposes} types={data.types} />
        </div>
      </section>

      {neighborhoods.length >= 3 ? (
        <div className="ed-marquee ed-dark" style={{ borderTop: "1px solid var(--ed-line-d)", padding: "26px 0" }}>
          <div className="ed-marquee-track ed-serif" style={{ fontSize: 34 }}>
            {[...neighborhoods, ...neighborhoods].map((name, index) => (
              <span key={`${name}-${index}`} style={{ display: "inline-flex", gap: 48 }} aria-hidden={index >= neighborhoods.length ? true : undefined}>
                <Link href={href(`/imoveis?bairro=${encodeURIComponent(name)}`)} tabIndex={index >= neighborhoods.length ? -1 : undefined}>{name}</Link>
                <span style={{ color: "var(--ed-ac)" }}>✦</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {order.map((id) => <Fragment key={id}>{sections[id]}</Fragment>)}

      {/* CHAMADA FINAL */}
      <section id="contato" className="ed-dark" style={{ position: "relative", overflow: "hidden" }}>
        <div className="ed-kb" style={{ opacity: 0.45 }}><img src={heroImage} alt="" loading="lazy" decoding="async" /></div>
        <div className="ed-shade" />
        <div className="ed-wrap ed-split" style={{ position: "relative", zIndex: 2, paddingTop: 140, paddingBottom: 140, display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 60, alignItems: "center" }}>
          <div className="ed-rv">
            <h2 className="ed-serif ed-h1" style={{ margin: 0, fontSize: 60, lineHeight: 1 }}>Vamos encontrar o <em>seu</em> próximo endereço?</h2>
            {phoneHref || whatsAppHref || address ? (
              <div style={{ marginTop: 28, maxWidth: 460, fontSize: 15, lineHeight: 1.6, overflowWrap: "anywhere" }}>
                {phoneHref || whatsAppHref ? (
                  <p style={{ margin: 0 }}>
                    Prefere falar agora?{" "}
                    {phoneHref ? <a className="ed-contact-link" href={phoneHref}>Ligue para {site.phone}</a> : null}
                    {phoneHref && whatsAppHref ? " ou " : null}
                    {whatsAppHref ? <a className="ed-contact-link" href={whatsAppHref} target="_blank" rel="noopener noreferrer">{phoneHref ? "mande" : "Mande"} uma mensagem no WhatsApp</a> : null}.
                  </p>
                ) : null}
                {address ? (
                  <p style={{ margin: phoneHref || whatsAppHref ? "8px 0 0" : 0 }}>
                    <strong>Visite nossa imobiliária</strong><br />
                    <span className="ed-muted-d">{address}</span>
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="ed-rv ed-form" style={{ background: "#fff", color: "var(--ed-ink)", borderRadius: 8, padding: 32 }}>
            <div className="ed-serif" style={{ fontSize: 28 }}>A gente te liga.</div>
            <p className="ed-muted" style={{ margin: "4px 0 18px", fontSize: 13 }}>Deixe seu contato para a equipe te ligar e ajudar a marcar uma visita.</p>
            <PublicContactForm extras={site.extras} organizationId={site.organization_id} primaryColor={colors.accent} privacyHref={href("/politica-de-privacidade")} siteTitle={getSiteTitle(site)} />
          </div>
        </div>
      </section>
    </>
  );
}

export function EditorialAboutTeaser({ basePath, site }: Readonly<{ basePath: string; site: PublicSiteConfig }>) {
  const aboutImage = normalizePublicImageUrl(site.about_image_url);
  const stats = site.about_stats?.filter(({ value, label }) => value.trim() && label.trim()).slice(0, 4) ?? [];

  return (
    <section className="ed-dark" style={{ padding: "120px 0" }}>
      <div className="ed-wrap ed-split" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 80, alignItems: "center" }}>
        <div className="ed-ph ed-rv-img" style={{ aspectRatio: "4 / 5" }}>
          {aboutImage ? <img src={aboutImage} alt={`Equipe da ${getSiteTitle(site)}`} loading="lazy" decoding="async" /> : <span className="ed-ph-empty ed-serif" style={{ fontSize: 40 }}>{getSiteTitle(site)}</span>}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <span className="ed-mono ed-rv" style={{ color: "var(--ed-ac)" }}>Nossa história</span>
          <h2 className="ed-serif ed-h2 ed-rv" style={{ margin: 0, fontSize: 46, lineHeight: 1.05 }}>
            {site.about_subtitle?.trim() || <>Transformando planos em <em>bons negócios</em> imobiliários.</>}
          </h2>
          <p className="ed-rv ed-muted-d" style={{ margin: 0, fontSize: 16, lineHeight: 1.7, maxWidth: 520, whiteSpace: "pre-line" }}>
            {site.about_text?.trim() || `${getSiteTitle(site)} nasceu para simplificar a jornada imobiliária com atendimento próximo, informação clara e bons imóveis.`}
          </p>
          {stats.length > 0 ? <StatsGrid stats={stats} size={46} columns={Math.min(2, stats.length)} /> : null}
          <Link className="ed-btn ed-btn-ghost ed-rv" href={buildSiteHref(basePath, "/sobre")} style={{ alignSelf: "flex-start" }}>Conheça nossa história <span className="ed-arr">→</span></Link>
        </div>
      </div>
    </section>
  );
}

export function StatsGrid({ columns, size, stats }: Readonly<{ columns: number; size: number; stats: Array<{ value: string; label: string }> }>) {
  return (
    <div className="ed-rv ed-g4" style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: "28px 24px", borderTop: "1px solid var(--ed-line-d)", paddingTop: 28 }}>
      {stats.map((stat) => {
        const match = /^(\D*?)(\d{1,6})(.*)$/.exec(stat.value.trim());
        return (
          <div key={`${stat.value}-${stat.label}`}>
            <div className="ed-serif" style={{ fontSize: size, lineHeight: 1 }}>
              {match ? (
                <>
                  {match[1]}
                  <span className="ed-count" style={{ "--ed-to": Number(match[2]) } as CSSProperties}><span className="ed-count-static">{match[2]}</span></span>
                  <span style={{ color: "var(--ed-ac)" }}>{match[3]}</span>
                </>
              ) : stat.value}
            </div>
            <div className="ed-muted-d" style={{ fontSize: 13, marginTop: 6 }}>{stat.label}</div>
          </div>
        );
      })}
    </div>
  );
}

export function SectionHead({ eyebrow, linkHref, linkLabel, title, titleId }: Readonly<{ eyebrow: string; linkHref?: string; linkLabel?: string; title: ReactNode; titleId?: string }>) {
  return (
    <div className="ed-rv" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 24, flexWrap: "wrap", marginBottom: 44 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <span className="ed-mono ed-muted">{eyebrow}</span>
          <h2 id={titleId} className="ed-serif ed-h2" style={{ margin: 0, fontSize: 48, lineHeight: 1 }}>{title}</h2>
      </div>
      {linkHref ? (
        <Link href={linkHref} style={{ fontSize: 14 }}><span className="ed-ul">{linkLabel}</span> <span className="ed-arr">→</span></Link>
      ) : null}
    </div>
  );
}

function HelpCard({ cta, eyebrow, href, text, title, tone }: Readonly<{ cta: string; eyebrow: string; href: string; text: string; title: string; tone: "dark" | "soft" | "accent" }>) {
  const style = tone === "dark"
    ? { background: "var(--ed-ink)", color: "var(--ed-paper)" }
    : tone === "accent"
      ? { background: "var(--ed-ac)", color: "var(--ed-ac-fg)" }
      : { background: "var(--ed-paper2)", color: "var(--ed-ink)" };
  return (
    <Link href={href} className="ed-rv" style={{ ...style, borderRadius: 8, padding: 36, minHeight: 320, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 24 }}>
      <span className="ed-mono" style={{ color: tone === "dark" ? "var(--ed-ac)" : undefined, opacity: tone === "dark" ? 1 : 0.75 }}>{eyebrow}</span>
      <span>
        <span className="ed-serif" style={{ display: "block", fontSize: 32, lineHeight: 1.08 }}>{title}</span>
        <span style={{ display: "block", fontSize: 14, lineHeight: 1.6, marginTop: 16, opacity: 0.75 }}>{text}</span>
      </span>
      <span style={{ fontSize: 14 }}><span className="ed-ul">{cta}</span> <span className="ed-arr">→</span></span>
    </Link>
  );
}

function toSpotlightItem(basePath: string, property: PublicProperty): EditorialSpotlightItem {
  const code = getPropertyCode(property);
  const photos = getPropertyPhotos(property);
  const rent = isRentOnly(property);
  const stats: Array<{ label: string; value: string }> = [];
  const area = property.area_construida || property.area_total;
  if (area) stats.push({ label: "Área útil", value: `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(area)} m²` });
  if (property.quartos) stats.push({ label: "Quartos", value: String(property.quartos) });
  if (property.suites) stats.push({ label: "Suítes", value: String(property.suites) });
  if (property.vagas) stats.push({ label: "Vagas", value: String(property.vagas) });
  const extras = [
    property.valor_condominio ? `Cond. ${formatPrice(property.valor_condominio)}` : "",
    property.iptu ? `IPTU ${formatPrice(property.iptu)}` : "",
  ].filter(Boolean).join(" · ");

  return {
    id: property.id,
    href: buildSiteHref(basePath, `/imoveis/${encodeURIComponent(code)}`),
    code,
    type: property.tipo_imovel || "",
    neighborhood: property.bairro || "",
    title: getPropertyTitle(property),
    location: getShortLocation(property),
    price: formatPrice(getPropertyPrice(property)),
    pricePrefix: isLaunchProperty(property) ? "A partir de" : rent ? "Aluguel" : "Valor",
    priceSuffix: rent ? "/mês" : "",
    extra: extras || buildSpecsLine(property),
    purpose: getPurposeTag(property),
    image: photos[0] || "",
    photos: photos.length,
    stats: stats.slice(0, 4),
  };
}

function buildCategories(types: string[], properties: PublicProperty[]) {
  return CATEGORY_SHORTCUTS.flatMap((shortcut) => {
    const type = types.find((value) => shortcut.types.includes(value.trim().toLowerCase()));
    if (!type) return [];

    const image = properties
      .filter((property) => property.tipo_imovel?.trim().toLowerCase() === type.trim().toLowerCase())
      .map((property) => getPropertyPhotos(property)[0])
      .find(Boolean);

    return [{ label: shortcut.label, tipo: type, image }];
  });
}

function dedupe(properties: PublicProperty[]) {
  const seen = new Set<string>();
  return properties.filter((property) => {
    if (seen.has(property.id)) return false;
    seen.add(property.id);
    return true;
  });
}
