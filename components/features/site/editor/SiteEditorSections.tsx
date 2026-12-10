"use client";

/* eslint-disable @next/next/no-img-element */

import { useState } from "react";

import { SITE_THEME_COLOR_PRESETS } from "@/config/site-theme";
import { getSiteAssetAccept } from "@/hooks/use-organization-site";
import { SITE_EXTRA_SOCIAL, SITE_FORM_SUCCESS_DEFAULT, SITE_LEAD_FORM_MAX_QUESTIONS, SITE_WHATSAPP_MESSAGE_DEFAULT, type SiteExtras, type SiteHomeSectionId, type SiteLeadFormFieldKey, type SiteLeadFormQuestion } from "@/lib/site/site-extras";
import { cn } from "@/lib/utils";
import {
  AreaField,
  B_I,
  B_SM,
  Badge,
  IN,
  LBL,
  ROW,
  SI,
  SS,
  Section,
  PlusIcon,
  Seg,
  SelectField,
  Svg,
  TextField,
  Toggle,
  ToggleRow,
  UploadDrop,
  grid,
  useConfirm,
  useFilePicker,
} from "./site-editor-ui";
import type { AboutFeature, SiteSectionProps } from "./site-editor-types";
import type { SiteAddressError } from "./site-editor-publication";
import { Grip, useDragOrder } from "./SiteEditorLists";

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

const MAINTENANCE_DEFAULT = "Estamos atualizando nosso site. Volte em instantes ou fale com a gente pelo WhatsApp.";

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
            ...(!form.maintenance_mode && !form.maintenance_message.trim() ? { maintenance_message: MAINTENANCE_DEFAULT } : {}),
            // Turning it back off drops the suggested text, so nothing is left to save.
            ...(form.maintenance_mode && form.maintenance_message === MAINTENANCE_DEFAULT ? { maintenance_message: site.maintenance_message || "" } : {}),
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
          <span className={cn(SS, "flex-1 max-[760px]:hidden")}>
            {domainChanged
              ? "Salve o endereço para atualizar a configuração de domínio."
              : verified
                ? "O Vimob confirmou o domínio cadastrado."
              : domain
                ? "Siga o passo a passo para apontar o DNS e ativar o certificado."
                : "Você pode usar só o endereço Vimob ou conectar um domínio seu."}
          </span>
          <button type="button" className={cn(B_SM, "max-[760px]:ml-auto")} onClick={onOpenGuide}>Ver passo a passo</button>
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

const HOME_SECTIONS: Record<SiteHomeSectionId, readonly [string, string]> = {
  destaque: ["Imóveis de destaque", "Carrossel com os imóveis marcados como destaque"],
  novos: ["Chegaram agora", "Últimos imóveis cadastrados"],
  categorias: ["Categorias", "Apartamentos, casas, coberturas…"],
  aluguel: ["Para alugar", "Faixa com imóveis de aluguel"],
  ajuda: ["Como podemos ajudar", "Comprar, alugar e anunciar"],
  sobre: ["Nossa história", "Resumo da página Sobre com os números"],
  bairros: ["Bairros", "Lista de bairros com imóveis"],
};

