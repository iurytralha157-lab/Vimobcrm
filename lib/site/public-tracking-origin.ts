const PLATFORM_DOMAIN = "vimobcrm.com.br";
const DOMAIN_NAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/;

type PublicTrackingPolicy = Readonly<{
  origin: string;
  allowManagedScripts: boolean;
}>;

export function getPublicTrackingPolicy({
  domain,
  verified,
  appUrl,
  approvedHosts,
}: Readonly<{
  domain?: string | null;
  verified?: boolean | null;
  appUrl?: string;
  approvedHosts?: string;
}>): PublicTrackingPolicy | null {
  const host = domain?.trim().toLowerCase();
  if (verified !== true || !host || !DOMAIN_NAME.test(host)) return null;
  if (host === PLATFORM_DOMAIN || host.endsWith(`.${PLATFORM_DOMAIN}`)) return null;
  if (host.endsWith(".localhost")) return null;

  if (appUrl?.trim()) {
    try {
      if (new URL(appUrl).hostname.toLowerCase().replace(/\.$/, "") === host) return null;
    } catch {
      return null;
    }
  }

  return {
    origin: `https://${host}`,
    allowManagedScripts: (approvedHosts ?? "").split(",").some((value) => value.trim().toLowerCase() === host),
  };
}
