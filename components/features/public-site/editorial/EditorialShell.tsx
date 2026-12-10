/* eslint-disable @next/next/no-img-element */

import { Suspense, type ReactNode } from "react";
import Link from "next/link";

import type { PublicSiteConfig, SiteMenuItem } from "@/lib/api/public-site-server";
import {
  buildSiteHref,
  getPublicEmailHref,
  getPublicPhoneHref,
  getSiteDescription,
  getSiteFooterLogoUrl,
  getSiteTitle,
  normalizePublicExternalUrl,
  normalizePublicImageUrl,
} from "../public-site-utils";
import { PublicSiteTracker } from "../PublicSiteTracker";
import { PublicContactLeadDialog } from "../PublicContactLeadDialog";
import { PublicCookieConsent } from "../PublicCookieConsent";
import { PublicSiteScripts } from "../PublicSiteScripts";
import { EXTRA_SOCIAL_ICONS } from "../extra-social-icons";
import { SITE_EXTRA_SOCIAL } from "@/lib/site/site-extras";
import { PublicSiteStructuredData } from "../PublicSiteStructuredData";
import { EditorialHeader, type EditorialNavItem } from "./EditorialHeader";
import { editorialFontClassName } from "./editorial-fonts";
import { getEditorialColors, getEditorialStyle } from "./editorial-theme";
import { getEditorialPurposes, resolveEditorialMenu } from "@/lib/site/editorial-menu";
import "./editorial.css";

export function EditorialShell({
  basePath,
  children,
  glassHeader = false,
  isHome = false,
  menuItems,
  pageTitle,
  propertyCode,
  propertyId,
  propertyTitle,
  site,
}: Readonly<{
  basePath: string;
  children: ReactNode;
  glassHeader?: boolean;
  isHome?: boolean;
  menuItems: SiteMenuItem[];
  pageTitle: string;
  propertyCode?: string;
  propertyId?: string;
  propertyTitle?: string;
  site: PublicSiteConfig;
}>) {
  const title = getSiteTitle(site);
  const colors = getEditorialColors(site);
  const logoUrl = normalizePublicImageUrl(site.logo_url);
  const footerLogoUrl = getSiteFooterLogoUrl(site);
  const phoneHref = getPublicPhoneHref(site.phone);
  const emailHref = getPublicEmailHref(site.email);
  const privacyHref = buildSiteHref(basePath, "/politica-de-privacidade");
  const whatsAppMessage = propertyTitle
    ? `Olá, vim pelo site e tenho interesse no imóvel ${propertyTitle}${propertyCode ? ` (ref. ${propertyCode})` : ""}. Gostaria de receber mais informações.`
    : "Olá, vim pelo site e gostaria de receber mais informações.";
  const location = [site.city, site.state].filter(Boolean).join(" · ");
  const navItems = buildNavItems(basePath, menuItems);
  const purposes = getEditorialPurposes(menuItems);
  const href = (path: string) => buildSiteHref(basePath, path);

  return (
    <div className={`ed-root ${editorialFontClassName}`} style={getEditorialStyle(site)}>
      <PublicSiteStructuredData basePath={basePath} isHome={isHome} site={site} />
      <PublicSiteScripts site={site} />
      <Suspense fallback={null}>
        <PublicSiteTracker organizationId={site.organization_id} pageTitle={pageTitle} propertyId={propertyId} />
      </Suspense>

      <a href="#public-site-content" className="ed-btn ed-btn-ac ed-skip">
        Ir para o conteúdo
      </a>

      <Suspense fallback={null}>
        <EditorialHeader
          brand={title}
          city={location || null}
          contactHref={href("/contato")}
          favoritesHref={href("/favoritos")}
          glassFromStart={glassHeader}
          homeHref={href("/")}
          logoHeight={normalizeLogoDimension(site.logo_height, 48)}
          logoUrl={logoUrl || undefined}
          logoWidth={normalizeLogoDimension(site.logo_width, 176)}
          navItems={navItems}
        />
      </Suspense>

      <main id="public-site-content" tabIndex={-1}>{children}</main>

      {site.whatsapp ? (
        <PublicContactLeadDialog extras={site.extras}
          className="ed-wa-float"
          defaultMessage={whatsAppMessage}
          organizationId={site.organization_id}
          primaryColor={colors.accent}
          privacyHref={privacyHref}
          propertyCode={propertyCode}
          propertyId={propertyId}
          siteTitle={title}
          triggerLabel="Abrir formulário de WhatsApp"
          variant="floating"
        />
      ) : null}

      <footer style={{ background: "var(--ed-ink-deep)", color: "var(--ed-paper)", padding: "90px 0 36px" }}>
        <div className="ed-wrap" style={{ display: "flex", flexDirection: "column", gap: 70 }}>
          <div className="ed-g4" style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr 1fr 1fr", gap: 40 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {footerLogoUrl ? (
                <img src={footerLogoUrl} alt={title} style={{ height: 44, width: "auto", maxWidth: 200, objectFit: "contain", alignSelf: "flex-start" }} loading="lazy" decoding="async" />
              ) : (
                <span className="ed-serif" style={{ fontSize: 40, lineHeight: 1 }}>{title}</span>
              )}
              <p className="ed-muted-d" style={{ margin: 0, fontSize: 14, lineHeight: 1.7, maxWidth: 340 }}>{getSiteDescription(site)}</p>
              <div style={{ display: "flex", gap: 8 }}>
                <SocialLink href={site.instagram} label="Instagram" icon={<><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /></>} />
                <SocialLink href={site.facebook} label="Facebook" icon={<path d="M15 8h-2a2 2 0 0 0-2 2v11M8 13h6" />} />
                <SocialLink href={site.youtube} label="YouTube" icon={<><rect x="2" y="5" width="20" height="14" rx="4" /><path d="m10 9 5 3-5 3Z" /></>} />
                <SocialLink href={site.linkedin} label="LinkedIn" icon={<><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7" /></>} />
                {SITE_EXTRA_SOCIAL.map((network) => <SocialLink key={network.key} href={site.extras?.social[network.key]} label={network.name} icon={EXTRA_SOCIAL_ICONS[network.key]} />)}
              </div>
            </div>
            <FooterColumn title="Encontrar">
              <Link href={href("/imoveis?finalidade=venda")}><span className="ed-ul">Comprar</span></Link>
              {purposes.rent ? <Link href={href("/imoveis?finalidade=locacao")}><span className="ed-ul">Alugar</span></Link> : null}
              {purposes.launch ? <Link href={href("/imoveis?finalidade=lancamento")}><span className="ed-ul">Lançamentos</span></Link> : null}
              <Link href={href("/favoritos")}><span className="ed-ul">Favoritos</span></Link>
            </FooterColumn>
            <FooterColumn title="Empresa">
              <Link href={href("/sobre")}><span className="ed-ul">Sobre</span></Link>
              <Link href={href("/contato")}><span className="ed-ul">Anuncie seu imóvel</span></Link>
              <Link href={href("/contato")}><span className="ed-ul">Contato</span></Link>
              <Link href={privacyHref}><span className="ed-ul">Política de Privacidade</span></Link>
            </FooterColumn>
            <FooterColumn title="Contato">
              {site.phone && phoneHref ? <a href={phoneHref}><span className="ed-ul">{site.phone}</span></a> : null}
              {site.whatsapp ? <span>WhatsApp {site.whatsapp}</span> : null}
              {site.email && emailHref ? <a href={emailHref}><span className="ed-ul">{site.email}</span></a> : null}
              {site.address || site.city ? (
                <span className="ed-muted-d">{[site.address, site.city, site.state].filter(Boolean).join(", ")}</span>
              ) : null}
            </FooterColumn>
          </div>
          <div className="ed-muted-d" style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", borderTop: "1px solid var(--ed-line-d)", paddingTop: 24, fontSize: 12 }}>
            <span>© {new Date().getUTCFullYear()} {site.organization_name || title}. Todos os direitos reservados.</span>
            <a href="#public-site-content"><span className="ed-ul">Voltar ao topo ↑</span></a>
            <span>Site feito com Vimob</span>
          </div>
        </div>
      </footer>

      <PublicCookieConsent
        organizationId={site.organization_id}
        primaryColor={colors.accent}
        privacyHref={privacyHref}
        siteTitle={title}
        variant="editorial"
      />
    </div>
  );
}

