import { createHash } from "node:crypto";
import { getEditorialPurposes } from "@/lib/site/editorial-menu";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import {
  getPublicHomeData,
  getPublicMenuItems,
  getPublicSiteExtras,
  getPublicProperties,
  getPublicProperty,
  getPublicSearchFilters,
  resolvePublicSite,
  resolvePublicSiteFromRequest,
  type PublicProperty,
  type PublicSiteConfig,
} from "@/lib/api/public-site-server";
import { getSiteFaviconStorageURL } from "@/lib/site/public-favicon";
import { parseNumericFilter } from "@/lib/validation";
import { PublicSiteUnavailable } from "@/components/public/PublicSiteUnavailable";
import { PublicSiteMaintenance } from "./PublicSiteMaintenance";
import { PublicSiteShell } from "./PublicSiteShell";
import {
  PublicAboutScreen,
  PublicContactScreen,
  PublicFavoritesScreen,
  PublicHomeScreen,
  PublicNotFoundScreen,
  PublicPrivacyPolicyScreen,
  PublicPropertiesScreen,
  PublicPropertyDetailScreen,
} from "./PublicSiteScreens";
import {
  buildSiteHref,
  formatPrice,
  getPropertyCode,
  getPropertyLocation,
  getPropertyPrice,
  getPropertyTitle,
  getSiteDescription,
  getSiteTitle,
  getWhatsAppHref,
  normalizePublicImageUrl,
} from "./public-site-utils";
import {
  EditorialAbout,
  EditorialContact,
  EditorialFavorites,
  EditorialHome,
  EditorialNotFound,
  EditorialPrivacy,
  EditorialProperties,
  EditorialPropertyDetail,
  EditorialShell,
  isEditorialSite,
} from "./editorial";

export type PublicSiteRoute =
  | { kind: "home" }
  | { kind: "properties"; query: Record<string, string | string[] | undefined> }
  | { kind: "property"; propertyCode: string }
  | { kind: "about" }
  | { kind: "contact" }
  | { kind: "privacy" }
  | { kind: "favorites" }
  | { kind: "not-found" };

