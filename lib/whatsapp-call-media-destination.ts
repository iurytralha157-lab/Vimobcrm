function configuredHosts(primary?: string, additional?: string): Set<string> {
  return new Set([primary ?? "", ...(additional ?? "").split(",")]
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean));
}

export function isWhatsAppCallMediaConfigured() {
  return configuredHosts(
    process.env.NEXT_PUBLIC_EVOLUTION_GO_CALL_MEDIA_HOST,
    process.env.NEXT_PUBLIC_EVOLUTION_GO_CALL_MEDIA_HOSTS,
  ).size > 0;
}

export function assertWhatsAppCallMediaDestination(
  url: string,
  configuredHost?: string,
  additionalHosts?: string,
  allowLoopback = false,
): void {
  const destination = new URL(url);
  const allowedHosts = configuredHosts(configuredHost, additionalHosts);
  const remote = destination.protocol === "wss:" && allowedHosts.has(destination.hostname.toLowerCase())
    && (!destination.port || destination.port === "443");
  const loopback = allowLoopback && destination.protocol === "ws:" && destination.hostname === "127.0.0.1"
    && Boolean(destination.port) && allowedHosts.has(destination.host);
  if ((!remote && !loopback) || destination.username || destination.password
    || destination.pathname !== "/call/media" || destination.hash
    || [...destination.searchParams.keys()].join(",") !== "token"
    || !destination.searchParams.get("token")) {
    throw new Error("Destino de áudio não autorizado");
  }
}
