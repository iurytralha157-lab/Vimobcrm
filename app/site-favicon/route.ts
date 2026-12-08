import { resolvePublicSiteFromRequest } from "@/lib/api/public-site-server";
import { getSiteFaviconStorageURL, readSiteFavicon } from "@/lib/site/public-favicon";

export const dynamic = "force-dynamic";

export async function GET() {
  const resolved = await resolvePublicSiteFromRequest();
  const site = resolved.status === "found" ? resolved.site : null;
  const url = site?.favicon_url
    ? getSiteFaviconStorageURL(site.favicon_url, site.organization_id, process.env.NEXT_PUBLIC_SUPABASE_URL)
    : null;
  return readSiteFavicon(url);
}