export async function renderPublicSiteRoute({
  basePath = "",
  domain,
  missing = "not-found",
  route,
}: Readonly<{
  basePath?: string;
  domain?: string;
  missing?: "not-found" | "redirect-login" | "unavailable";
  route: PublicSiteRoute;
}>) {
  const resolved = domain ? await resolvePublicSite(domain) : await resolvePublicSiteFromRequest();

  if (resolved.status === "unavailable") {
    return <PublicSiteUnavailable />;
  }

  if (resolved.status === "not-found") {
    if (missing === "redirect-login") redirect("/login");
    if (missing === "unavailable") return <PublicSiteUnavailable />;
    notFound();
  }

  if (resolved.site.maintenance_mode) {
    return <PublicSiteMaintenance site={resolved.site} />;
  }

  const editorial = isEditorialSite(resolved.site);
  const [allMenuItems, searchFilters, extras] = await Promise.all([
    // O Editorial precisa saber quais itens do modelo foram desligados; os clássicos só usam os ativos.
    getPublicMenuItems(resolved.site.organization_id, { includeInactive: editorial }),
    getPublicSearchFilters(resolved.site.organization_id),
    getPublicSiteExtras(resolved.site.organization_id),
  ]);
  // Formulário, botão de WhatsApp, seções e redes extras seguem junto com o site para todas as telas.
  const site: PublicSiteConfig = {
    ...resolved.site,
    extras: { ...extras, whatsapp_href: getWhatsAppHref(resolved.site, extras.whatsapp_button.message || undefined) },
  };

  if (editorial) {
    return await renderEditorialRoute({ basePath, menuItems: allMenuItems, route, site });
  }
  const menuItems = allMenuItems.filter((item) => item.is_active !== false);

  if (route.kind === "home") {
    const data = await getPublicHomeData(site.organization_id);
    return (
      <PublicSiteShell basePath={basePath} isHome menuItems={menuItems} pageTitle={getSiteTitle(site)} site={site}>
        <PublicHomeScreen basePath={basePath} data={data} searchFilters={searchFilters} site={site} />
      </PublicSiteShell>
    );
  }

  else if (route.kind === "properties") {
    const query = normalizePropertiesQuery(route.query);
    const data = await getPublicProperties(site.organization_id, query);
    return (
      <PublicSiteShell basePath={basePath} menuItems={menuItems} pageTitle={`Imóveis - ${getSiteTitle(site)}`} site={site}>
        <PublicPropertiesScreen basePath={basePath} data={data} query={route.query} site={site} />
      </PublicSiteShell>
    );
  }

  if (route.kind === "property") {
    const property = await getPublicProperty(site.organization_id, route.propertyCode);
    if (!property) {
      return (
        <PublicSiteShell basePath={basePath} menuItems={menuItems} pageTitle={`404 - ${getSiteTitle(site)}`} site={site}>
          <PublicNotFoundScreen basePath={basePath} site={site} />
        </PublicSiteShell>
      );
    }
    const relatedProperties = await getRelatedPublicProperties(site.organization_id, property);

    return (
      <PublicSiteShell
        basePath={basePath}
        menuItems={menuItems}
        pageTitle={`${getPropertyTitle(property)} - ${getSiteTitle(site)}`}
        propertyCode={getPropertyCode(property)}
        propertyId={property.id}
        propertyTitle={getPropertyTitle(property)}
        site={site}
      >
        <PublicPropertyDetailScreen basePath={basePath} property={property} relatedProperties={relatedProperties} site={site} />
      </PublicSiteShell>
    );
  }

  if (route.kind === "about") {
    return (
      <PublicSiteShell basePath={basePath} menuItems={menuItems} pageTitle={`Sobre - ${getSiteTitle(site)}`} site={site}>
        <PublicAboutScreen basePath={basePath} site={site} />
      </PublicSiteShell>
    );
  }

  if (route.kind === "contact") {
    return (
      <PublicSiteShell basePath={basePath} menuItems={menuItems} pageTitle={`Contato - ${getSiteTitle(site)}`} site={site}>
        <PublicContactScreen basePath={basePath} site={site} />
      </PublicSiteShell>
    );
  }

  if (route.kind === "privacy") {
    return (
      <PublicSiteShell basePath={basePath} menuItems={menuItems} pageTitle={`Política de privacidade - ${getSiteTitle(site)}`} site={site}>
        <PublicPrivacyPolicyScreen site={site} />
      </PublicSiteShell>
    );
  }

  if (route.kind === "not-found") {
    return (
      <PublicSiteShell basePath={basePath} menuItems={menuItems} pageTitle={`404 - ${getSiteTitle(site)}`} site={site}>
        <PublicNotFoundScreen basePath={basePath} site={site} />
      </PublicSiteShell>
    );
  }

  return (
    <PublicSiteShell basePath={basePath} menuItems={menuItems} pageTitle={`Favoritos - ${getSiteTitle(site)}`} site={site}>
      <PublicFavoritesScreen basePath={basePath} site={site} />
    </PublicSiteShell>
  );
}