export function HomeStep({ site, form, set, canManage, saveAsset, extras, setExtras, extrasReady }: SiteSectionProps) {
  const editorial = form.site_theme === "editorial";
  // The Classic models build their home page another way, so the list only acts on the Editorial model.
  const sectionsLocked = !canManage || !extrasReady || !editorial;
  const sections = extras.home_sections;
  const drag = useDragOrder(sections, (next) => setExtras((current) => ({
    ...current,
    home_sections: next.flatMap(({ id }) => current.home_sections.filter((section) => section.id === id)),
  })), sectionsLocked);
  const hero = useFilePicker((file) => saveAsset("hero", file), getSiteAssetAccept("hero"));
  const banner = useFilePicker((file) => saveAsset("banner", file), getSiteAssetAccept("banner"));
  const confirm = useConfirm();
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
              <button type="button" className={cn(B_SM, "text-[10px]")} disabled={!canManage || hero.busy} onClick={hero.open}>{site.hero_image_url ? "Trocar foto" : "Enviar foto"}</button>
              {site.hero_image_url ? <button type="button" className={cn(B_SM, "text-[10px]")} disabled={!canManage || hero.busy} onClick={() => confirm.ask({ title: "Remover a foto de capa?", text: "A capa sai do site na hora. Você pode enviar outra foto depois.", action: "Remover", run: () => hero.run(() => saveAsset("hero", null)) })}>Remover capa</button> : null}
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
              else if (site.page_banner_url) confirm.ask({ title: "Voltar a usar a foto da capa?", text: "A foto das páginas internas é removida na hora e o site passa a usar a mesma da capa.", action: "Remover foto", run: () => banner.run(() => saveAsset("banner", null)) });
            }}
          />
          {banner.input}
          {confirm.dialog}
        </div>
      </Section>

      <Section
        icon={<Svg><path d="M4 6h16M4 12h16M4 18h10" /></Svg>}
        title="Seções da página inicial"
        sub={editorial ? "Ligue, desligue e arraste para mudar a ordem" : "A ordem e o liga e desliga valem no modelo Editorial"}
        actions={editorial ? null : <Proposal />}
      >
        {sections.map((section, index) => {
          const [name, description] = HOME_SECTIONS[section.id];
          const about = section.id === "sobre";
          return (
            <div key={section.id} {...drag.rowProps(index)} className={cn(ROW, drag.dragIndex === index && "opacity-50", drag.overIndex === index && drag.dragIndex !== index && "shadow-[inset_0_2px_0_#ff4529]")}>
              <Grip label={name} disabled={sectionsLocked} onMove={(direction) => drag.move(index, index + direction)} />
              <div className="min-w-0 flex-1">
                <div>{name}</div>
                <div className={SS}>{description}</div>
              </div>
              <Toggle
                on={about ? form.show_about_on_home : !editorial || section.on}
                label={`Mostrar ${name}`}
                disabled={about ? !canManage : sectionsLocked}
                onClick={() => {
                  if (about) set({ show_about_on_home: !form.show_about_on_home });
                  else setExtras((current) => ({ ...current, home_sections: current.home_sections.map((item) => (item.id === section.id ? { ...item, on: !item.on } : item)) }));
                }}
              />
            </div>
          );
        })}
      </Section>
    </>
  );
}

/* ============================================================== FORMULÁRIO E LEADS */

const FORM_FIELDS: ReadonlyArray<{ key: SiteLeadFormFieldKey; name: string; description: string }> = [
  { key: "email", name: "E-mail", description: "Campo do lead" },
  { key: "best_time", name: "Melhor horário para contato", description: "Manhã, tarde ou noite" },
  { key: "interest", name: "Interesse", description: "Comprar, alugar ou anunciar" },
  { key: "message", name: "Mensagem", description: "Texto livre" },
];
const FIELD_MODES = [["off", "Não pedir"], ["opt", "Opcional"], ["req", "Obrigatório"]] as const;
const QUESTION_TYPES = [["text", "Texto"], ["options", "Opções"]] as const;
const SOFT = "bg-[#f4f5f6] dark:bg-white/[.04]";

