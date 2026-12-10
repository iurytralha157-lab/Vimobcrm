import type { OrganizationSite } from "@/hooks/use-organization-site";
import type { SiteAssetType } from "@/lib/api/site";
import type { SiteExtras } from "@/lib/site/site-extras";

export type AboutStat = { value: string; label: string };
export type AboutFeature = { title: string; description: string; icon: string };

/** Values displayed by the editor. Photos and lists save on their own. */
export type SiteFormData = {
  is_active: boolean;
  maintenance_mode: boolean;
  maintenance_message: string;
  subdomain: string;
  custom_domain: string;
  site_title: string;
  site_description: string;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  site_theme: string;
  background_color: string;
  text_color: string;
  card_color: string;
  watermark_enabled: boolean;
  watermark_position: string;
  watermark_opacity: number;
  watermark_size: number;
  whatsapp: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  instagram: string;
  facebook: string;
  youtube: string;
  linkedin: string;
  about_title: string;
  about_text: string;
  about_subtitle: string;
  about_stats: AboutStat[];
  about_checkmarks: string[];
  about_features: AboutFeature[];
  seo_title: string;
  seo_description: string;
  seo_keywords: string;
  google_analytics_id: string;
  gtm_id: string;
  meta_pixel_id: string;
  google_ads_id: string;
  head_scripts: string;
  body_scripts: string;
  hero_title: string;
  hero_subtitle: string;
  show_about_on_home: boolean;
};

export type ExtendedOrganizationSite = OrganizationSite & {
  about_subtitle?: string | null;
  about_stats?: AboutStat[] | null;
  about_checkmarks?: string[] | null;
  about_features?: AboutFeature[] | null;
  gtm_id?: string | null;
  meta_pixel_id?: string | null;
  google_ads_id?: string | null;
  head_scripts?: string | null;
  body_scripts?: string | null;
};

export type SiteFormPatch = Partial<SiteFormData>;

/** Props every section receives from the page. */
export type SiteSectionProps = {
  site: ExtendedOrganizationSite;
  form: SiteFormData;
  set: (patch: SiteFormPatch) => void;
  canManage: boolean;
  /** Replaces an image or detaches it when file is null. Changes take effect immediately. */
  saveAsset: (type: SiteAssetType, file: File | null) => Promise<unknown>;
  /** Extra settings (form, WhatsApp button, home sections…). Saved by the same "Salvar alterações". */
  extras: SiteExtras;
  setExtras: (change: (current: SiteExtras) => SiteExtras) => void;
  /** False while the extras are loading or when the API could not return them: their controls stay locked. */
  extrasReady: boolean;
};
