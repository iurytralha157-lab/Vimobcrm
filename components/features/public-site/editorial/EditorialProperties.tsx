/* eslint-disable @next/next/no-img-element */

import Link from "next/link";

import type { PublicPropertiesData, PublicSiteConfig } from "@/lib/api/public-site-server";
import { PublicContactLeadDialog } from "../PublicContactLeadDialog";
import {
  DEFAULT_HERO_IMAGE,
  buildSiteHref,
  getSiteTitle,
  normalizePublicImageUrl,
} from "../public-site-utils";
import { EditorialFilters } from "./EditorialFilters";
import { EditorialPropertyCard } from "./EditorialPropertyCard";
import { getEditorialColors } from "./editorial-theme";
import { getSitePlace } from "./editorial-ui";

type RawQuery = Record<string, string | string[] | undefined>;

const FILTER_KEYS = ["search", "finalidade", "tipo", "cidade", "bairro", "condominio", "min_price", "max_price", "quartos", "suites", "banheiros", "vagas", "mobilia", "area_util_min", "area_util_max", "aceita_financiamento", "aceita_permuta"];

export function EditorialProperties({
  basePath,
  data,
  purposes = { rent: true, launch: true },
  query,
  site,
}: Readonly<{
  basePath: string;
  data: PublicPropertiesData;
  purposes?: { rent: boolean; launch: boolean };
  query: RawQuery;
  site: PublicSiteConfig;
}>) {
  const href = (path: string) => buildSiteHref(basePath, path);
  const colors = getEditorialColors(site);
  const flat = flattenQuery(query);
  const purpose = normalizePurpose(flat.finalidade);
  const filtersQuery = { ...flat, finalidade: purpose };
  const place = flat.bairro || flat.cidade || getSitePlace(site);
  const preposition = flat.bairro ? "no" : "em";
  const banner = normalizePublicImageUrl(site.page_banner_url || site.hero_image_url, DEFAULT_HERO_IMAGE);
  const noun = purpose === "lancamento" ? (data.total === 1 ? "lançamento" : "lançamentos") : data.total === 1 ? "imóvel" : "imóveis";
  const typeLabel = flat.tipo ? pluralizeType(flat.tipo) : purpose === "lancamento" ? "Lançamentos" : "Imóveis";
  const crumb = purpose === "locacao" ? "Para alugar" : purpose === "lancamento" ? "Lançamentos" : purpose === "temporada" ? "Temporada" : purpose === "venda" ? "À venda" : "Todos";
  const lead = purpose === "locacao"
    ? "Imóveis prontos para morar. O card mostra o aluguel e o total do mês com condomínio e IPTU."
    : purpose === "lancamento"
      ? "Empreendimentos na planta, em obras ou recém-entregues. Fale com a equipe para ver plantas e condições."
      : "Use os filtros para encontrar o imóvel certo. Salve os favoritos e fale com um corretor quando quiser.";

  return (
    <>
      <section className="ed-dark" style={{ position: "relative", overflow: "hidden", padding: "150px 0 56px" }}>
        <div className="ed-kb"><img src={banner} alt="" decoding="async" style={{ objectPosition: "center 62%" }} /></div>
        <div className="ed-shade" />
        <div className="ed-wrap" style={{ position: "relative", zIndex: 2, display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 24, flexWrap: "wrap" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
            <nav className="ed-mono ed-muted-d" aria-label="Você está em">
              <Link href={href("/")}><span className="ed-ul">Início</span></Link> / Imóveis / {crumb}
            </nav>
            <h1 key={`${purpose}-${place}-${flat.tipo || ""}`} className="ed-serif ed-page-title">
              {purpose === "lancamento" && !flat.tipo ? (
                <>
                  <span className="ed-lm"><span>Lançamentos {preposition}</span></span>
                  <span className="ed-lm"><span><em>{place}</em></span></span>
                </>
              ) : (
                <span className="ed-lm">
                  <span>
                    <>{typeLabel} <em>{purpose === "locacao" ? "para alugar" : purpose === "temporada" ? "para temporada" : purpose === "lancamento" ? "em lançamento" : purpose === "venda" ? "à venda" : "disponíveis"}</em> {preposition} {place}.</>
                  </span>
                </span>
              )}
            </h1>
          </div>
          <p style={{ margin: "0 0 6px", fontSize: 14, lineHeight: 1.7, color: "color-mix(in srgb, var(--ed-paper) 85%, transparent)", maxWidth: 380 }}>{lead}</p>
        </div>
      </section>

      <EditorialFilters
        key={JSON.stringify(filtersQuery)}
        cities={data.cities}
        condominiums={data.condominiums || []}
        initialQuery={filtersQuery}
        neighborhoods={data.neighborhoods}
        openAdvancedInitially={query.filtros === "avancados"}
        propertiesHref={href("/imoveis")}
        purposes={purposes}
        types={data.types}
      />

      <section style={{ padding: "40px 0 100px" }}>
        <div className="ed-wrap">
          <p style={{ margin: "0 0 32px", fontSize: 15 }}>
            <span className="ed-serif" style={{ fontSize: 28 }}>{data.total.toLocaleString("pt-BR")}</span> {noun} encontrados
          </p>

          {data.properties.length > 0 ? (
            <div className="ed-g3" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "40px 28px" }}>
              {sortFeaturedFirst(data.properties).map((property) => (
                <EditorialPropertyCard key={property.id} basePath={basePath} property={property} site={site} preferRental={purpose === "locacao"} />
              ))}
            </div>
          ) : (
            <div style={{ background: "#fff", borderRadius: 8, padding: "56px 32px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
              <div className="ed-serif" style={{ fontSize: 36 }}>Nenhum imóvel com esses filtros.</div>
              <p className="ed-muted" style={{ margin: 0, fontSize: 14 }}>Tente tirar algum filtro ou fale com a equipe, que a gente procura para você.</p>
              <Link className="ed-btn ed-btn-ink" href={href(`/imoveis${purpose ? `?finalidade=${purpose}` : ""}`)}>Limpar filtros</Link>
            </div>
          )}

          {data.totalPages > 1 ? <Pagination basePath={basePath} currentPage={data.page} query={flat} totalPages={data.totalPages} /> : null}
        </div>
      </section>

      <section style={{ padding: "0 0 100px" }}>
        <div className="ed-wrap">
          <div className="ed-rv ed-split" style={{ background: "var(--ed-ac)", color: "var(--ed-ac-fg)", borderRadius: 8, padding: 56, display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 40, alignItems: "center" }}>
            <div>
              <span className="ed-mono">Busca assistida</span>
              <h2 className="ed-serif ed-h2" style={{ margin: "12px 0 0", fontSize: 40, lineHeight: 1.05 }}>Não achou? A gente procura pra você.</h2>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              {site.whatsapp ? (
                <PublicContactLeadDialog extras={site.extras}
                  className="ed-btn ed-btn-ink"
                  defaultMessage="Olá, vim pelo site e não encontrei o imóvel que procuro. Podem me ajudar?"
                  organizationId={site.organization_id}
                  primaryColor={colors.ink}
                  privacyHref={href("/politica-de-privacidade")}
                  siteTitle={getSiteTitle(site)}
                  triggerLabel="Receber opções por WhatsApp"
                  variant="button"
                />
              ) : (
                <Link className="ed-btn ed-btn-ink" href={href("/contato")}>Falar com a equipe <span className="ed-arr">→</span></Link>
              )}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function Pagination({ basePath, currentPage, query, totalPages }: Readonly<{ basePath: string; currentPage: number; query: Record<string, string>; totalPages: number }>) {
  const makeHref = (page: number) => {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value && key !== "page") params.set(key, value);
    });
    if (page > 1) params.set("page", String(page));
    const search = params.toString();
    return `${buildSiteHref(basePath, "/imoveis")}${search ? `?${search}` : ""}`;
  };
  const pages = buildPageList(currentPage, totalPages);

  return (
    <nav aria-label="Paginação" style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 6, marginTop: 64, flexWrap: "wrap" }}>
      {currentPage > 1 ? <Link className="ed-chip" href={makeHref(currentPage - 1)} style={{ height: 44 }}>← Anterior</Link> : null}
      {pages.map((page, index) =>
        page === null ? (
          <span key={`gap-${index}`} className="ed-muted" style={{ padding: "0 6px" }}>…</span>
        ) : (
          <Link key={page} className={`ed-chip${page === currentPage ? " is-on" : ""}`} href={makeHref(page)} style={{ height: 44 }} aria-current={page === currentPage ? "page" : undefined}>
            {page}
          </Link>
        ),
      )}
      {currentPage < totalPages ? <Link className="ed-chip" href={makeHref(currentPage + 1)} style={{ height: 44 }}>Próxima →</Link> : null}
    </nav>
  );
}

