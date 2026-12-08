import type { PublicSiteConfig } from "@/lib/api/public-site-server";
import { getPublicTrackingPolicy } from "@/lib/site/public-tracking-origin";

import { PublicTrackingScripts } from "./PublicTrackingScripts";

export function PublicSiteScripts({ site }: Readonly<{ site: PublicSiteConfig }>) {
  const policy = getPublicTrackingPolicy({
    domain: site.custom_domain,
    verified: site.domain_verified,
    appUrl: process.env.NEXT_PUBLIC_SITE_URL,
    approvedHosts: process.env.VIMOB_PUBLIC_SITE_SCRIPT_HOSTS,
  });
  if (!policy) return null;

  return (
    <PublicTrackingScripts
      bodyScripts={policy.allowManagedScripts ? site.body_scripts : null}
      googleAdsId={site.google_ads_id}
      googleAnalyticsId={site.google_analytics_id}
      gtmId={policy.allowManagedScripts ? site.gtm_id : null}
      headScripts={policy.allowManagedScripts ? site.head_scripts : null}
      metaPixelId={site.meta_pixel_id}
      organizationId={site.organization_id}
      trackingOrigin={policy.origin}
    />
  );
}