async function renderEditorialRoute({
  basePath,
  menuItems,
  route,
  site,
}: Readonly<{
  basePath: string;
  menuItems: Awaited<ReturnType<typeof getPublicMenuItems>>;
  route: PublicSiteRoute;
  site: PublicSiteConfig;
}>) {
  const title = getSiteTitle(site);
  const purposes = getEditorialPurposes(menuItems);

  if (route.kind === "home") {
    const data = await getPublicHomeData(site.organization_id);
    return (
      <EditorialShell basePath={basePath} isHome menuItems={menuItems} pageTitle={title} site={site}>
        <EditorialHome basePath={basePath} data={data} purposes={purposes} site={site} />
      </EditorialShell>
    );
  }

  if (route.kind === "properties") {
    const data = await getPublicProperties(site.organization_id, normalizePropertiesQuery(route.query));
    return (
      <EditorialShell basePath={basePath} menuItems={menuItems} pageTitle={`Imóveis - ${title}`} site={site}>
        <EditorialProperties basePath={basePath} data={data} purposes={purposes} query={route.query} site={site} />
      </EditorialShell>
    );
  }

  if (route.kind === "property") {
    const property = await getPublicProperty(site.organization_id, route.propertyCode);
    if (!property) {
      return (
        <EditorialShell basePath={basePath} menuItems={menuItems} pageTitle={`404 - ${title}`} site={site}>
          <EditorialNotFound basePath={basePath} site={site} />
        </EditorialShell>
      );
    }
    const relatedProperties = await getRelatedPublicProperties(site.organization_id, property);
    return (
      <EditorialShell
        basePath={basePath}
        glassHeader
        menuItems={menuItems}
        pageTitle={`${getPropertyTitle(property)} - ${title}`}
        propertyCode={getPropertyCode(property)}
        propertyId={property.id}
        propertyTitle={getPropertyTitle(property)}
        site={site}
      >
        <EditorialPropertyDetail basePath={basePath} property={property} relatedProperties={relatedProperties} site={site} />
      </EditorialShell>
    );
  }

  if (route.kind === "about") {
    return (
      <EditorialShell basePath={basePath} menuItems={menuItems} pageTitle={`Sobre - ${title}`} site={site}>
        <EditorialAbout basePath={basePath} site={site} />
      </EditorialShell>
    );
  }

  if (route.kind === "contact") {
    return (
      <EditorialShell basePath={basePath} menuItems={menuItems} pageTitle={`Contato - ${title}`} site={site}>
        <EditorialContact basePath={basePath} site={site} />
      </EditorialShell>
    );
  }

  if (route.kind === "privacy") {
    return (
      <EditorialShell basePath={basePath} menuItems={menuItems} pageTitle={`Política de privacidade - ${title}`} site={site}>
        <EditorialPrivacy site={site} />
      </EditorialShell>
    );
  }

  if (route.kind === "not-found") {
    return (
      <EditorialShell basePath={basePath} menuItems={menuItems} pageTitle={`404 - ${title}`} site={site}>
        <EditorialNotFound basePath={basePath} site={site} />
      </EditorialShell>
    );
  }

  return (
    <EditorialShell basePath={basePath} menuItems={menuItems} pageTitle={`Favoritos - ${title}`} site={site}>
      <EditorialFavorites basePath={basePath} site={site} />
    </EditorialShell>
  );
}

