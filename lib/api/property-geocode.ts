/**
 * Centro aproximado de um bairro ou cidade, para o mapa de imóveis mostrar quem ainda não tem
 * ponto próprio. Usa o OpenStreetMap (Nominatim): só o nome do bairro e da cidade sai daqui,
 * nunca endereço, nome de cliente ou dado do imóvel. Respeita o limite de 1 consulta por segundo
 * e guarda as respostas no navegador por 30 dias.
 */
import type { AreaLookup, LatLng } from "@/lib/properties/property-geo";

const ENDPOINT = "https://nominatim.openstreetmap.org/search";
const STORAGE_KEY = "vimob.area-centers.v1";
const TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_INTERVAL_MS = 1100;

type CacheEntry = { at: number; point: LatLng | null };
type Cache = Record<string, CacheEntry>;
type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readCache(storage: Storage | null): Cache {
  if (!storage) return {};
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Cache) : {};
  } catch {
    return {};
  }
}

function writeCache(storage: Storage | null, key: string, point: LatLng | null, now: number) {
  if (!storage) return;
  try {
    const cache = readCache(storage);
    cache[key] = { at: now, point };
    storage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Sem espaço ou bloqueado: o mapa só consulta de novo na próxima vez.
  }
}

export function cachedAreaCenter(key: string, storage: Storage | null = browserStorage(), now = Date.now()): CacheEntry | null {
  const entry = readCache(storage)[key];
  if (!entry || now - entry.at > TTL_MS) return null;
  return entry;
}

/** Dentro do Brasil, com folga. */
function insideBrazil(lat: number, lng: number) {
  return lat >= -34.5 && lat <= 6 && lng >= -74.5 && lng <= -28;
}

export function parseGeocodeResponse(body: unknown): LatLng | null {
  if (!Array.isArray(body) || body.length === 0) return null;
  const first = body[0] as { lat?: unknown; lon?: unknown };
  const lat = Number(first?.lat);
  const lng = Number(first?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !insideBrazil(lat, lng)) return null;
  return [lat, lng];
}

let queue: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function geocodeArea(
  lookup: AreaLookup,
  options: { fetcher?: Fetcher; storage?: Storage | null; signal?: AbortSignal } = {},
): Promise<LatLng | null> {
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const cached = cachedAreaCenter(lookup.key, storage);
  if (cached) return cached.point;

  const fetcher = options.fetcher ?? fetch;
  const run = async () => {
    if (options.signal?.aborted) return null;
    const gap = lastRequestAt + MIN_INTERVAL_MS - Date.now();
    if (gap > 0) await wait(gap);
    lastRequestAt = Date.now();
    const url = `${ENDPOINT}?format=jsonv2&limit=1&countrycodes=br&q=${encodeURIComponent(lookup.query)}`;
    const response = await fetcher(url, { headers: { Accept: "application/json", "Accept-Language": "pt-BR" }, signal: options.signal });
    if (!response.ok) throw new Error(`geocode ${response.status}`);
    const point = parseGeocodeResponse(await response.json());
    writeCache(storage, lookup.key, point, Date.now());
    return point;
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}
