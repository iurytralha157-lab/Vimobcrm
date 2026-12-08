const MAX_FAVICON_BYTES = 1024 * 1024;
const STORAGE_ASSET_PATH = "/storage/v1/object/public/";
const ORGANIZATION_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const FAVICON_EXTENSION = /\.(?:png|jpe?g|webp|gif|ico)$/i;

export function getSiteFaviconStorageURL(value: string, organizationId: string, supabaseURL?: string): URL | null {
  if (!supabaseURL || !ORGANIZATION_ID.test(organizationId)) return null;

  try {
    const project = new URL(supabaseURL);
    const asset = new URL(value);
    const storagePath = `${project.pathname.replace(/\/+$/, "")}${STORAGE_ASSET_PATH}`;
    if (
      project.protocol !== "https:" || project.username || project.password || project.search || project.hash ||
      asset.origin !== project.origin || asset.username || asset.password || asset.search || asset.hash ||
      !asset.pathname.startsWith(storagePath)
    ) return null;

    const segments = asset.pathname.slice(storagePath.length).split("/").map(decodeURIComponent);
    const [bucket, directory, owner, ...object] = segments;
    if (
      segments.some((part) => !part || part === "." || part === ".." || /[/\\%]/.test(part) || [...part].some((char) => char.charCodeAt(0) < 32 || char === "\x7f")) ||
      directory !== "organizations" || owner?.toLowerCase() !== organizationId.toLowerCase() ||
      !FAVICON_EXTENSION.test(object.at(-1) ?? "")
    ) return null;

    return bucket === "site-images" || (bucket === "logos" && object.length >= 2 && object[0] === "sites")
      ? asset
      : null;
  } catch {
    return null;
  }
}

export async function readSiteFavicon(url: URL | null, fetchAsset: typeof fetch = fetch): Promise<Response> {
  if (!url) return faviconResponse(404);
  try {
    const response = await fetchAsset(url, {
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    const contentType = (response.headers.get("content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      return faviconResponse(response.status === 404 ? 404 : 502);
    }
    if (declaredLength > MAX_FAVICON_BYTES) {
      await response.body.cancel();
      return faviconResponse(413);
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_FAVICON_BYTES) {
          await reader.cancel();
          return faviconResponse(413);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const body = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const detected = faviconContentType(body);
    const declared = contentType === "image/vnd.microsoft.icon" ? "image/x-icon" : contentType;
    if (!detected || (declared !== detected && declared !== "application/octet-stream")) {
      return faviconResponse(415);
    }
    return faviconResponse(200, body.buffer, detected);
  } catch {
    return faviconResponse(502);
  }
}

function faviconContentType(bytes: Uint8Array): string | null {
  const header = String.fromCharCode(...bytes.subarray(0, 16));
  if (header.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (header.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (header.startsWith("GIF87a") || header.startsWith("GIF89a")) return "image/gif";
  if (header.startsWith("RIFF") && /^WEBPVP8[ LX]/.test(header.slice(8))) return "image/webp";
  if (header.startsWith("\0\0\x01\0") && bytes.length >= 6 && (bytes[4] || bytes[5])) return "image/x-icon";
  return null;
}

function faviconResponse(status: number, body: ArrayBuffer | null = null, contentType?: string): Response {
  const headers = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  if (body && contentType) {
    headers.set("Content-Type", contentType);
    headers.set("Content-Length", String(body.byteLength));
  }
  return new Response(body, { status, headers });
}
