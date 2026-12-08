/**
 * Onde cada imóvel aparece no mapa.
 * Ordem: ponto do próprio imóvel > ponto do condomínio > centro do bairro (com um pequeno
 * espalhamento fixo, para os imóveis do mesmo bairro não ficarem um em cima do outro) > centro da cidade.
 */
import { normalizeSearchText } from "@/lib/properties/property-match";

export type LatLng = [number, number];
export type PointPrecision = "exact" | "condominium" | "neighborhood" | "city";
export type PropertyPoint = { point: LatLng; precision: PointPrecision };

export type GeoProperty = {
  id: string;
  latitude?: number | null;
  longitude?: number | null;
  condominium_id?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  uf?: string | null;
};

export function isValidLatLng(lat: unknown, lng: unknown): lat is number {
  return typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
}

export function areaKey(neighborhood?: string | null, city?: string | null, uf?: string | null) {
  return [neighborhood, city, uf].map(normalizeSearchText).join("|");
}

export function cityKey(city?: string | null, uf?: string | null) {
  return areaKey(null, city, uf);
}

/** Texto enviado ao serviço de endereços. */
export function areaQuery(neighborhood?: string | null, city?: string | null, uf?: string | null) {
  return [neighborhood, city, uf, "Brasil"].map((part) => part?.trim()).filter(Boolean).join(", ");
}

function hash(value: string) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

/** Espalha até ~350 m em volta do centro, sempre no mesmo lugar para o mesmo imóvel. */
export function spreadAround(center: LatLng, id: string, radius = 0.0032): LatLng {
  const value = hash(id);
  const angle = ((value % 3600) / 3600) * Math.PI * 2;
  const distance = Math.sqrt(((value >>> 12) % 1000) / 1000) * radius;
  return [center[0] + Math.sin(angle) * distance, center[1] + Math.cos(angle) * distance];
}

export function resolvePropertyPoint(
  property: GeoProperty,
  condominiums: ReadonlyMap<string, LatLng>,
  areas: ReadonlyMap<string, LatLng>,
): PropertyPoint | null {
  if (isValidLatLng(property.latitude, property.longitude)) {
    return { point: [property.latitude, property.longitude as number], precision: "exact" };
  }
  const condominium = property.condominium_id ? condominiums.get(property.condominium_id) : undefined;
  if (condominium) return { point: spreadAround(condominium, property.id, 0.0004), precision: "condominium" };
  const neighborhood = property.bairro?.trim() ? areas.get(areaKey(property.bairro, property.cidade, property.uf)) : undefined;
  if (neighborhood) return { point: spreadAround(neighborhood, property.id), precision: "neighborhood" };
  const city = property.cidade?.trim() ? areas.get(cityKey(property.cidade, property.uf)) : undefined;
  if (city) return { point: spreadAround(city, property.id, 0.02), precision: "city" };
  return null;
}

export type AreaLookup = { key: string; query: string };

/** Bairros e cidades que ainda precisam de um centro, sem repetir. */
export function missingAreaLookups(properties: GeoProperty[], condominiums: ReadonlyMap<string, unknown>) {
  const lookups = new Map<string, AreaLookup>();
  for (const property of properties) {
    if (isValidLatLng(property.latitude, property.longitude)) continue;
    if (property.condominium_id && condominiums.has(property.condominium_id)) continue;
    if (!property.cidade?.trim()) continue;
    if (property.bairro?.trim()) {
      const key = areaKey(property.bairro, property.cidade, property.uf);
      lookups.set(key, { key, query: areaQuery(property.bairro, property.cidade, property.uf) });
    }
    const key = cityKey(property.cidade, property.uf);
    lookups.set(key, { key, query: areaQuery(null, property.cidade, property.uf) });
  }
  return [...lookups.values()];
}
