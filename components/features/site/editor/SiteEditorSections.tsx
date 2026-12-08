"use client";

/* eslint-disable @next/next/no-img-element */

import { useState } from "react";
import Link from "next/link";

import { SITE_THEME_COLOR_PRESETS } from "@/config/site-theme";
import { getSiteAssetAccept } from "@/hooks/use-organization-site";
import { cn } from "@/lib/utils";
import {
  AreaField,
  B_I,
  B_SM,
  Badge,
  GripIcon,
  IN,
  LBL,
  ROW,
  SI,
  SS,
  Section,
  Seg,
  SelectField,
  Svg,
  TextField,
  Toggle,
  ToggleRow,
  UploadDrop,
  grid,
  useFilePicker,
} from "./site-editor-ui";
import type { AboutFeature, SiteSectionProps } from "./site-editor-types";
import type { SiteAddressError } from "./site-editor-publication";

export const SERIF = "[font-family:var(--ed-serif,'Instrument_Serif'),Georgia,serif] font-normal";
export const EDITORIAL_COLORS = Object.freeze({ paper: "#F3F0EA", ink: "#121417", accent: "#E8772E" });
const HEX = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;

export function luminance(hex: string) {
  if (!HEX.test(hex || "")) return 0;
  const full = hex.length === 4 ? `#${hex.slice(1).split("").map((c) => c + c).join("")}` : hex;
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(full.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** "Proposta" chip used where the CRM has no saved setting yet: the control shows what the site does today. */
function Proposal() {
  return <Badge tone="g" dot={false}>Proposta</Badge>;
}

/* ============================================================== GERAL */

export function GeneralStep({
  site,
  form,
  set,
  canManage,
  saveAsset,
  vimobAddress,
  addressError,
  onOpenGuide,
}: SiteSectionProps & { vimobAddress: string; addressError: SiteAddressError | null; onOpenGuide: () => void }) {
  const domain = form.custom_domain.trim();
  const domainChanged = domain !== (site.custom_domain?.trim() || "");
  const verified = !domainChanged && Boolean(domain && site.domain_verified);
  const name = form.site_title.trim() || "Sua imobiliária";
  const favicon = site.favicon_url || site.logo_url;
  return (
    <>
      <Section
        icon={<Svg><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /><circle cx="12" cy="12" r="4" /></Svg>}
        title="Situação do site"
        sub="Publique, tire do ar ou coloque em manutenção"
      >
        <ToggleRow
          title="Site publicado"
          sub="Desligado, ninguém acessa o site; os imóveis continuam no CRM"
          on={form.is_active}
          disabled={!canManage}
          onToggle={() => set({ is_active: !form.is_active, ...(form.is_active ? { maintenance_mode: false } : {}) })}
        />
        <ToggleRow
          title="Modo manutenção"
          sub="Mostra um aviso no lugar do site enquanto você ajusta"
          on={form.maintenance_mode}
          disabled={!canManage}
          onToggle={() => set({
            maintenance_mode: !form.maintenance_mode,
            ...(!form.maintenance_mode && !form.maintenance_message.trim()
              ? { maintenance_message: "Estamos atualizando nosso site. Volte em instantes ou fale com a gente pelo WhatsApp." }
              : {}),
          })}
        />
        {form.maintenance_mode ? (
          <TextField label="Mensagem para os visitantes" value={form.maintenance_message} maxLength={500} disabled={!canManage} onChange={(value) => set({ maintenance_message: value })} />
        ) : null}
      </Section>

      <Section
        icon={<Svg><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></Svg>}
        title="Endereço do site"
        sub="Endereço gratuito do Vimob e domínio próprio"
      >
        <div style={grid(240)}>
          <TextField
            label="Endereço Vimob"
            required={form.is_active && !verified}
            value={form.subdomain}
            placeholder="sua-imobiliaria"
            help={`Fica ${vimobAddress}`}
            error={addressError?.field === "subdomain" ? addressError.message : undefined}
            disabled={!canManage}
            onChange={(value) => set({ subdomain: value.toLowerCase() })}
          />
          <TextField
            label="Domínio próprio"
            value={form.custom_domain}
            placeholder="www.suaimobiliaria.com.br"
            error={addressError?.field === "custom_domain" ? addressError.message : undefined}
            disabled={!canManage}
            onChange={(value) => set({ custom_domain: value.trim().toLowerCase() })}
          />
        </div>
        <div className={ROW}>
          {domainChanged ? <Badge tone="o">Alteração não salva</Badge> : verified ? <Badge>Verificado</Badge> : domain ? <Badge tone="o">Aguardando verificação</Badge> : <Badge tone="g">Sem domínio próprio</Badge>}
          <span className={cn(SS, "flex-1")}>
            {domainChanged
              ? "Salve o endereço para atualizar a configuração de domínio."
              : verified
                ? "O Vimob confirmou o domínio cadastrado."
              : domain
                ? "Siga o passo a passo para apontar o DNS e ativar o certificado."
                : "Você pode usar só o endereço Vimob ou conectar um domínio seu."}
          </span>
          <button type="button" className={B_SM} onClick={onOpenGuide}>Ver passo a passo</button>
        </div>
      </Section>

      <Section
        icon={<Svg><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="11" r="2.5" /><path d="M14 10h4M14 14h4" /></Svg>}
        title="Identidade"
        sub="As imagens são salvas ao trocar ou remover"
      >
        <div style={grid(240)}>
          <TextField label="Nome do site" required value={form.site_title} maxLength={180} placeholder="Nome da sua imobiliária" disabled={!canManage} onChange={(value) => set({ site_title: value })} />
          <TextField label="Descrição curta" value={form.site_description} maxLength={500} placeholder="Imóveis para comprar e alugar em sua cidade." disabled={!canManage} onChange={(value) => set({ site_description: value })} />
        </div>
        <div style={grid(150)}>
          <UploadDrop
            label="logo do topo"
            className="min-h-[104px]"
            disabled={!canManage}
            accept={getSiteAssetAccept("logo")}
            onFile={(file) => saveAsset("logo", file)}
            onRemove={site.logo_url ? () => saveAsset("logo", null) : undefined}
          >
            {site.logo_url
              ? <img src={site.logo_url} alt="Logo do topo" className="max-h-12 max-w-[85%] object-contain" />
              : <span className={cn(SERIF, "text-[22px] text-[#151515] dark:text-[var(--app-text-primary)]")}>{name}</span>}
            <span className={SS}>Logo do topo</span>
          </UploadDrop>
          <UploadDrop
            label="logo do rodapé"
            className="min-h-[104px] !bg-[#121417] text-[#bbb] !shadow-none"
            disabled={!canManage}
            accept={getSiteAssetAccept("footer_logo")}
            onFile={(file) => saveAsset("footer_logo", file)}
            onRemove={site.footer_logo_url ? () => saveAsset("footer_logo", null) : undefined}
          >
            {site.footer_logo_url
              ? <img src={site.footer_logo_url} alt="Logo do rodapé" className="max-h-12 max-w-[85%] object-contain" />
              : site.logo_url
                ? <img src={site.logo_url} alt="Logo do topo usada no rodapé" className="max-h-12 max-w-[85%] object-contain" />
                : <span className={cn(SERIF, "text-[22px] text-white")}>{name}</span>}
            <span className={cn(SS, "!text-[#aaa]")}>Logo do rodapé · versão clara</span>
          </UploadDrop>
          <UploadDrop
            label="ícone da aba"
            className="min-h-[104px]"
            disabled={!canManage}
            accept={getSiteAssetAccept("favicon")}
            onFile={(file) => saveAsset("favicon", file)}
            onRemove={site.favicon_url ? () => saveAsset("favicon", null) : undefined}
          >
            {favicon
              ? <img src={favicon} alt={site.favicon_url ? "Ícone da aba" : "Logo do topo usado como ícone da aba"} className="h-8 w-8 rounded-[6px] object-cover" />
              : <span className={SI} style={{ width: 32, height: 32 }}>{name.charAt(0).toUpperCase()}</span>}
            <span className={SS}>Ícone da aba · 64×64</span>
          </UploadDrop>
        </div>
      </Section>
    </>
  );
}

/* ============================================================== MODELO E CORES */

const MODELS = [
  { id: "editorial", name: "Editorial", desc: "Fotos grandes, títulos elegantes e animações", bg: "#F3F0EA", bar: "#121417", fg: "#121417", card: "#ddd4c4", sample: "Imóveis de destaque.", serif: true, isNew: true },
  { id: "dark", name: "Clássico escuro", desc: "O modelo atual, com fundo escuro", bg: "#0D0D0D", bar: "#1E293B", fg: "#ffffff", card: "#262626", sample: "Imóveis em destaque", serif: false, isNew: false },
  { id: "light", name: "Clássico claro", desc: "O modelo atual, com fundo branco", bg: "#ffffff", bar: "#1E293B", fg: "#1A1A1A", card: "#eef0f2", sample: "Imóveis em destaque", serif: false, isNew: false },
] as const;

const WM_POSITIONS = [["center", "Centro"], ["bottom-right", "Canto inferior direito"], ["bottom-left", "Canto inferior esquerdo"]] as const;
const WM_SIZES = [["80", "Médio"], ["60", "Pequeno"], ["120", "Grande"]] as const;

export function ModelStep({ form, set, canManage }: SiteSectionProps) {
  const ed = form.site_theme === "editorial";
  const dark = form.site_theme === "dark";
  const pick = (id: string) => {
    if (id === "editorial") set({ site_theme: id, background_color: EDITORIAL_COLORS.paper, secondary_color: EDITORIAL_COLORS.ink, text_color: EDITORIAL_COLORS.ink });
    if (id === "dark") set({ site_theme: id, background_color: SITE_THEME_COLOR_PRESETS.dark.background, secondary_color: "#1E293B", text_color: SITE_THEME_COLOR_PRESETS.dark.text });
    if (id === "light") set({ site_theme: id, background_color: SITE_THEME_COLOR_PRESETS.light.background, secondary_color: "#1E293B", text_color: SITE_THEME_COLOR_PRESETS.light.text });
  };
  const rows = [
    { key: "primary_color" as const, label: "Principal", help: "Botões, destaques e palavras em itálico", opts: ["#E8772E", "#C9A15B", "#2F6FD6", "#2E8B57"] },
    { key: "secondary_color" as const, label: ed ? "Escura" : "Secundária", help: ed ? "Faixas escuras, cabeçalho de vidro e textos" : "Cabeçalho e detalhes", opts: ["#121417", "#14233A", "#1E2B24", "#7B8794"] },
    { key: "background_color" as const, label: "Fundo", help: "Cor de fundo das páginas", opts: dark ? ["#0D0D0D", "#111827", "#1A1A1A", "#0B1320"] : ["#F3F0EA", "#FFFFFF", "#F2F3F5", "#F4EFE6"] },
  ];
  const contrastWarn = ed && luminance(form.secondary_color) > 0.2;
  const opacityOptions = Array.from(new Set([30, 50, 70, form.watermark_opacity])).sort((a, b) => a - b).map((value) => [String(value), `${value}%`] as const);
  const positionOptions = WM_POSITIONS.some(([id]) => id === form.watermark_position)
    ? WM_POSITIONS
    : [...WM_POSITIONS, [form.watermark_position, form.watermark_position === "top-left" ? "Canto superior esquerdo" : "Canto superior direito"] as const];
  const sizeValue = form.watermark_size <= 60 ? "60" : form.watermark_size <= 100 ? "80" : "120";

  return (
    <>
      <Section
        icon={<Svg><rect x="3" y="3" width="7" height="9" rx="1" /><rect x="14" y="3" width="7" height="5" rx="1" /><rect x="14" y="12" width="7" height="9" rx="1" /><rect x="3" y="16" width="7" height="5" rx="1" /></Svg>}
        title="Modelo do site"
        sub="Troque quando quiser; textos, imóveis e cores continuam"
      >
        <div style={grid(180)}>
          {MODELS.map((model) => {
            const on = form.site_theme === model.id;
            return (
              <button
                key={model.id}
                type="button"
                aria-pressed={on}
                disabled={!canManage}
                onClick={() => pick(model.id)}
                className={cn(
                  "flex cursor-pointer flex-col gap-2 rounded-[8px] border-0 bg-white p-2 text-left font-light text-inherit disabled:cursor-not-allowed dark:bg-white/[.06]",
                  on && "shadow-[inset_0_0_0_2px_#ff4529]",
                )}
              >
                <span className="relative block h-[104px] overflow-hidden rounded-[6px]" style={{ background: model.bg }}>
                  <span className="absolute left-[10px] right-[10px] top-[9px] h-1.5 rounded-[3px]" style={{ background: model.bar }} />
                  <span className={cn("absolute left-[10px] top-[30px] text-[17px] leading-[1.05]", model.serif && SERIF)} style={{ color: model.fg }}>{model.sample}</span>
                  <span className="absolute bottom-[10px] left-[10px] flex gap-[5px]">
                    {[0, 1, 2].map((index) => <span key={index} className="h-[26px] w-[38px] rounded-[4px]" style={{ background: model.card }} />)}
                  </span>
                </span>
                <span className="flex items-center gap-[6px] text-[12px] font-normal">
                  {model.name}
                  {model.isNew ? <Badge tone="o" dot={false} className="h-4 text-[9px]">Novo</Badge> : null}
                </span>
                <span className={SS}>{model.desc}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section
        icon={<Svg><circle cx="12" cy="12" r="9" /><circle cx="8" cy="10" r="1.2" /><circle cx="12" cy="7.5" r="1.2" /><circle cx="16" cy="10" r="1.2" /></Svg>}
        title="Cores da imobiliária"
        sub={ed ? "No Editorial: principal, tom escuro e fundo claro" : "Cores do modelo clássico"}
      >
        {rows.map((row) => {
          const value = form[row.key] || "";
          return (
            <div key={row.key} className={cn(ROW, "flex-wrap")}>
              <span className="min-w-0 flex-[1_1_200px]">
                <span className="block">{row.label}</span>
                <span className={SS}>{row.help}</span>
              </span>
              <span className="flex items-center gap-[6px]">
                {row.opts.map((hex) => {
                  const on = value.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Usar ${hex}`}
                      aria-pressed={on}
                      disabled={!canManage}
                      onClick={() => set({ [row.key]: hex })}
                      className="h-[34px] w-[34px] shrink-0 cursor-pointer rounded-[6px] border-0 disabled:cursor-not-allowed"
                      style={{ background: hex, boxShadow: on ? "0 0 0 2px #fff, 0 0 0 4px #ff4529" : "inset 0 0 0 1px rgba(15,23,42,.12)" }}
                    />
                  );
                })}
                <input
                  className={cn(IN, "w-24 bg-[#f4f5f6] font-mono text-[11px] dark:bg-white/[.04]")}
                  type="text"
                  value={value.toUpperCase()}
                  maxLength={7}
                  aria-label={`Código da cor ${row.label}`}
                  disabled={!canManage}
                  onChange={(event) => {
                    const next = event.target.value.trim();
                    set({ [row.key]: next.startsWith("#") ? next : `#${next}` });
                  }}
                />
              </span>
            </div>
          );
        })}
        {contrastWarn ? (
          <div className={cn(ROW, "bg-[#fff4ef] dark:bg-[#ff4529]/10")}>
            <span className={SI} style={{ width: 24, height: 24 }}>!</span>
            <span className="flex-1">Essa cor escura está clara demais para textos. O site vai usar o grafite padrão no lugar dela.</span>
          </div>
        ) : null}
      </Section>

      <Section
        icon={<Svg><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M8 15h8" /></Svg>}
        title="Marca d'água nas fotos"
        sub="Aplicada nas fotos dos imóveis publicadas no site"
        actions={<Toggle on={form.watermark_enabled} label="Marca d'água" disabled={!canManage} onClick={() => set({ watermark_enabled: !form.watermark_enabled })} />}
      >
        {form.watermark_enabled ? (
          <div style={grid(170)}>
            <SelectField label="Posição" value={form.watermark_position} options={positionOptions} disabled={!canManage} onChange={(value) => set({ watermark_position: value })} />
            <SelectField label="Opacidade" value={String(form.watermark_opacity)} options={opacityOptions} disabled={!canManage} onChange={(value) => set({ watermark_opacity: Number(value) })} />
            <SelectField label="Tamanho" value={sizeValue} options={WM_SIZES} disabled={!canManage} onChange={(value) => set({ watermark_size: Number(value) })} />
          </div>
        ) : null}
      </Section>
    </>
  );
}

/* ============================================================== PÁGINA INICIAL */

const HOME_SECTIONS = [
  ["destaque", "Imóveis de destaque", "Carrossel com os imóveis marcados como destaque"],
  ["novos", "Chegaram agora", "Últimos imóveis cadastrados"],
  ["categorias", "Categorias", "Apartamentos, casas, coberturas…"],
  ["aluguel", "Para alugar", "Faixa com imóveis de aluguel"],
  ["ajuda", "Como podemos ajudar", "Comprar, alugar e anunciar"],
  ["sobre", "Nossa história", "Resumo da página Sobre com os números"],
  ["bairros", "Bairros", "Lista de bairros com imóveis"],
] as const;

export function HomeStep({ site, form, set, canManage, saveAsset }: SiteSectionProps) {
  const hero = useFilePicker((file) => saveAsset("hero", file), getSiteAssetAccept("hero"));
  const banner = useFilePicker((file) => saveAsset("banner", file), getSiteAssetAccept("banner"));
  const place = [form.city.trim(), form.state.trim()].filter(Boolean).join(" · ") || "sua cidade";
  return (
    <>
      <Section
        icon={<Svg><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-5-5L5 21" /></Svg>}
        title="Capa da página inicial"
        sub="Foto grande do topo e o texto em cima dela"
      >
        <div className="grid items-start gap-3 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="relative aspect-video overflow-hidden rounded-[8px] bg-[#ddd] dark:bg-white/10">
            {site.hero_image_url ? <img src={site.hero_image_url} alt="Foto de capa atual" className="block h-full w-full object-cover" /> : null}
            {hero.busy ? <span className="absolute inset-0 grid place-items-center bg-white/70 text-[11px]">Salvando…</span> : null}
            <span className="absolute inset-x-2 bottom-2 flex flex-wrap gap-[6px]">
              <button type="button" className={B_SM} disabled={!canManage || hero.busy} onClick={hero.open}>{site.hero_image_url ? "Trocar foto" : "Enviar foto"}</button>
              {site.hero_image_url ? <button type="button" className={B_SM} disabled={!canManage || hero.busy} onClick={() => hero.run(() => saveAsset("hero", null))}>Remover capa</button> : null}
              <button type="button" className={B_SM} disabled title="Em breve">Ajustar enquadramento</button>
            </span>
            {hero.input}
          </div>
          <div className="flex flex-col gap-[10px]">
            <TextField label="Título da capa" value={form.hero_title} maxLength={120} placeholder="Encontre o imóvel dos seus sonhos, com exclusividade." disabled={!canManage} onChange={(value) => set({ hero_title: value })} />
            <TextField label="Frase pequena acima do título" value={form.hero_subtitle} maxLength={160} placeholder={`Imóveis para comprar e alugar em ${place}`} disabled={!canManage} onChange={(value) => set({ hero_subtitle: value })} />
            <p className={SS}>Vazio, o site usa o texto padrão do modelo. Use até 60 caracteres no título para caber em 2 linhas.</p>
          </div>
        </div>
        <div className={cn(ROW, "flex-wrap")}>
          <span className={SI} style={{ width: 24, height: 24, background: "rgba(15,23,42,.08)", color: "#666" }}>i</span>
          <span className="flex-1">Foto das páginas internas (Imóveis, Sobre, Contato)</span>
          <Seg
            label="Foto das páginas internas"
            width={240}
            value={site.page_banner_url ? "other" : "same"}
            options={[["same", "Mesma da capa"], ["other", site.page_banner_url ? "Outra foto · trocar" : "Outra foto"]]}
            disabled={!canManage || banner.busy}
            onChange={(value) => {
              if (value === "other") banner.open();
              else if (site.page_banner_url) banner.run(() => saveAsset("banner", null));
            }}
          />
          {banner.input}
        </div>
      </Section>

      <Section
        icon={<Svg><path d="M4 6h16M4 12h16M4 18h10" /></Svg>}
        title="Seções da página inicial"
        sub="Ligue, desligue e arraste para mudar a ordem"
        actions={<Proposal />}
      >
        {HOME_SECTIONS.map(([id, name, description]) => (
          <ToggleRow
            key={id}
            leading={<GripIcon />}
            title={name}
            sub={description}
            label={`Mostrar ${name}`}
            on={id === "sobre" ? form.show_about_on_home : true}
            disabled={!canManage || id !== "sobre"}
            onToggle={id === "sobre" ? () => set({ show_about_on_home: !form.show_about_on_home }) : undefined}
          />
        ))}
      </Section>
    </>
  );
}

/* ============================================================== FORMULÁRIO E LEADS */

const FORM_FIELDS = [
  ["nome", "Nome", "Sempre pedido para criar o lead", true, "req"],
  ["tel", "Telefone / WhatsApp", "Sempre pedido; é por ele que o corretor chama", true, "req"],
  ["email", "E-mail", "Campo do lead", false, "opt"],
  ["horario", "Melhor horário para contato", "Manhã, tarde ou noite", false, "opt"],
  ["interesse", "Interesse", "Comprar, alugar ou anunciar", false, "off"],
  ["msg", "Mensagem", "Texto livre", false, "opt"],
] as const;
const FIELD_MODES = [["off", "Não pedir"], ["opt", "Opcional"], ["req", "Obrigatório"]] as const;

export function FormStep({ form }: SiteSectionProps) {
  const hasWhatsapp = Boolean(form.whatsapp.trim());
  return (
    <>
      <Section
        icon={<Svg><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6M22 11h-6" /></Svg>}
        title="Quem recebe os leads do site"
        sub="Vale para o formulário, o botão de WhatsApp e o “Agendar visita”"
        actions={<Proposal />}
      >
        <Seg label="Destino dos leads" value="fila" options={[["fila", "Fila de distribuição"], ["usuario", "Um usuário direto"]]} disabled />
        <div style={grid(220)}>
          <SelectField
            label="Fila de distribuição"
            required
            value="site"
            options={[["site", "Fila com origem “Site”"]]}
            disabled
            help={<>Hoje é a fila com origem “Site” que decide · <Link href="/crm/management/distribution" className="text-[#b3330f] underline-offset-2 hover:underline dark:text-[#ff8a73]">Abrir filas</Link></>}
          />
          <SelectField label="Funil e coluna de entrada" value="fila" options={[["fila", "Definido pela fila"]]} disabled />
        </div>
        <ToggleRow title="Aluguel vai para outro destino" sub="Leads de imóveis para alugar seguem para outra fila" on={false} disabled />
      </Section>

      <Section
        icon={<Svg><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></Svg>}
        title="Campos do formulário"
        sub="O que o visitante preenche no Contato e na ficha do imóvel"
        actions={<Proposal />}
      >
        {FORM_FIELDS.map(([id, name, description, locked, mode]) => (
          <div key={id} className={cn(ROW, "flex-wrap")}>
            <span className="min-w-0 flex-[1_1_200px]">
              <span className="block">{name}</span>
              <span className={SS}>{description}</span>
            </span>
            {locked
              ? <Badge tone="g" dot={false}>Sempre pedido</Badge>
              : <Seg label={name} width={236} value={mode} options={FIELD_MODES} disabled />}
          </div>
        ))}
        <TextField label="Mensagem depois de enviar" value="Recebemos seu contato! Um corretor vai falar com você em instantes." disabled />
      </Section>

      <Section
        icon={<Svg fill><path d="M12.05 2C6.5 2 2 6.5 2 12c0 1.8.5 3.5 1.3 5L2 22l5.2-1.4c1.5.8 3.1 1.2 4.8 1.2 5.5 0 10-4.5 10-10S17.6 2 12.05 2z" /></Svg>}
        iconStyle={{ background: "rgba(37,211,102,.55)" }}
        title="Botão de WhatsApp"
        sub={hasWhatsapp ? "Botão flutuante e “Chamar no WhatsApp” da ficha" : "Escondido: cadastre o número em Contato e redes"}
        actions={<span className="flex items-center gap-2"><Proposal /><Toggle on={hasWhatsapp} label="Botão de WhatsApp" disabled /></span>}
      >
        {hasWhatsapp ? (
          <>
            <div style={grid(220)}>
              <SelectField label="Antes de abrir o WhatsApp" value="lead" options={[["lead", "Pedir nome e telefone (vira lead)"]]} disabled />
              <SelectField label="Número que atende" value="site" options={[["site", `Número da imobiliária · ${form.whatsapp}`]]} disabled />
            </div>
            <TextField label="Mensagem pronta" value="Olá, vim pelo site e tenho interesse no imóvel {código}." disabled />
          </>
        ) : null}
      </Section>
    </>
  );
}

/* ============================================================== SOBRE */

export function AboutStep({ site, form, set, canManage, saveAsset }: SiteSectionProps) {
  const [editing, setEditing] = useState<number | null>(null);
  const features = form.about_features;
  const stats = form.about_stats;
  const setFeature = (index: number, patch: Partial<AboutFeature>) =>
    set({ about_features: features.map((item, i) => (i === index ? { ...item, ...patch } : item)) });
  return (
    <>
      <Section
        icon={<Svg><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></Svg>}
        title="Nossa história"
        sub="Página Sobre e bloco da página inicial"
      >
        <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
          <div className="flex flex-col gap-[10px]">
            <TextField label="Título da página" value={form.about_title} placeholder={`Sobre a ${form.site_title || "imobiliária"}`} disabled={!canManage} onChange={(value) => set({ about_title: value })} />
            <TextField label="Frase de destaque" value={form.about_subtitle} placeholder="Transformando planos em bons negócios imobiliários." disabled={!canManage} onChange={(value) => set({ about_subtitle: value })} />
            <AreaField label="Texto" height={96} value={form.about_text} placeholder="Conte como a imobiliária nasceu e como trabalha." disabled={!canManage} onChange={(value) => set({ about_text: value })} />
          </div>
          <UploadDrop
            label="foto da equipe"
            className="aspect-[4/5] p-0"
            disabled={!canManage}
            accept={getSiteAssetAccept("about")}
            onFile={(file) => saveAsset("about", file)}
            onRemove={site.about_image_url ? () => saveAsset("about", null) : undefined}
          >
            {site.about_image_url ? (
              <img src={site.about_image_url} alt="Foto da equipe" className="absolute inset-0 h-full w-full object-cover" />
            ) : (
              <>
                <Svg size={20}><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-5-5L5 21" /></Svg>
                <span className={SS}>Foto da equipe</span>
              </>
            )}
          </UploadDrop>
        </div>
      </Section>

      <Section
        icon={<Svg><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></Svg>}
        title="Números"
        sub="Aparecem com contagem animada no site; em branco, não aparecem"
      >
        <div style={grid(150, 8)}>
          {stats.map((stat, index) => (
            <div key={index} className={cn(ROW, "flex-col items-stretch gap-[6px]")}>
              <input className={cn(IN, "bg-[#f4f5f6] text-[15px] dark:bg-white/[.04]")} value={stat.value} placeholder={["500+", "98%", "15+", "50+"][index] ?? "Número"} maxLength={12} aria-label={`Número ${index + 1}`} disabled={!canManage} onChange={(event) => set({ about_stats: stats.map((item, i) => (i === index ? { ...item, value: event.target.value } : item)) })} />
              <input className={cn(IN, "bg-[#f4f5f6] dark:bg-white/[.04]")} value={stat.label} placeholder={["Imóveis negociados", "Clientes satisfeitos", "Anos de experiência", "Parceiros"][index] ?? "Legenda"} maxLength={60} aria-label={`Legenda do número ${index + 1}`} disabled={!canManage} onChange={(event) => set({ about_stats: stats.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)) })} />
            </div>
          ))}
        </div>
      </Section>

      <Section
        icon={<Svg><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" /></Svg>}
        title="Como trabalhamos"
        sub={`${features.length} ${features.length === 1 ? "diferencial" : "diferenciais"} da página Sobre`}
        actions={(
          <button
            type="button"
            className={B_SM}
            disabled={!canManage || features.length >= 6}
            onClick={() => { set({ about_features: [...features, { title: "", description: "", icon: "star" }] }); setEditing(features.length); }}
          >
            Adicionar
          </button>
        )}
      >
        {features.map((feature, index) => (
          editing === index ? (
            <div key={index} className={cn(ROW, "flex-wrap items-start")}>
              <span className={cn(LBL, "w-[22px] pt-[10px]")}>{String(index + 1).padStart(2, "0")}</span>
              <span className="flex min-w-0 flex-[1_1_240px] flex-col gap-[6px]">
                <input autoFocus className={cn(IN, "bg-[#f4f5f6] dark:bg-white/[.04]")} value={feature.title} placeholder="Atendimento consultivo" maxLength={80} aria-label="Título do diferencial" disabled={!canManage} onChange={(event) => setFeature(index, { title: event.target.value })} />
                <input className={cn(IN, "bg-[#f4f5f6] dark:bg-white/[.04]")} value={feature.description} placeholder="Uma frase sobre esse diferencial" maxLength={200} aria-label="Descrição do diferencial" disabled={!canManage} onChange={(event) => setFeature(index, { description: event.target.value })} />
              </span>
              <span className="flex gap-[6px] pt-[3px]">
                <button type="button" className={B_SM} disabled={!canManage} onClick={() => { set({ about_features: features.filter((_, i) => i !== index) }); setEditing(null); }}>Remover</button>
                <button type="button" className={cn(B_SM, "bg-[#ff4529] font-normal text-white dark:bg-[#ff4529]")} onClick={() => setEditing(null)}>Pronto</button>
              </span>
            </div>
          ) : (
            <div key={index} className={ROW}>
              <span className={cn(LBL, "w-[22px]")}>{String(index + 1).padStart(2, "0")}</span>
              <span className="min-w-0 flex-1">
                <span className="block">{feature.title || "Sem título"}</span>
                <span className={SS}>{feature.description}</span>
              </span>
              <button type="button" className={B_I} aria-label={`Editar ${feature.title}`} disabled={!canManage} onClick={() => setEditing(index)}>
                <Svg size={14}><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></Svg>
              </button>
            </div>
          )
        ))}
      </Section>
    </>
  );
}

/* ============================================================== CONTATO E REDES */

export function ContactStep({ form, set, canManage }: SiteSectionProps) {
  return (
    <>
      <Section
        icon={<Svg><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" /></Svg>}
        title="Canais de atendimento"
        sub="Aparecem no rodapé e na página Contato"
      >
        <div style={grid(200)}>
          <TextField label="WhatsApp" inputMode="tel" value={form.whatsapp} placeholder="(61) 90000-0000" disabled={!canManage} onChange={(value) => set({ whatsapp: value })} />
          <TextField label="Telefone" inputMode="tel" value={form.phone} placeholder="(61) 0000-0000" disabled={!canManage} onChange={(value) => set({ phone: value })} />
          <TextField label="E-mail" type="email" inputMode="email" value={form.email} placeholder="contato@suaimobiliaria.com.br" disabled={!canManage} onChange={(value) => set({ email: value })} />
        </div>
        <div className="grid gap-[10px] grid-cols-[minmax(0,2fr)_minmax(0,1fr)_90px] max-[520px]:grid-cols-1">
          <TextField label="Endereço" value={form.address} placeholder="Rua, número e bairro" disabled={!canManage} onChange={(value) => set({ address: value })} />
          <TextField label="Cidade" value={form.city} placeholder="Brasília" disabled={!canManage} onChange={(value) => set({ city: value })} />
          <TextField label="UF" value={form.state} placeholder="DF" maxLength={2} disabled={!canManage} onChange={(value) => set({ state: value.toUpperCase() })} />
        </div>
        <ToggleRow title="Mostrar mapa do escritório" sub="Aparece sozinho na página Contato quando o endereço está preenchido" on={Boolean(form.address.trim())} disabled />
      </Section>

      <Section
        icon={<Svg><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></Svg>}
        title="Redes sociais"
        sub="Só aparecem no site as que estiverem preenchidas"
      >
        <div style={grid(200)}>
          <TextField label="Instagram" inputMode="url" value={form.instagram} placeholder="instagram.com/suaimobiliaria" disabled={!canManage} onChange={(value) => set({ instagram: value })} />
          <TextField label="Facebook" inputMode="url" value={form.facebook} placeholder="facebook.com/suaimobiliaria" disabled={!canManage} onChange={(value) => set({ facebook: value })} />
          <TextField label="YouTube" inputMode="url" value={form.youtube} placeholder="youtube.com/@suaimobiliaria" disabled={!canManage} onChange={(value) => set({ youtube: value })} />
          <TextField label="LinkedIn" inputMode="url" value={form.linkedin} placeholder="linkedin.com/company/suaimobiliaria" disabled={!canManage} onChange={(value) => set({ linkedin: value })} />
        </div>
      </Section>
    </>
  );
}

/* ============================================================== SEO E RASTREAMENTO */

export function SeoStep({ form, set, canManage, googleUrl, searchConsoleOk, onOpenIntegration }: SiteSectionProps & { googleUrl: string; searchConsoleOk: boolean; onOpenIntegration: (id: string) => void }) {
  const [editingId, setEditingId] = useState<"meta" | "ads" | null>(null);
  const [scriptsOpen, setScriptsOpen] = useState(() => Boolean(form.head_scripts.trim() || form.body_scripts.trim()));
  const title = form.seo_title || form.site_title || "Nome da imobiliária";
  const description = form.seo_description || form.site_description || "Casas e apartamentos para comprar e alugar.";
  const trackers = [
    { id: "google-analytics", name: "Google Analytics", help: "Visitas e origem do tráfego", ok: Boolean(form.google_analytics_id), okText: "Conectado", cta: form.google_analytics_id ? "Abrir integração" : "Conectar" },
    { id: "google-tag-manager", name: "Google Tag Manager", help: "Tags do site", ok: Boolean(form.gtm_id), okText: "Conectado", cta: form.gtm_id ? "Abrir integração" : "Conectar" },
    { id: "google-search-console", name: "Google Search Console", help: "Aparecer no Google", ok: searchConsoleOk, okText: "Verificado", cta: searchConsoleOk ? "Abrir integração" : "Conectar" },
    { id: "meta", name: "Meta Pixel", help: "Anúncios do Facebook e Instagram", ok: Boolean(form.meta_pixel_id.trim()), okText: "Conectado", cta: form.meta_pixel_id.trim() ? "Editar ID" : "Adicionar ID" },
    { id: "ads", name: "Google Ads", help: "Conversões de anúncios", ok: Boolean(form.google_ads_id.trim()), okText: "Conectado", cta: form.google_ads_id.trim() ? "Editar ID" : "Adicionar ID" },
  ];
  return (
    <>
      <Section
        icon={<Svg><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>}
        title="Como aparece no Google"
        sub="Título e descrição da página inicial"
      >
        <div className="grid items-start gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-[10px]">
            <TextField label={`Título no Google · ${form.seo_title.length}/60`} value={form.seo_title} placeholder={form.site_title} disabled={!canManage} onChange={(value) => set({ seo_title: value.slice(0, 70) })} />
            <AreaField label="Descrição · até 160 caracteres" value={form.seo_description} maxLength={170} placeholder={form.site_description || "Casas e apartamentos para comprar e alugar…"} disabled={!canManage} onChange={(value) => set({ seo_description: value })} />
          </div>
          <div className={cn(ROW, "flex-col items-start gap-[3px] p-[14px]")}>
            <span className={SS}>{googleUrl}</span>
            <span className="text-[16px] text-[#1a0dab] [font-family:Arial,sans-serif] dark:text-[#8ab4f8]">{title}</span>
            <span className="text-[12px] leading-[1.5] text-[#4d5156] [font-family:Arial,sans-serif] dark:text-[var(--app-text-secondary)]">{description}</span>
          </div>
        </div>
      </Section>

      <Section
        icon={<Svg><path d="M3 3v18h18" /><path d="m7 15 4-4 3 3 5-6" /></Svg>}
        title="Rastreamento"
        sub="Ferramentas que medem visitas e anúncios"
      >
        {trackers.map((tracker) => (
          <div key={tracker.id} className="flex flex-col gap-[6px]">
            <div className={cn(ROW, "flex-wrap")}>
              <span className="min-w-0 flex-[1_1_180px]">
                <span className="block">{tracker.name}</span>
                <span className={SS}>{tracker.help}</span>
              </span>
              <Badge tone={tracker.ok ? "ok" : "g"}>{tracker.ok ? tracker.okText : "Não configurado"}</Badge>
              <button
                type="button"
                className={cn(B_SM, "bg-[#f4f5f6] dark:bg-white/[.04]")}
                disabled={!canManage && (tracker.id === "meta" || tracker.id === "ads")}
                onClick={() => (tracker.id === "meta" || tracker.id === "ads" ? setEditingId(editingId === tracker.id ? null : tracker.id) : onOpenIntegration(tracker.id))}
              >
                {tracker.cta}
              </button>
            </div>
            {editingId === tracker.id ? (
              <div className={cn(ROW, "flex-wrap")}>
                <input
                  autoFocus
                  className={cn(IN, "min-w-0 flex-[1_1_200px] bg-[#f4f5f6] dark:bg-white/[.04]")}
                  aria-label={tracker.id === "meta" ? "Meta Pixel ID" : "Google Ads ID"}
                  placeholder={tracker.id === "meta" ? "123456789012345" : "AW-123456789"}
                  inputMode={tracker.id === "meta" ? "numeric" : "text"}
                  value={tracker.id === "meta" ? form.meta_pixel_id : form.google_ads_id}
                  onChange={(event) => set(tracker.id === "meta" ? { meta_pixel_id: event.target.value.trim() } : { google_ads_id: event.target.value.trim() })}
                />
                <button type="button" className={B_SM} onClick={() => setEditingId(null)}>Pronto</button>
              </div>
            ) : null}
          </div>
        ))}
      </Section>

      <Section
        icon={<Svg><path d="m16 18 6-6-6-6M8 6l-6 6 6 6" /></Svg>}
        title="Scripts personalizados"
        sub="Executam apenas no domínio próprio verificado e autorizado para scripts."
        actions={<Toggle on={scriptsOpen} label="Mostrar scripts" onClick={() => setScriptsOpen(!scriptsOpen)} />}
      >
        {scriptsOpen ? (
          <div style={grid(240)}>
            <AreaField label="No <head>" mono value={form.head_scripts} placeholder="<script>…</script>" disabled={!canManage} onChange={(value) => set({ head_scripts: value })} />
            <AreaField label="No fim do <body>" mono value={form.body_scripts} placeholder="<script>…</script>" disabled={!canManage} onChange={(value) => set({ body_scripts: value })} />
          </div>
        ) : null}
      </Section>
    </>
  );
}

/* ============================================================== IMÓVEIS E BUSCA (topo) */

export function PurposesSection() {
  return (
    <Section
      icon={<Svg><path d="M3 10 12 3l9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /></Svg>}
      title="O que aparece no site"
      sub="Abas do topo e da busca"
      actions={<Proposal />}
    >
      {[["Comprar", "Imóveis à venda"], ["Alugar", "Imóveis para alugar"], ["Lançamentos", "Imóveis com finalidade Lançamento"]].map(([name, description]) => (
        <ToggleRow key={name} title={name} sub={description} label={`Mostrar ${name}`} on disabled />
      ))}
    </Section>
  );
}

