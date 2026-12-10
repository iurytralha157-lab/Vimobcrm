import { SITE_THEME_COLOR_DEFAULTS } from "@/config/site-theme";
import type { OrganizationSite } from "@/hooks/use-organization-site";

import type { AboutStat, SiteFormData, SiteFormPatch } from "./site-editor-types";

const DEFAULT_FEATURES = [
  { title: "Imóveis Selecionados", description: "Curadoria dos melhores imóveis da região com critérios rigorosos de qualidade", icon: "building" },
  { title: "Atendimento Personalizado", description: "Equipe dedicada e treinada para encontrar o imóvel ideal para você", icon: "users" },
  { title: "Experiência no Mercado", description: "Anos de experiência e centenas de clientes satisfeitos no setor imobiliário", icon: "award" },
  { title: "Compromisso", description: "Seu sonho é a nossa prioridade e trabalhamos para realizá-lo", icon: "heart" },
];

const ABOUT_STAT_SLOTS = 6;
const INTEGRATION_FIELDS = new Set<keyof SiteFormData>(["google_analytics_id", "gtm_id"]);
const NULLABLE_TEXT_FIELDS = new Set<keyof SiteFormData>([
  "subdomain", "custom_domain", "meta_pixel_id", "google_ads_id", "head_scripts", "body_scripts",
]);

const COLOR_FIELDS = new Set<keyof SiteFormData>(["primary_color", "secondary_color", "accent_color", "background_color", "text_color", "card_color"]);
const HEX_COLOR = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;

type SiteField = keyof SiteFormData;