function buildNavItems(basePath: string, menuItems: SiteMenuItem[]): EditorialNavItem[] {
  const href = (path: string) => buildSiteHref(basePath, path);
  const items: EditorialNavItem[] = [];

  // Os cinco itens do modelo e os links extras do CRM, na ordem e com o texto definidos na configuração do site.
  for (const entry of resolveEditorialMenu(menuItems)) {
    if (!entry.active) continue;
    if (entry.kind === "fixed") {
      const purpose = entry.fixed.href.split("finalidade=")[1];
      items.push(purpose
        ? { href: href(`/${entry.fixed.href}`), label: entry.label, match: { path: "/imoveis", finalidade: purpose } }
        : { href: href(`/${entry.fixed.href}`), label: entry.label, match: { path: `/${entry.fixed.href}` } });
      continue;
    }
    const raw = entry.row.href.trim();
    if (entry.row.link_type === "external" || /^https?:\/\//i.test(raw)) {
      const safe = normalizePublicExternalUrl(raw);
      if (safe) items.push({ href: safe, label: entry.label, external: true, newTab: entry.row.open_in_new_tab });
      continue;
    }
    items.push({ href: href(raw), label: entry.label });
  }

  return items.slice(0, 7);
}

function FooterColumn({ children, title }: Readonly<{ children: ReactNode; title: string }>) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 14 }}>
      <span className="ed-mono ed-muted-d">{title}</span>
      {children}
    </div>
  );
}

function SocialLink({ href, icon, label }: Readonly<{ href?: string | null; icon: ReactNode; label: string }>) {
  const safeHref = normalizePublicExternalUrl(href);
  if (!safeHref) return null;
  return (
    <a className="ed-icon-btn" href={safeHref} target="_blank" rel="noopener noreferrer" aria-label={label}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">{icon}</svg>
    </a>
  );
}

function normalizeLogoDimension(value: number | null | undefined, fallback: number) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(Math.max(Math.round(value), 24), 320);
}