function newQuestionId() {
  return `q_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function FormStep({ form, canManage, extras, setExtras, extrasReady }: SiteSectionProps) {
  const hasWhatsapp = Boolean(form.whatsapp.trim());
  const leadForm = extras.lead_form;
  const button = extras.whatsapp_button;
  const locked = !canManage || !extrasReady;
  const setLeadForm = (change: (current: SiteExtras["lead_form"]) => SiteExtras["lead_form"]) =>
    setExtras((current) => ({ ...current, lead_form: change(current.lead_form) }));
  const setQuestion = (id: string, patch: Partial<SiteLeadFormQuestion>) =>
    setLeadForm((current) => ({ ...current, questions: current.questions.map((question) => (question.id === id ? { ...question, ...patch } : question)) }));
  const setButton = (patch: Partial<SiteExtras["whatsapp_button"]>) =>
    setExtras((current) => ({ ...current, whatsapp_button: { ...current.whatsapp_button, ...patch } }));

  return (
    <>
      {extrasReady ? null : (
        <div className={cn(ROW, "bg-[#fff4ef] dark:bg-[#ff4529]/10")}>
          <span className={SI} style={{ width: 24, height: 24 }}>!</span>
          <span className="flex-1">Não foi possível carregar estas configurações agora. Os controles ficam travados até elas carregarem.</span>
        </div>
      )}

      <Section
        icon={<Svg><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></Svg>}
        title="Campos do formulário"
        sub="O que o visitante preenche no Contato, na ficha do imóvel e antes do WhatsApp"
      >
        {[["Nome", "Sempre pedido para criar o lead"], ["Telefone / WhatsApp", "Sempre pedido; é por ele que o corretor chama"]].map(([name, description]) => (
          <div key={name} className={cn(ROW, "flex-wrap")}>
            <span className="min-w-0 flex-[1_1_200px]">
              <span className="block">{name}</span>
              <span className={SS}>{description}</span>
            </span>
            <Badge tone="g" dot={false}>Sempre pedido</Badge>
          </div>
        ))}
        {FORM_FIELDS.map((field) => (
          <div key={field.key} className={cn(ROW, "flex-wrap")}>
            <span className="min-w-0 flex-[1_1_200px]">
              <span className="block">{field.name}</span>
              <span className={SS}>{field.description}</span>
            </span>
            <span className="w-[236px] max-w-full max-[760px]:w-full">
              <Seg
                label={field.name}
                value={leadForm.fields[field.key]}
                options={FIELD_MODES}
                disabled={locked}
                onChange={(mode) => setLeadForm((current) => ({ ...current, fields: { ...current.fields, [field.key]: mode } }))}
              />
            </span>
          </div>
        ))}
        <TextField
          label="Mensagem depois de enviar"
          value={leadForm.success_message}
          maxLength={200}
          placeholder={SITE_FORM_SUCCESS_DEFAULT}
          help="Em branco, o site mostra o texto acima."
          disabled={locked}
          onChange={(value) => setLeadForm((current) => ({ ...current, success_message: value }))}
        />
      </Section>

      <Section
        icon={<Svg><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01" /></Svg>}
        title="Perguntas próprias"
        sub="Perguntas extras do formulário; as respostas chegam junto com a mensagem do lead"
        actions={(
          <button
            type="button"
            className={B_SM}
            disabled={locked || leadForm.questions.length >= SITE_LEAD_FORM_MAX_QUESTIONS}
            onClick={() => setLeadForm((current) => ({ ...current, questions: [...current.questions, { id: newQuestionId(), label: "", type: "text", options: [], required: false }] }))}
          >
            <PlusIcon /> Adicionar pergunta
          </button>
        )}
      >
        {leadForm.questions.length === 0 ? <p className={SS}>Nenhuma pergunta criada. Use “Adicionar pergunta”.</p> : null}
        {leadForm.questions.map((question, index) => (
          <div key={question.id} className={cn(ROW, "flex-col items-stretch gap-2 p-3")}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn(LBL, "w-[22px]")}>{String(index + 1).padStart(2, "0")}</span>
              <input
                className={cn(IN, SOFT, "min-w-0 flex-[1_1_220px]")}
                value={question.label}
                maxLength={120}
                placeholder="Ex.: Qual faixa de valor você procura?"
                aria-label={`Texto da pergunta ${index + 1}`}
                disabled={locked}
                onChange={(event) => setQuestion(question.id, { label: event.target.value })}
              />
              <span className="w-[160px] max-w-full max-[760px]:w-full">
                <Seg
                  label="Tipo de resposta"
                  value={question.type}
                  options={QUESTION_TYPES}
                  disabled={locked}
                  onChange={(type) => setQuestion(question.id, { type, options: type === "options" && question.options.length < 2 ? ["", ""] : question.options })}
                />
              </span>
            </div>
            {question.type === "options" ? (
              <div className="flex flex-col gap-[6px] pl-[30px] max-[760px]:pl-0">
                {question.options.map((option, optionIndex) => (
                  <div key={optionIndex} className="flex items-center gap-[6px]">
                    <input
                      className={cn(IN, SOFT)}
                      value={option}
                      maxLength={60}
                      placeholder={`Opção ${optionIndex + 1}`}
                      aria-label={`Opção ${optionIndex + 1} da pergunta ${index + 1}`}
                      disabled={locked}
                      onChange={(event) => setQuestion(question.id, { options: question.options.map((item, i) => (i === optionIndex ? event.target.value : item)) })}
                    />
                    <button
                      type="button"
                      className={B_I}
                      aria-label={`Remover opção ${optionIndex + 1}`}
                      disabled={locked || question.options.length <= 2}
                      onClick={() => setQuestion(question.id, { options: question.options.filter((_, i) => i !== optionIndex) })}
                    >
                      <Svg size={13}><path d="M6 6l12 12M18 6 6 18" /></Svg>
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className={cn(B_SM, SOFT, "self-start")}
                  disabled={locked || question.options.length >= 12}
                  onClick={() => setQuestion(question.id, { options: [...question.options, ""] })}
                >
                  <PlusIcon /> Adicionar opção
                </button>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-[10px]">
              <span className="flex flex-1 items-center gap-[10px]">
                <Toggle on={question.required} label={`Resposta obrigatória na pergunta ${index + 1}`} disabled={locked} onClick={() => setQuestion(question.id, { required: !question.required })} />
                <span>Resposta obrigatória</span>
              </span>
              <button
                type="button"
                className={cn(B_SM, SOFT, "text-[#d6331a]")}
                disabled={locked}
                onClick={() => setLeadForm((current) => ({ ...current, questions: current.questions.filter((item) => item.id !== question.id) }))}
              >
                Remover pergunta
              </button>
            </div>
          </div>
        ))}
      </Section>

      <Section
        icon={<Svg fill><path d="M12.05 2C6.5 2 2 6.5 2 12c0 1.8.5 3.5 1.3 5L2 22l5.2-1.4c1.5.8 3.1 1.2 4.8 1.2 5.5 0 10-4.5 10-10S17.6 2 12.05 2z" /></Svg>}
        iconStyle={{ background: "rgba(37,211,102,.55)" }}
        title="Botão de WhatsApp"
        sub={hasWhatsapp ? "Botão flutuante e “Chamar no WhatsApp” da ficha" : "Escondido: cadastre o número em Contato e redes"}
        actions={<Toggle on={hasWhatsapp && button.enabled} label="Botão de WhatsApp" disabled={locked || !hasWhatsapp} onClick={() => setButton({ enabled: !button.enabled })} />}
      >
        {hasWhatsapp && button.enabled ? (
          <>
            <SelectField
              label="Antes de abrir o WhatsApp"
              value={button.ask_first ? "lead" : "direct"}
              options={[["lead", "Pedir nome e telefone (vira lead)"], ["direct", "Abrir o WhatsApp direto (não vira lead)"]]}
              disabled={locked}
              onChange={(value) => setButton({ ask_first: value === "lead" })}
              help={`Atende no número da imobiliária · ${form.whatsapp}`}
            />
            <TextField
              label="Mensagem pronta"
              value={button.message}
              maxLength={300}
              placeholder={SITE_WHATSAPP_MESSAGE_DEFAULT}
              help="Texto que já vem escrito na conversa. Em branco, o site usa o texto acima."
              disabled={locked}
              onChange={(value) => setButton({ message: value })}
            />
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

const SOCIAL_NETWORKS = [
  { key: "instagram", name: "Instagram", placeholder: "instagram.com/suaimobiliaria" },
  { key: "facebook", name: "Facebook", placeholder: "facebook.com/suaimobiliaria" },
  { key: "youtube", name: "YouTube", placeholder: "youtube.com/@suaimobiliaria" },
  { key: "linkedin", name: "LinkedIn", placeholder: "linkedin.com/company/suaimobiliaria" },
] as const;

export function ContactStep({ form, set, canManage, extras, setExtras, extrasReady }: SiteSectionProps) {
  // A network switched on stays open while its link is still empty.
  const [opened, setOpened] = useState<string[]>([]);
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
        <ToggleRow
          title="Mostrar mapa do escritório"
          sub={form.address.trim() ? "Mapa na página Contato, a partir do endereço" : "Preencha o endereço para o mapa poder aparecer"}
          on={Boolean(form.address.trim()) && extras.show_map}
          disabled={!canManage || !extrasReady || !form.address.trim()}
          onToggle={() => setExtras((current) => ({ ...current, show_map: !current.show_map }))}
        />
      </Section>

      <Section
        icon={<Svg><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></Svg>}
        title="Redes sociais"
        sub="Ligue as que a imobiliária usa e cole o link de cada uma"
      >
        {SOCIAL_NETWORKS.map((network) => {
          const value = form[network.key];
          const on = Boolean(value.trim()) || opened.includes(network.key);
          return (
            <div key={network.key} className={cn(ROW, "flex-col items-stretch gap-2")}>
              <div className="flex items-center gap-[10px]">
                <div className="min-w-0 flex-1">
                  <div>{network.name}</div>
                  <div className={cn(SS, "truncate")}>{on ? (value.trim() ? "Aparece no rodapé e na página Contato" : "Cole o link para ela aparecer no site") : "Desligada"}</div>
                </div>
                <Toggle
                  on={on}
                  label={`Mostrar ${network.name}`}
                  disabled={!canManage}
                  onClick={() => {
                    if (on) { setOpened(opened.filter((key) => key !== network.key)); set({ [network.key]: "" }); }
                    else setOpened([...opened, network.key]);
                  }}
                />
              </div>
              {on ? (
                <input
                  className={cn(IN, "bg-[#f4f5f6] dark:bg-white/[.04]")}
                  inputMode="url"
                  aria-label={`Link do ${network.name}`}
                  placeholder={network.placeholder}
                  value={value}
                  disabled={!canManage}
                  onChange={(event) => set({ [network.key]: event.target.value })}
                />
              ) : null}
            </div>
          );
        })}
        {SITE_EXTRA_SOCIAL.map((network) => {
          const value = extras.social[network.key] || "";
          const on = Boolean(value.trim()) || opened.includes(network.key);
          return (
            <div key={network.key} className={cn(ROW, "flex-col items-stretch gap-2")}>
              <div className="flex items-center gap-[10px]">
                <div className="min-w-0 flex-1">
                  <div>{network.name}</div>
                  <div className={cn(SS, "truncate")}>{on ? (value.trim() ? "Aparece no rodapé e na página Contato" : "Cole o link para ela aparecer no site") : "Desligada"}</div>
                </div>
                <Toggle
                  on={on}
                  label={`Mostrar ${network.name}`}
                  disabled={!canManage || !extrasReady}
                  onClick={() => {
                    if (on) { setOpened(opened.filter((key) => key !== network.key)); setExtras((current) => ({ ...current, social: { ...current.social, [network.key]: "" } })); }
                    else setOpened([...opened, network.key]);
                  }}
                />
              </div>
              {on ? (
                <input
                  className={cn(IN, "bg-[#f4f5f6] dark:bg-white/[.04]")}
                  inputMode="url"
                  aria-label={`Link do ${network.name}`}
                  placeholder={network.placeholder}
                  value={value}
                  disabled={!canManage || !extrasReady}
                  onChange={(event) => setExtras((current) => ({ ...current, social: { ...current.social, [network.key]: event.target.value } }))}
                />
              ) : null}
            </div>
          );
        })}
      </Section>
    </>
  );
}

/* ============================================================== SEO E RASTREAMENTO */

export function SeoStep({ form, set, canManage, googleUrl, searchConsoleOk, domainReady, onOpenIntegration }: SiteSectionProps & { googleUrl: string; searchConsoleOk: boolean; domainReady: boolean; onOpenIntegration: (id: string) => void }) {
  const [editingId, setEditingId] = useState<"meta" | "ads" | null>(null);
  const hasScripts = Boolean(form.head_scripts.trim() || form.body_scripts.trim());
  const [scriptsOpen, setScriptsOpen] = useState(hasScripts);
  const title = form.seo_title || form.site_title || "Nome da imobiliária";
  const description = form.seo_description || form.site_description || "Casas e apartamentos para comprar e alugar.";
  const trackers = [
    { id: "google-analytics", name: "Google Analytics", help: "Visitas e origem do tráfego", ok: Boolean(form.google_analytics_id), okText: "Conectado", cta: form.google_analytics_id ? "Abrir integração" : "Conectar" },
    { id: "google-tag-manager", name: "Google Tag Manager", help: "Tags do site · roda só em domínio liberado pela equipe Vimob", ok: Boolean(form.gtm_id), okText: "Conectado", cta: form.gtm_id ? "Abrir integração" : "Conectar" },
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
        <div className="grid items-stretch gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-[10px]">
            <TextField label={`Título no Google · ${form.seo_title.length}/60`} value={form.seo_title} placeholder={form.site_title} disabled={!canManage} onChange={(value) => set({ seo_title: value.slice(0, 70) })} />
            <AreaField label="Descrição · até 160 caracteres" value={form.seo_description} maxLength={170} placeholder={form.site_description || "Casas e apartamentos para comprar e alugar…"} disabled={!canManage} onChange={(value) => set({ seo_description: value })} />
          </div>
          <div className={cn(ROW, "h-full flex-col items-start justify-center gap-[3px] p-[14px]")}>
            <span className={SS}>{googleUrl}</span>
            <span className="text-[16px] text-[#1a0dab] [font-family:Arial,sans-serif] dark:text-[#8ab4f8]">{title}</span>
            <span className="text-[12px] leading-[1.5] text-[#4d5156] [font-family:Arial,sans-serif] dark:text-[var(--app-text-secondary)]">{description}</span>
          </div>
        </div>
      </Section>

      <Section
        icon={<Svg><path d="M3 3v18h18" /><path d="m7 15 4-4 3 3 5-6" /></Svg>}
        title="Rastreamento"
        sub="Disparam depois que o visitante aceita os cookies. Formulário enviado conta como Lead e WhatsApp aberto como Contato"
      >
        {domainReady ? null : (
          <div className={cn(ROW, "bg-[#fff4ef] dark:bg-[#ff4529]/10")}>
            <span className={SI} style={{ width: 24, height: 24 }}>!</span>
            <span className="flex-1">O rastreamento só dispara no domínio próprio verificado. Enquanto o site usa só o endereço Vimob, os IDs ficam guardados, mas não rodam.</span>
          </div>
        )}
        {trackers.map((tracker) => (
          <div key={tracker.id} className="flex flex-col gap-[6px]">
            <div className={cn(ROW, "flex-wrap")}>
              <span className="min-w-0 flex-[1_1_180px]">
                <span className="block">{tracker.name}</span>
                <span className={SS}>{tracker.help}</span>
              </span>
              {tracker.ok && !domainReady && tracker.id !== "google-search-console"
                ? <Badge tone="o">Aguarda domínio</Badge>
                : <Badge tone={tracker.ok ? "ok" : "g"}>{tracker.ok ? tracker.okText : "Não configurado"}</Badge>}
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
        actions={<button type="button" className={B_SM} aria-expanded={scriptsOpen} onClick={() => setScriptsOpen(!scriptsOpen)}>{scriptsOpen ? "Ocultar" : hasScripts ? "Ver scripts" : "Adicionar scripts"}</button>}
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
