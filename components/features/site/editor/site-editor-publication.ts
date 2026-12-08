import type { OrganizationSite } from "@/hooks/use-organization-site";
import { getSitePublicUrl } from "@/lib/site/site-publication";
import { siteCustomDomainSchema, siteSlugSchema } from "@/lib/validation/organization-sites";

type Publication = Pick<OrganizationSite, "is_active" | "maintenance_mode" | "subdomain" | "custom_domain" | "domain_verified">;

export type SiteAddressError = Readonly<{
  field: "subdomain" | "custom_domain";
  message: string;
}>;

const REQUIRED_ADDRESS: SiteAddressError = {
  field: "subdomain",
  message: "Informe um endereço Vimob válido ou verifique o domínio próprio para publicar.",
};

export function getSiteAddressSaveError(code: string): SiteAddressError | null {
  switch (code) {
    case "site_publication_address_required": return REQUIRED_ADDRESS;
    case "site_slug_in_use": return { field: "subdomain", message: "Esse endereço Vimob já está em uso. Escolha outro." };
    case "site_domain_in_use": return { field: "custom_domain", message: "Esse domínio já está em uso. Confira o endereço informado." };
    default: return null;
  }
}

export function getSavedSitePublication(site: Publication) {
  const slug = siteSlugSchema.safeParse(site.subdomain);
  const domain = siteCustomDomainSchema.safeParse(site.custom_domain);
  const url = getSitePublicUrl({
    subdomain: slug.success ? slug.data : null,
    customDomain: domain.success ? domain.data : null,
    domainVerified: site.domain_verified,
  });

  if (!site.is_active) return { url: null, label: "Fora do ar", tone: "g" } as const;
  if (!url) return { url: null, label: "Sem endereço publicado", tone: "o" } as const;
  return site.maintenance_mode
    ? { url, label: "Em manutenção", tone: "o" } as const
    : { url, label: "No ar", tone: "ok" } as const;
}

export function findSiteAddressError(site: Publication, patch: Partial<Publication>): SiteAddressError | null {
  const slug = patch.subdomain === undefined ? site.subdomain : patch.subdomain;
  const domain = patch.custom_domain === undefined ? site.custom_domain : patch.custom_domain;
  const parsedSlug = siteSlugSchema.safeParse(slug);
  const parsedDomain = siteCustomDomainSchema.safeParse(domain);
  if (patch.subdomain && !parsedSlug.success) {
    return { field: "subdomain", message: "Use de 3 a 63 caracteres, com letras minúsculas, números e hífens no meio." };
  }
  if (patch.custom_domain && !parsedDomain.success) {
    return { field: "custom_domain", message: "Informe só o domínio, sem https://, caminho ou porta." };
  }
  const domainVerified = site.domain_verified && parsedDomain.success && parsedDomain.data === site.custom_domain?.trim().toLowerCase();
  const addressChanged = patch.subdomain !== undefined || patch.custom_domain !== undefined;
  if ((patch.is_active === true || addressChanged && (patch.is_active ?? site.is_active)) && !parsedSlug.success && !domainVerified) {
    return REQUIRED_ADDRESS;
  }
  return null;
}