function buildPageList(current: number, total: number): Array<number | null> {
  const set = new Set([1, total, current - 1, current, current + 1].filter((page) => page >= 1 && page <= total));
  const sorted = Array.from(set).sort((a, b) => a - b);
  const result: Array<number | null> = [];
  sorted.forEach((page, index) => {
    if (index > 0 && page - sorted[index - 1] > 1) result.push(null);
    result.push(page);
  });
  return result;
}

function flattenQuery(query: RawQuery) {
  const flat: Record<string, string> = {};
  [...FILTER_KEYS, "page"].forEach((key) => {
    const value = query[key];
    const text = Array.isArray(value) ? value[0] : value;
    if (text) flat[key] = text;
  });
  return flat;
}

function normalizePurpose(value?: string) {
  const normalized = (value || "").trim().toLowerCase();
  if (["aluguel", "locacao", "locação", "rent"].includes(normalized)) return "locacao";
  if (["lancamento", "lançamento", "launch", "release"].includes(normalized)) return "lancamento";
  if (["temporada", "season"].includes(normalized)) return "temporada";
  if (["venda", "sale"].includes(normalized)) return "venda";
  return "";
}

function pluralizeType(type: string) {
  const lower = type.toLowerCase();
  if (lower.includes("apart")) return "Apartamentos";
  if (lower.includes("cobertura")) return "Coberturas";
  if (lower.includes("condom")) return "Casas em condomínio";
  if (lower.includes("casa")) return "Casas";
  if (lower.includes("studio") || lower.includes("estudio")) return "Studios";
  if (lower.includes("terreno")) return "Terrenos";
  if (lower.includes("comercial")) return "Imóveis comerciais";
  return type;
}

function sortFeaturedFirst<T extends { destaque: boolean | null }>(items: T[]) {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => Number(Boolean(b.item.destaque)) - Number(Boolean(a.item.destaque)) || a.index - b.index)
    .map(({ item }) => item);
}
