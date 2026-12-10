/* eslint-disable @next/next/no-img-element */

import type { ReactNode } from "react";
import Link from "next/link";

import type { PublicSiteConfig } from "@/lib/api/public-site-server";
import { PublicContactForm } from "../PublicContactForm";
import { PublicContactLeadDialog } from "../PublicContactLeadDialog";
import { PublicFavoritesClient } from "../PublicFavoritesClient";
import {
  DEFAULT_HERO_IMAGE,
  buildSiteHref,
  getPublicEmailHref,
  getPublicPhoneHref,
  getSiteTitle,
  normalizePublicImageUrl,
} from "../public-site-utils";
import { StatsGrid } from "./EditorialHome";
import { getEditorialColors } from "./editorial-theme";

const DEFAULT_CHECKMARKS = ["Atendimento personalizado", "Imóveis verificados", "Suporte completo"];
const DEFAULT_FEATURES = [
  { title: "Curadoria de imóveis", description: "Opções selecionadas para quem quer comprar, vender ou alugar com tranquilidade." },
  { title: "Atendimento consultivo", description: "Equipe preparada para entender o seu momento e indicar o caminho mais seguro." },
  { title: "Experiência de mercado", description: "Processo claro desde o primeiro contato até a conclusão da negociação." },
  { title: "Segurança no processo", description: "Informações organizadas e acompanhamento próximo em cada etapa." },
];

function bannerOf(site: PublicSiteConfig) {
  return normalizePublicImageUrl(site.page_banner_url || site.hero_image_url, DEFAULT_HERO_IMAGE);
}

export function EditorialPageBand({
  aside,
  breadcrumb,
  children,
  image,
  paddingBottom = 56,
}: Readonly<{
  aside?: ReactNode;
  breadcrumb?: ReactNode;
  children: ReactNode;
  image: string;
  paddingBottom?: number;
}>) {
  return (
    <section className="ed-dark" style={{ position: "relative", overflow: "hidden", padding: `clamp(110px, 13vw, 146px) 0 ${paddingBottom}px` }}>
      <div className="ed-kb"><img src={image} alt="" decoding="async" style={{ objectPosition: "center 60%" }} /></div>
      <div className="ed-shade" />
      <div className="ed-wrap ed-page-band">
        {breadcrumb ? <span className="ed-mono ed-fade-in" style={{ color: "var(--ed-ac)" }}>{breadcrumb}</span> : null}
        <h1 className="ed-serif ed-page-title">{children}</h1>
        {aside ? <p className="ed-fade-in ed-page-lead">{aside}</p> : null}
      </div>
    </section>
  );
}