export type SiteEditorDraft = {
  values: SiteFormPatch;
  original: SiteFormPatch;
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function entries(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function sameValue(left: unknown, right: unknown) {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

function statSlots(value: unknown): AboutStat[] {
  const stats = entries(value).map((entry) => {
    const stat = record(entry);
    return { value: text(stat.value), label: text(stat.label) };
  });
  return [...stats, ...Array.from({ length: Math.max(0, ABOUT_STAT_SLOTS - stats.length) }, () => ({ value: "", label: "" }))];
}

export function siteToEditorForm(site: OrganizationSite): SiteFormData {
  return {
    is_active: site.is_active,
    maintenance_mode: site.maintenance_mode,
    maintenance_message: site.maintenance_message || "",
    subdomain: site.subdomain || "",
    custom_domain: site.custom_domain || "",
    site_title: site.site_title || "",
    site_description: site.site_description || "",
    primary_color: site.primary_color || SITE_THEME_COLOR_DEFAULTS.primary,
    secondary_color: site.secondary_color || SITE_THEME_COLOR_DEFAULTS.secondary,
    accent_color: site.accent_color || SITE_THEME_COLOR_DEFAULTS.accent,
    site_theme: site.site_theme || "dark",
    background_color: site.background_color || SITE_THEME_COLOR_DEFAULTS.background,
    text_color: site.text_color || SITE_THEME_COLOR_DEFAULTS.text,
    card_color: site.card_color || SITE_THEME_COLOR_DEFAULTS.card,
    watermark_enabled: Boolean(site.watermark_enabled),
    watermark_position: site.watermark_position || "bottom-right",
    watermark_opacity: site.watermark_opacity ?? 30,
    watermark_size: site.watermark_size ?? 80,
    whatsapp: site.whatsapp || "",
    phone: site.phone || "",
    email: site.email || "",
    address: site.address || "",
    city: site.city || "",
    state: site.state || "",
    instagram: site.instagram || "",
    facebook: site.facebook || "",
    youtube: site.youtube || "",
    linkedin: site.linkedin || "",
    about_title: site.about_title || "",
    about_text: site.about_text || "",
    about_subtitle: site.about_subtitle || "",
    about_stats: statSlots(site.about_stats),
    about_checkmarks: Array.isArray(site.about_checkmarks) ? site.about_checkmarks.filter((item) => typeof item === "string") : ["Atendimento personalizado", "Imóveis verificados", "Suporte completo"],
    about_features: Array.isArray(site.about_features) ? site.about_features.map((entry) => {
      const feature = record(entry);
      return { ...feature, title: text(feature.title), description: text(feature.description), icon: text(feature.icon) };
    }) : DEFAULT_FEATURES,
    seo_title: site.seo_title || "",
    seo_description: site.seo_description || "",
    seo_keywords: site.seo_keywords || "",
    google_analytics_id: site.google_analytics_id || "",
    gtm_id: site.gtm_id || "",
    meta_pixel_id: site.meta_pixel_id || "",
    google_ads_id: site.google_ads_id || "",
    head_scripts: site.head_scripts || "",
    body_scripts: site.body_scripts || "",
    hero_title: site.hero_title || "",
    hero_subtitle: site.hero_subtitle || "",
    show_about_on_home: site.show_about_on_home ?? false,
  };
}

function putField<Key extends SiteField>(fields: SiteFormPatch, field: Key, value: SiteFormPatch[Key]) {
  fields[field] = value;
}

export function editSiteDraft(draft: SiteEditorDraft | undefined, baseline: SiteFormData, patch: SiteFormPatch): SiteEditorDraft {
  const values = { ...draft?.values };
  const original = { ...draft?.original };

  for (const field of Object.keys(patch) as SiteField[]) {
    const value = patch[field];
    if (value === undefined || INTEGRATION_FIELDS.has(field)) continue;
    if (sameValue(value, baseline[field])) {
      delete values[field];
      delete original[field];
      continue;
    }
    if (!Object.hasOwn(values, field)) putField(original, field, baseline[field]);
    putField(values, field, value);
  }

  return { values, original };
}

type SavePlan =
  | { status: "ready"; payload: Partial<OrganizationSite> }
  | { status: "conflict"; fields: SiteField[] }
  | { status: "invalid"; message: string };

export function prepareSiteEditorSave(site: OrganizationSite, baseline: SiteFormData, draft: SiteEditorDraft): SavePlan {
  const payload: Record<string, unknown> = {};
  const fields = (Object.keys(draft.values) as SiteField[]).filter((field) => !sameValue(draft.values[field], baseline[field]));
  const conflicts = fields.filter((field) => !sameValue(draft.original[field], baseline[field]));
  if (conflicts.length > 0) return { status: "conflict", fields: conflicts };

  for (const field of fields) {
    const value = draft.values[field];

    if (field === "about_stats" && draft.values.about_stats) {
      const stats = draft.values.about_stats;
      const originalStats = entries(site.about_stats);
      const updatedStats: unknown[] = [];
      for (const [index, stat] of stats.entries()) {
        if (sameValue(stat, baseline.about_stats[index])) {
          if (index < originalStats.length) updatedStats.push(originalStats[index]);
          continue;
        }
        const number = stat.value.trim();
        const label = stat.label.trim();
        if (Boolean(number) !== Boolean(label)) {
          return { status: "invalid", message: `Preencha o número e a legenda do indicador ${index + 1}, ou limpe os dois campos.` };
        }
        if (number && label) updatedStats.push({ ...record(originalStats[index]), value: number, label });
      }
      payload[field] = updatedStats;
    } else if (field === "about_features" && draft.values.about_features) {
      const available = entries(site.about_features);
      const used = new Set<number>();
      const features: unknown[] = [];
      for (const feature of draft.values.about_features) {
        const index = baseline.about_features.findIndex((candidate, i) => i < available.length && !used.has(i) && sameValue(candidate, feature));
        if (index >= 0) {
          used.add(index);
          features.push(available[index]);
        } else if (feature.title.trim()) {
          features.push(feature);
        } else {
          return { status: "invalid", message: "Preencha o título do diferencial ou remova o item." };
        }
      }
      payload[field] = features;
    } else if (field === "site_title" && !String(value ?? "").trim()) {
      return { status: "invalid", message: "Informe o nome do site antes de salvar." };
    } else if (COLOR_FIELDS.has(field) && !HEX_COLOR.test(String(value ?? ""))) {
      return { status: "invalid", message: "Uma das cores em “Modelo e cores” não é válida. Use o formato #RRGGBB, por exemplo #FF4529." };
    } else {
      payload[field] = typeof value === "string" && NULLABLE_TEXT_FIELDS.has(field) ? value.trim() || null : value;
    }
  }

  return { status: "ready", payload };
}