export async function generatePublicSiteMetadata({
  basePath = "",
  domain,
  route,
}: Readonly<{
  basePath?: string;
  domain?: string;
  route: PublicSiteRoute;
}>): Promise<Metadata> {
  const resolved = domain ? await resolvePublicSite(domain) : await resolvePublicSiteFromRequest();
  if (resolved.status !== "found") return {};

  const site = resolved.site;
  const siteTitle = getSiteTitle(site);
  const location = [site.city, site.state].filter(Boolean).join(", ");
  const requestOrigin = await getRequestOrigin();
  const metadataOrigin = getSiteMetadataOrigin(site, requestOrigin);
  const canonicalBasePath = metadataOrigin === requestOrigin ? basePath : "";
  let title = site.seo_title || (location ? `${siteTitle} | Imóveis em ${location}` : siteTitle);
  let shareTitle = title;
  let description = cleanMetadataText(site.seo_description || getSiteDescription(site)).slice(0, 160);
  let image = site.hero_image_url || site.logo_url || site.favicon_url || undefined;
  let imageAlt = siteTitle;
  let canonicalPath = buildRouteCanonicalPath(route);
  let shouldIndex = true;

  if (site.maintenance_mode) {
    title = `Manutenção | ${siteTitle}`;
    shareTitle = title;
    description = cleanMetadataText(
      site.maintenance_message || "Este site está temporariamente em manutenção.",
    ).slice(0, 160);
    shouldIndex = false;
  } else if (route.kind === "properties") {
    title = `Imóveis em ${location || "destaque"} | ${siteTitle}`;
    shareTitle = title;
    description = cleanMetadataText(
      location
        ? `Encontre imóveis para comprar e alugar em ${location} com a ${siteTitle}. Consulte casas, apartamentos e outras oportunidades.`
        : `Encontre imóveis para comprar e alugar com a ${siteTitle}. Consulte casas, apartamentos e outras oportunidades.`,
    ).slice(0, 160);
    canonicalPath = buildSiteHref(canonicalBasePath, "/imoveis");
  } else if (route.kind === "about") {
    title = `Sobre | ${siteTitle}`;
    shareTitle = title;
    description = cleanMetadataText(`Conheça a ${siteTitle}${location ? `, imobiliária em ${location}` : ""}, sua história e seu atendimento.`).slice(0, 160);
    canonicalPath = buildSiteHref(canonicalBasePath, "/sobre");
  } else if (route.kind === "contact") {
    title = `Contato | ${siteTitle}`;
    shareTitle = title;
    description = cleanMetadataText(`Fale com a ${siteTitle}${location ? ` em ${location}` : ""}. Encontre telefone, endereço, e-mail e canais de atendimento.`).slice(0, 160);
    canonicalPath = buildSiteHref(canonicalBasePath, "/contato");
  } else if (route.kind === "privacy") {
    title = `Política de privacidade | ${siteTitle}`;
    shareTitle = title;
    description = `Política de privacidade da ${siteTitle}.`;
    canonicalPath = buildSiteHref(canonicalBasePath, "/politica-de-privacidade");
  } else if (route.kind === "favorites") {
    title = `Favoritos | ${siteTitle}`;
    shareTitle = title;
    shouldIndex = false;
    canonicalPath = buildSiteHref(canonicalBasePath, "/favoritos");
  } else if (route.kind === "not-found") {
    title = `Página não encontrada | ${siteTitle}`;
    shareTitle = title;
    description = "Não encontramos essa página.";
    shouldIndex = false;
    canonicalPath = buildSiteHref(canonicalBasePath, "/");
  } else if (route.kind === "property") {
    const property = await getPublicProperty(site.organization_id, route.propertyCode);
    if (property) {
      const propertyTitle = getPropertyTitle(property);
      title = `${propertyTitle} | ${siteTitle}`;
      shareTitle = propertyTitle;
      description = buildPropertyShareDescription(property) || description;
      image = property.imagem_principal || property.fotos?.[0] || image;
      imageAlt = propertyTitle;
      canonicalPath = buildSiteHref(canonicalBasePath, `/imoveis/${getPropertyCode(property)}`);
    }
  } else {
    canonicalPath = buildSiteHref(canonicalBasePath, "/");
  }

  const canonicalURL = absolutizeURL(canonicalPath, metadataOrigin);
  const absoluteImage = image ? absolutizeURL(image, metadataOrigin) : undefined;
  const favicon = normalizePublicImageUrl(site.favicon_url) || normalizePublicImageUrl(site.logo_url);
  const googleSearchConsoleVerification = normalizeGoogleSearchConsoleVerification(
    site.google_search_console_verification,
  );
  let absoluteFavicon = favicon ? absolutizeURL(favicon, metadataOrigin) : undefined;
  if (site.favicon_url && site.custom_domain && site.domain_verified === true) {
    const storageIcon = getSiteFaviconStorageURL(site.favicon_url, site.organization_id, process.env.NEXT_PUBLIC_SUPABASE_URL);
    if (storageIcon) {
      const version = createHash("sha256").update(storageIcon.href).digest("hex").slice(0, 16);
      absoluteFavicon = absolutizeURL(`/site-favicon?v=${version}`, metadataOrigin);
    }
  }
  const keywords = buildSiteKeywords(site, location);

  return {
    metadataBase: new URL(metadataOrigin),
    title: { absolute: title },
    applicationName: siteTitle,
    description,
    keywords,
    creator: siteTitle,
    publisher: siteTitle,
    verification:
      route.kind === "home" && googleSearchConsoleVerification
        ? { google: googleSearchConsoleVerification }
        : undefined,
    alternates: {
      canonical: canonicalURL,
    },
    icons: absoluteFavicon
      ? {
          icon: [{ url: absoluteFavicon }],
          shortcut: [absoluteFavicon],
          apple: [{ url: absoluteFavicon }],
        }
      : undefined,
    robots: {
      index: shouldIndex,
      follow: shouldIndex,
      googleBot: {
        index: shouldIndex,
        follow: shouldIndex,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
    openGraph: {
      title: shareTitle,
      description,
      url: canonicalURL,
      images: absoluteImage ? [{ url: absoluteImage, width: 1200, height: 630, alt: imageAlt }] : undefined,
      siteName: siteTitle,
      locale: "pt_BR",
      type: "website",
    },
    twitter: {
      card: absoluteImage ? "summary_large_image" : "summary",
      title: shareTitle,
      description,
      images: absoluteImage ? [{ url: absoluteImage, alt: imageAlt }] : undefined,
    },
  };
}

function normalizeGoogleSearchConsoleVerification(value?: string | null) {
  const normalized = value?.trim() || "";
  return /^[A-Za-z0-9_-]{10,255}$/.test(normalized) ? normalized : undefined;
}

function buildSiteKeywords(site: PublicSiteConfig, location: string) {
  const configured = (site.seo_keywords || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const generated = [
    getSiteTitle(site),
    "imóveis",
    "imobiliária",
    location ? `imóveis em ${location}` : "",
    site.city ? `imobiliária em ${site.city}` : "",
  ].filter(Boolean);

  return Array.from(new Set([...configured, ...generated]));
}

export function parsePublicSitePath(path?: string[]): PublicSiteRoute {
  const [segment, second] = path || [];

  if (!segment) return { kind: "home" };
  if (segment === "imoveis" && second) return { kind: "property", propertyCode: second };
  if (segment === "imovel" && second) return { kind: "property", propertyCode: second };
  if (segment === "imoveis") return { kind: "properties", query: {} };
  if (segment === "sobre") return { kind: "about" };
  if (segment === "contato") return { kind: "contact" };
  if (segment === "politica-de-privacidade" || segment === "privacidade" || segment === "privacy-policy") {
    return { kind: "privacy" };
  }
  if (segment === "favoritos") return { kind: "favorites" };

  return { kind: "not-found" };
}

function normalizePropertiesQuery(query: Record<string, string | string[] | undefined>) {
  return {
    page: stringQuery(query.page) || 1,
    limit: 12,
    search: stringQuery(query.search),
    tipo: stringQuery(query.tipo),
    finalidade: normalizePurposeQuery(stringQuery(query.finalidade)),
    cidade: stringQuery(query.cidade),
    bairro: stringQuery(query.bairro),
    condominio: stringQuery(query.condominio),
    quartos: stringQuery(query.quartos),
    suites: stringQuery(query.suites),
    banheiros: stringQuery(query.banheiros),
    vagas: stringQuery(query.vagas),
    mobilia: stringQuery(query.mobilia),
    area_util_min: numericQuery(query.area_util_min),
    area_util_max: numericQuery(query.area_util_max),
    area_total_min: numericQuery(query.area_total_min),
    area_total_max: numericQuery(query.area_total_max),
    aceita_financiamento: stringQuery(query.aceita_financiamento),
    aceita_permuta: stringQuery(query.aceita_permuta),
    min_price: numericQuery(query.min_price) || numericQuery(query.minPrice),
    max_price: numericQuery(query.max_price) || numericQuery(query.maxPrice),
  };
}

function stringQuery(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0] || "";
  return value || "";
}

function numericQuery(value: string | string[] | undefined) {
  const parsed = parseNumericFilter(stringQuery(value));
  return parsed === undefined ? "" : String(parsed);
}

function normalizePurposeQuery(value: string) {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return "";
  if (["aluguel", "locacao", "locação", "rent"].includes(normalized)) return "locacao";
  if (["venda e aluguel", "venda locacao", "venda locação", "venda/locacao", "venda/locação", "venda/aluguel", "venda_locacao"].includes(normalized)) {
    return "venda_locacao";
  }
  if (["temporada", "season"].includes(normalized)) return "temporada";
  if (["venda", "sale"].includes(normalized)) return "venda";
  return normalized;
}

function buildRouteCanonicalPath(route: PublicSiteRoute) {
  if (route.kind === "home") return "/";
  if (route.kind === "about") return "/sobre";
  if (route.kind === "contact") return "/contato";
  if (route.kind === "privacy") return "/politica-de-privacidade";
  if (route.kind === "favorites") return "/favoritos";
  if (route.kind === "property") return `/imoveis/${route.propertyCode}`;
  if (route.kind === "not-found") return "/";
  return "/imoveis";
}

function buildPropertyShareDescription(property: Awaited<ReturnType<typeof getPublicProperty>>) {
  if (!property) return "";
  const location = getPropertyLocation(property);
  const price = formatPrice(getPropertyPrice(property));
  const parts = [location, price && price !== "Consulte" ? price : "", cleanMetadataText(property.descricao || "").slice(0, 120)]
    .filter(Boolean);
  return cleanMetadataText(parts.join(" | ")).slice(0, 180);
}

async function getRelatedPublicProperties(organizationId: string, property: PublicProperty) {
  const price = getPropertyPrice(property);
  const queries: Array<Record<string, string | number | undefined>> = [
    {
      tipo: property.tipo_imovel || undefined,
      finalidade: property.finalidade || undefined,
      min_price: price ? Math.max(0, Math.round(price * 0.75)) : undefined,
      max_price: price ? Math.round(price * 1.25) : undefined,
      limit: 8,
    },
    {
      tipo: property.tipo_imovel || undefined,
      cidade: property.cidade || undefined,
      limit: 8,
    },
  ];

  const related = new Map<string, PublicProperty>();
  for (const query of queries) {
    if (related.size >= 3) break;
    const data = await getPublicProperties(organizationId, query);
    data.properties
      .filter((item) => item.id !== property.id)
      .forEach((item) => {
        if (!related.has(item.id)) related.set(item.id, item);
      });
  }

  return Array.from(related.values()).slice(0, 3);
}

async function getRequestOrigin() {
  const headerStore = await headers();
  const proto = headerStore.get("x-forwarded-proto") || "https";
  const host = headerStore.get("x-forwarded-host") || headerStore.get("host");
  if (host) return `${proto}://${host}`.replace(/\/+$/, "");
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://app.vimobcrm.com.br").replace(/\/+$/, "");
}

function getSiteMetadataOrigin(site: PublicSiteConfig, requestOrigin: string) {
  if (!site.custom_domain || site.domain_verified !== true) return requestOrigin;

  const domain = site.custom_domain.trim();
  if (!domain) return requestOrigin;

  try {
    const url = new URL(/^https?:\/\//i.test(domain) ? domain : `https://${domain}`);
    return url.origin;
  } catch {
    return requestOrigin;
  }
}

function absolutizeURL(value: string, origin: string) {
  const cleaned = value.trim();
  if (!cleaned) return origin;
  try {
    return new URL(cleaned, origin).toString();
  } catch {
    return origin;
  }
}

function cleanMetadataText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

export function buildMetadataTitle(site: PublicSiteConfig, suffix?: string) {
  const title = getSiteTitle(site);
  return suffix ? `${suffix} - ${title}` : title;
}