export function EditorialAbout({ basePath, site }: Readonly<{ basePath: string; site: PublicSiteConfig }>) {
  const title = getSiteTitle(site);
  const aboutImage = normalizePublicImageUrl(site.about_image_url);
  const stats = site.about_stats?.filter(({ value, label }) => value.trim() && label.trim()).slice(0, 4) ?? [];
  const checkmarks = site.about_checkmarks?.length ? site.about_checkmarks : DEFAULT_CHECKMARKS;
  const features = site.about_features?.length ? site.about_features : DEFAULT_FEATURES;
  const href = (path: string) => buildSiteHref(basePath, path);

  return (
    <>
      <EditorialPageBand image={bannerOf(site)} breadcrumb="Sobre" paddingBottom={80}>
        {site.about_title?.trim() ? (
          <span className="ed-lm"><span>{site.about_title.trim()}</span></span>
        ) : (
          <>
            <span className="ed-lm"><span>Sobre a</span></span>
            <span className="ed-lm"><span><em>{title}</em>.</span></span>
          </>
        )}
      </EditorialPageBand>

      <section style={{ padding: "110px 0 90px" }}>
        <div className="ed-wrap">
          <p className="ed-serif ed-rv" style={{ margin: 0, fontSize: 40, lineHeight: 1.18, maxWidth: 980 }}>
            {site.about_subtitle?.trim() || <>Transformando planos em <em>bons negócios</em> imobiliários — com atendimento próximo, informação clara e bons imóveis.</>}
          </p>
        </div>
      </section>

      <section style={{ padding: "0 0 120px" }}>
        <div className="ed-wrap ed-split" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 80, alignItems: "center" }}>
          <div className="ed-ph ed-rv-img" style={{ aspectRatio: "5 / 6" }}>
            {aboutImage ? <img src={aboutImage} alt={`Equipe da ${title}`} loading="lazy" decoding="async" /> : <span className="ed-ph-empty ed-serif" style={{ fontSize: 40 }}>{title}</span>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
            <span className="ed-mono ed-muted ed-rv">Nossa história</span>
            <p className="ed-rv" style={{ margin: 0, fontSize: 18, lineHeight: 1.75, whiteSpace: "pre-line" }}>
              {site.about_text?.trim() || `${title} nasceu para simplificar a jornada imobiliária com atendimento próximo, informação clara e bons imóveis.`}
            </p>
            <div className="ed-rv" style={{ display: "flex", flexDirection: "column", borderTop: "1px solid var(--ed-line)" }}>
              {checkmarks.map((item) => (
                <span key={item} style={{ display: "flex", gap: 14, alignItems: "center", padding: "16px 0", borderBottom: "1px solid var(--ed-line)", fontSize: 16 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: "var(--ed-ac)", flex: "0 0 8px" }} />
                  {item}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {stats.length > 0 ? (
        <section className="ed-dark" style={{ padding: "100px 0" }}>
          <div className="ed-wrap">
            <StatsGrid stats={stats} size={64} columns={stats.length} />
          </div>
        </section>
      ) : null}

      <section style={{ padding: "120px 0" }}>
        <div className="ed-wrap">
          <div className="ed-rv" style={{ display: "flex", flexDirection: "column", gap: 18, marginBottom: 48 }}>
            <span className="ed-mono ed-muted">Como trabalhamos</span>
            <h2 className="ed-serif ed-h2" style={{ margin: 0, fontSize: 48, lineHeight: 1 }}>Do primeiro contato <em>às chaves</em>.</h2>
          </div>
          <div style={{ borderBottom: "1px solid var(--ed-line)" }}>
            {features.map((feature, index) => (
              <div key={feature.title} className="ed-row ed-row-light ed-rv" style={{ gridTemplateColumns: "80px 1fr 1.2fr", padding: "34px 0" }}>
                <span className="ed-mono ed-muted">{String(index + 1).padStart(2, "0")}</span>
                <span className="ed-serif" style={{ fontSize: 32, lineHeight: 1.05 }}>{feature.title}</span>
                <span className="ed-muted" style={{ fontSize: 16, lineHeight: 1.6 }}>{feature.description}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="ed-dark" style={{ padding: "130px 0" }}>
        <div className="ed-wrap" style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 32 }}>
          <h2 className="ed-serif ed-h1 ed-rv" style={{ margin: 0, fontSize: 60, lineHeight: 1, maxWidth: 820 }}>Vamos conversar sobre o <em>seu</em> imóvel?</h2>
          <div className="ed-rv" style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
            <Link className="ed-btn ed-btn-ac" href={href("/contato")}>Falar com a equipe <span className="ed-arr">→</span></Link>
            <Link className="ed-btn ed-btn-ghost" href={href("/imoveis")}>Ver imóveis</Link>
          </div>
        </div>
      </section>
    </>
  );
}

export function EditorialContact({ basePath, site }: Readonly<{ basePath: string; site: PublicSiteConfig }>) {
  const title = getSiteTitle(site);
  const colors = getEditorialColors(site);
  const privacyHref = buildSiteHref(basePath, "/politica-de-privacidade");
  const phoneHref = getPublicPhoneHref(site.phone);
  const emailHref = getPublicEmailHref(site.email);
  const address = [site.address, site.city, site.state].filter(Boolean).join(", ");
  // "Mostrar mapa do escritório" (Configurações › Site) can hide it even with an address.
  const mapSrc = address && site.extras?.show_map !== false ? `https://www.google.com/maps?q=${encodeURIComponent(address)}&output=embed` : "";

  return (
    <>
      <EditorialPageBand image={bannerOf(site)} breadcrumb="Contato" paddingBottom={182} aside="Conte o que procura. A equipe retorna pelo canal que você escolher.">
        <span className="ed-lm"><span>Fale com a <em>equipe</em>.</span></span>
      </EditorialPageBand>

      <section style={{ marginTop: -132, paddingBottom: 110, position: "relative", zIndex: 3 }}>
        <div className="ed-wrap ed-split" style={{ display: "grid", gridTemplateColumns: "1.25fr 1fr", gap: 24, alignItems: "start" }}>
          <div id="ed-contato-form" className="ed-form ed-fade-in" style={{ background: "#fff", borderRadius: 8, padding: 44, animationDelay: ".4s", scrollMarginTop: 110 }}>
            <div className="ed-serif" style={{ fontSize: 32, lineHeight: 1.1, marginBottom: 6 }}>Como podemos ajudar?</div>
            <p className="ed-muted" style={{ margin: "0 0 22px", fontSize: 14 }}>Seu contato entra direto no atendimento da {title}.</p>
            <PublicContactForm extras={site.extras} organizationId={site.organization_id} primaryColor={colors.accent} privacyHref={privacyHref} siteTitle={title} />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {site.whatsapp ? (
              <PublicContactLeadDialog extras={site.extras}
                className="ed-btn ed-btn-wa ed-fade-in"
                organizationId={site.organization_id}
                primaryColor="#25D366"
                privacyHref={privacyHref}
                siteTitle={title}
                triggerLabel={`WhatsApp · ${site.whatsapp}`}
                variant="button"
              />
            ) : null}
            <div className="ed-fade-in" style={{ background: "var(--ed-paper2)", borderRadius: 8, padding: "8px 30px", animationDelay: ".5s" }}>
              {site.phone && phoneHref ? <ContactRow href={phoneHref} label="Telefone" value={site.phone} /> : null}
              {site.email && emailHref ? <ContactRow href={emailHref} label="E-mail" value={site.email} /> : null}
              {address ? <ContactRow label="Endereço" value={address} last /> : null}
            </div>
            {mapSrc ? (
              <div className="ed-fade-in" style={{ borderRadius: 8, overflow: "hidden", background: "var(--ed-paper3)", animationDelay: ".6s" }}>
                <iframe src={mapSrc} title={`Mapa de ${address}`} style={{ display: "block", width: "100%", height: 240, border: 0 }} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section style={{ padding: "0 0 110px" }}>
        <div className="ed-wrap">
          <div className="ed-rv ed-split" style={{ borderTop: "1px solid var(--ed-line)", paddingTop: 48, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 40, alignItems: "center" }}>
            <h2 className="ed-serif ed-h2" style={{ margin: 0, fontSize: 40, lineHeight: 1.05 }}>Tem um imóvel para <em>vender ou alugar</em>?</h2>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "flex-end" }}>
              <a className="ed-btn ed-btn-ac" href="#ed-contato-form">Quero anunciar meu imóvel <span className="ed-arr">→</span></a>
              <Link className="ed-btn ed-btn-line" href={buildSiteHref(basePath, "/imoveis")}>Ver imóveis</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function ContactRow({ href, label, last = false, value }: Readonly<{ href?: string; label: string; last?: boolean; value: string }>) {
  const content = (
    <>
      <span>
        <span className="ed-mono ed-muted">{label}</span>
        <span style={{ display: "block", fontSize: 18, marginTop: 4 }}>{value}</span>
      </span>
      {href ? <span className="ed-arr">→</span> : null}
    </>
  );
  const style = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "22px 0", borderBottom: last ? "0" : "1px solid var(--ed-line)" } as const;
  return href ? <a href={href} style={style}>{content}</a> : <div style={style}>{content}</div>;
}

export function EditorialFavorites({ basePath, site }: Readonly<{ basePath: string; site: PublicSiteConfig }>) {
  return (
    <>
      <EditorialPageBand image={bannerOf(site)} breadcrumb="Favoritos">
        <span className="ed-lm"><span>Seus imóveis <em>salvos</em>.</span></span>
      </EditorialPageBand>
      <section style={{ padding: "56px 0 110px" }}>
        <div className="ed-wrap"><PublicFavoritesClient basePath={basePath} site={site} /></div>
      </section>
    </>
  );
}

export function EditorialPrivacy({ site }: Readonly<{ site: PublicSiteConfig }>) {
  const title = getSiteTitle(site);
  const contact = [site.email, site.phone || site.whatsapp].filter(Boolean).join(" | ");
  const address = [site.address, site.city, site.state].filter(Boolean).join(", ");
  const blocks: Array<[string, ReactNode]> = [
    ["Dados coletados", "Podemos coletar nome, telefone, e-mail, mensagem enviada, imóvel de interesse, melhor horário para contato e dados técnicos de navegação usados para atendimento e segurança."],
    ["Finalidade do uso", "Usamos essas informações para responder solicitações, registrar leads no CRM, melhorar o atendimento, acompanhar interesses em imóveis e cumprir obrigações legais."],
    ["Compartilhamento", "Os dados podem ser acessados pela equipe autorizada da imobiliária e por fornecedores essenciais de tecnologia, sempre com finalidade operacional e proteção adequada."],
    ["Armazenamento e segurança", "Mantemos os dados pelo tempo necessário para atendimento, relacionamento comercial e cumprimento legal. Aplicamos controles de acesso e medidas técnicas para proteger as informações."],
    ["Seus direitos", "Você pode solicitar acesso, correção, atualização ou exclusão dos seus dados pessoais pelos canais de contato da imobiliária."],
    ["Contato", contact || address
      ? <>Para falar sobre privacidade, entre em contato com {title}{contact ? ` pelo canal ${contact}` : ""}{address ? ` ou no endereço ${address}` : ""}.</>
      : "Entre em contato com a imobiliária pelos canais informados neste site."],
  ];

  return (
    <>
      <EditorialPageBand image={bannerOf(site)} breadcrumb="Privacidade">
        <span className="ed-lm"><span>Política de <em>privacidade</em>.</span></span>
      </EditorialPageBand>
      <section style={{ padding: "80px 0 110px" }}>
        <div className="ed-wrap" style={{ maxWidth: 900 }}>
          <p className="ed-muted" style={{ margin: "0 0 40px", fontSize: 16, lineHeight: 1.7 }}>Esta política explica como a {title} trata os dados enviados pelos formulários deste site.</p>
          <div style={{ borderBottom: "1px solid var(--ed-line)" }}>
            {blocks.map(([heading, text]) => (
              <div key={heading} className="ed-g2s" style={{ display: "grid", gridTemplateColumns: "240px 1fr", gap: 32, padding: "28px 0", borderTop: "1px solid var(--ed-line)" }}>
                <h2 className="ed-serif" style={{ margin: 0, fontSize: 26, lineHeight: 1.1 }}>{heading}</h2>
                <p style={{ margin: 0, fontSize: 15, lineHeight: 1.75 }}>{text}</p>
              </div>
            ))}
          </div>
          <p className="ed-muted" style={{ marginTop: 32, fontSize: 12 }}>Última revisão do conteúdo padrão: agosto de 2026.</p>
        </div>
      </section>
    </>
  );
}

export function EditorialNotFound({ basePath, site }: Readonly<{ basePath: string; site: PublicSiteConfig }>) {
  return (
    <section className="ed-dark" style={{ position: "relative", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", textAlign: "center", padding: "140px 20px" }}>
      <div className="ed-kb"><img src={bannerOf(site)} alt="" decoding="async" /></div>
      <div className="ed-shade" />
      <div style={{ position: "relative", zIndex: 2, maxWidth: 640, display: "flex", flexDirection: "column", alignItems: "center", gap: 20 }}>
        <span className="ed-mono" style={{ color: "var(--ed-ac)" }}>Página não encontrada</span>
        <h1 className="ed-serif" style={{ margin: 0, fontSize: 140, lineHeight: 0.9 }}><span className="ed-lm"><span>4<em>0</em>4</span></span></h1>
        <p className="ed-muted-d" style={{ margin: 0, fontSize: 16, lineHeight: 1.7 }}>O imóvel pode ter sido atualizado, removido ou o link pode estar incompleto.</p>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
          <Link className="ed-btn ed-btn-ac" href={buildSiteHref(basePath, "/")}>Voltar ao início</Link>
          <Link className="ed-btn ed-btn-ghost" href={buildSiteHref(basePath, "/imoveis")}>Ver imóveis</Link>
        </div>
      </div>
    </section>
  );
}
