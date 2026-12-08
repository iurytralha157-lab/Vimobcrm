/**
 * Busca de imóvel para um lead: critérios, filtros enviados à API e a nota de "quanto combina".
 * Funções puras, sem React, para a tela de busca e o mapa usarem a mesma regra.
 */

export type PropertyDeal = "venda" | "locacao";
export type PropertyNeed = "financiamento" | "permuta" | "mobiliado";
export type PropertySearchCatalog = "ready" | "launches" | "rentals" | "third_party";

export type PropertySearchCriteria = {
  deal: PropertyDeal | null;
  catalog?: PropertySearchCatalog;
  types: string[];
  neighborhoods: string[];
  city: string | null;
  bedroomsMin: number | null;
  parkingMin: number | null;
  priceMin: number | null;
  priceMax: number | null;
  areaMin: number | null;
  needs: PropertyNeed[];
};

export const MAX_SEARCH_NEIGHBORHOODS = 4;

export const EMPTY_PROPERTY_CRITERIA: PropertySearchCriteria = {
  deal: null,
  types: [],
  neighborhoods: [],
  city: null,
  bedroomsMin: null,
  parkingMin: null,
  priceMin: null,
  priceMax: null,
  areaMin: null,
  needs: [],
};

/** Só os campos que a regra lê; a lista e a ficha da API trazem todos eles. */
export type MatchableProperty = {
  id: string;
  tipo_de_imovel?: string | null;
  tipo?: string | null;
  tipo_de_negocio?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  quartos?: number | null;
  vagas?: number | null;
  area_util?: number | null;
  area_total?: number | null;
  preco?: number | null;
  valor_locacao?: number | null;
  aceita_financiamento?: boolean | null;
  aceita_permuta?: boolean | null;
  mobilia?: string | null;
};

export type LeadSearchSource = {
  faixa_valor_imovel?: string | null;
  valor_interesse?: number | null;
};

export type MatchCheckState = "ok" | "near" | "miss";
export type MatchCheck = { key: string; label: string; state: MatchCheckState };
export type PropertyMatch = { score: number | null; checks: MatchCheck[] };

export function normalizeSearchText(value?: string | null) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function positive(value?: number | null) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export function propertyDeal(property: Pick<MatchableProperty, "tipo_de_negocio" | "preco" | "valor_locacao">): PropertyDeal {
  const deal = normalizeSearchText(property.tipo_de_negocio);
  if (deal.includes("venda") || deal.includes("lancamento")) return "venda";
  if (deal.includes("aluguel") || deal.includes("locacao") || deal.includes("temporada")) return "locacao";
  return positive(property.valor_locacao) && !positive(property.preco) ? "locacao" : "venda";
}

export function propertyDealPrice(property: Pick<MatchableProperty, "preco" | "valor_locacao">, deal: PropertyDeal) {
  return deal === "locacao" ? positive(property.valor_locacao) ?? null : positive(property.preco) ?? null;
}

export function propertyTypeName(property: Pick<MatchableProperty, "tipo_de_imovel" | "tipo">) {
  return (property.tipo_de_imovel || property.tipo || "").trim();
}

export function propertyArea(property: Pick<MatchableProperty, "area_util" | "area_total" | "tipo_de_imovel" | "tipo">) {
  const type = normalizeSearchText(propertyTypeName(property));
  const isLand = type === "terreno" || type === "lote";
  return isLand ? positive(property.area_total) : positive(property.area_util) ?? positive(property.area_total);
}

/** "R$ 890 mil", "R$ 1,08 mi". */
export function formatShortMoney(value: number) {
  if (value >= 1_000_000) {
    const millions = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value / 1_000_000);
    return `R$ ${millions} mi`;
  }
  if (value >= 10_000) return `R$ ${Math.round(value / 1_000)} mil`;
  if (value >= 1_000) return `R$ ${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(value / 1_000)} mil`;
  return `R$ ${Math.round(value)}`;
}

const UNIT: Record<string, number> = { mil: 1_000, mi: 1_000_000, milhao: 1_000_000, milhoes: 1_000_000 };

/**
 * Lê as faixas do formulário do lead ("Até R$ 300 mil", "R$ 300 a 600 mil", "R$ 1 a 2 mi",
 * "Acima de R$ 2 mi"). Um número sem unidade herda a unidade do número seguinte.
 */
export function parsePriceRange(label?: string | null): { min: number | null; max: number | null } | null {
  const text = normalizeSearchText(label);
  if (!text) return null;
  const tokens = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s*(milhoes|milhao|mil|mi)?\b/g)].map((match) => ({
    value: Number(match[1].replace(/\./g, "").replace(",", ".")),
    unit: match[2] ? UNIT[match[2]] : null,
  }));
  if (tokens.length === 0) return null;
  for (let index = tokens.length - 2; index >= 0; index -= 1) {
    if (tokens[index].unit === null) tokens[index].unit = tokens[index + 1].unit;
  }
  const values = tokens.map((token) => token.value * (token.unit ?? 1)).filter((value) => value > 0);
  if (values.length === 0) return null;
  if (text.startsWith("ate")) return { min: null, max: values[0] };
  if (text.startsWith("acima") || text.includes("a partir")) return { min: values[0], max: null };
  if (values.length >= 2) return { min: Math.min(values[0], values[1]), max: Math.max(values[0], values[1]) };
  return null;
}

function roundTo(value: number, step: number) {
  return Math.round(value / step) * step;
}

/** Monta a busca a partir do que o lead pediu no card e do imóvel vinculado a ele. */
export function criteriaFromLead(lead: LeadSearchSource | null, property: MatchableProperty | null): PropertySearchCriteria {
  const deal = property ? propertyDeal(property) : "venda";
  const criteria: PropertySearchCriteria = { ...EMPTY_PROPERTY_CRITERIA, deal, needs: [] };
  if (property) {
    const type = propertyTypeName(property);
    if (type) criteria.types = [type];
    if (property.bairro?.trim()) criteria.neighborhoods = [property.bairro.trim()];
    criteria.city = property.cidade?.trim() || null;
    criteria.bedroomsMin = positive(property.quartos);
    criteria.parkingMin = positive(property.vagas);
    const area = propertyArea(property);
    criteria.areaMin = area ? roundTo(area * 0.85, 5) : null;
  }
  const range = parsePriceRange(lead?.faixa_valor_imovel);
  if (range) {
    criteria.priceMin = range.min;
    criteria.priceMax = range.max;
    return criteria;
  }
  const reference = positive(lead?.valor_interesse) ?? (property ? propertyDealPrice(property, deal) : null);
  if (reference) {
    const step = deal === "locacao" ? 100 : 10_000;
    criteria.priceMin = roundTo(reference * 0.8, step);
    criteria.priceMax = roundTo(reference * 1.2, step);
  }
  return criteria;
}

export type PropertyListFilterInput = {
  status?: string;
  tipo_de_negocio?: string;
  portfolio_type?: "ready" | "third_party";
  tipo_de_imovel?: string;
  bairro?: string;
  cidade?: string;
  quartos_min?: string;
  valor_min?: string;
  valor_max?: string;
};

/**
 * Filtros enviados à API: mais largos que a busca, para trazer também os que quase combinam
 * (um quarto a menos, até 15% fora do valor). A nota separa depois quem combina de verdade.
 * A API aceita um bairro por vez; quem chama faz uma busca por bairro.
 */
export function relaxedListFilters(criteria: PropertySearchCriteria, neighborhood?: string, activeOnly = false): PropertyListFilterInput {
  const filters: PropertyListFilterInput = {};
  if (activeOnly) filters.status = "ativo";
  if (criteria.deal) filters.tipo_de_negocio = criteria.deal === "locacao" ? "Aluguel" : "Venda";
  if (criteria.catalog === "launches") filters.tipo_de_negocio = "Lançamento";
  if (criteria.catalog === "rentals") filters.tipo_de_negocio = "rental_catalog";
  if (criteria.catalog === "ready" || criteria.catalog === "third_party") filters.portfolio_type = criteria.catalog;
  if (criteria.types.length === 1) filters.tipo_de_imovel = criteria.types[0];
  if (neighborhood) filters.bairro = neighborhood;
  if (criteria.city) filters.cidade = criteria.city;
  if (criteria.bedroomsMin && criteria.bedroomsMin > 1) filters.quartos_min = String(criteria.bedroomsMin - 1);
  if (criteria.priceMin) filters.valor_min = String(Math.floor(criteria.priceMin * 0.85));
  if (criteria.priceMax) filters.valor_max = String(Math.ceil(criteria.priceMax * 1.15));
  return filters;
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

const NEED_LABEL: Record<PropertyNeed, string> = {
  financiamento: "aceita financiamento",
  permuta: "aceita permuta",
  mobiliado: "mobiliado",
};

function hasNeed(property: MatchableProperty, need: PropertyNeed) {
  if (need === "financiamento") return property.aceita_financiamento === true;
  if (need === "permuta") return property.aceita_permuta === true;
  const furniture = normalizeSearchText(property.mobilia);
  return furniture.includes("mobiliad") && !furniture.startsWith("nao") && !furniture.startsWith("sem");
}

/** Nota de 0 a 100 e os motivos, na ordem em que aparecem no card. */
export function scorePropertyMatch(property: MatchableProperty, criteria: PropertySearchCriteria): PropertyMatch {
  const checks: (MatchCheck & { weight: number })[] = [];
  const add = (key: string, weight: number, label: string, state: MatchCheckState) => checks.push({ key, weight, label, state });

  const bedrooms = positive(property.quartos) ?? 0;
  if (criteria.bedroomsMin) {
    const state = bedrooms >= criteria.bedroomsMin ? "ok" : bedrooms === criteria.bedroomsMin - 1 ? "near" : "miss";
    add("bedrooms", 15, state === "ok" ? plural(bedrooms, "quarto", "quartos") : `${plural(bedrooms, "quarto", "quartos")} (pediu ${criteria.bedroomsMin})`, state);
  }
  if (criteria.neighborhoods.length > 0) {
    const wanted = new Set(criteria.neighborhoods.map(normalizeSearchText));
    const ok = wanted.has(normalizeSearchText(property.bairro));
    add("neighborhood", 25, property.bairro?.trim() || "Bairro não informado", ok ? "ok" : "miss");
  }
  const price = propertyDealPrice(property, criteria.deal ?? propertyDeal(property));
  if (criteria.priceMin || criteria.priceMax) {
    if (!price) {
      add("price", 25, "Sem preço", "miss");
    } else {
      const below = criteria.priceMin ? price < criteria.priceMin : false;
      const above = criteria.priceMax ? price > criteria.priceMax : false;
      const near = (below && criteria.priceMin ? price >= criteria.priceMin * 0.85 : false)
        || (above && criteria.priceMax ? price <= criteria.priceMax * 1.15 : false);
      const label = formatShortMoney(price) + (above ? " (acima)" : below ? " (abaixo)" : "");
      add("price", 25, label, !below && !above ? "ok" : near ? "near" : "miss");
    }
  }
  if (criteria.types.length > 0) {
    const wanted = new Set(criteria.types.map(normalizeSearchText));
    const type = propertyTypeName(property);
    add("type", 20, type || "Tipo não informado", wanted.has(normalizeSearchText(type)) ? "ok" : "miss");
  }
  if (criteria.parkingMin) {
    const parking = positive(property.vagas) ?? 0;
    const state = parking >= criteria.parkingMin ? "ok" : parking === criteria.parkingMin - 1 ? "near" : "miss";
    add("parking", 8, state === "ok" ? plural(parking, "vaga", "vagas") : `${plural(parking, "vaga", "vagas")} (pediu ${criteria.parkingMin})`, state);
  }
  if (criteria.areaMin) {
    const area = propertyArea(property);
    const state = area && area >= criteria.areaMin ? "ok" : area && area >= criteria.areaMin * 0.9 ? "near" : "miss";
    add("area", 7, area ? `${Math.round(area)} m²` : "Sem área", state);
  }
  for (const need of criteria.needs) {
    add(`need:${need}`, 5, NEED_LABEL[need], hasNeed(property, need) ? "ok" : "miss");
  }

  const total = checks.reduce((sum, check) => sum + check.weight, 0);
  if (total === 0) return { score: null, checks: [] };
  const earned = checks.reduce((sum, check) => sum + check.weight * (check.state === "ok" ? 1 : check.state === "near" ? 0.5 : 0), 0);
  return {
    score: Math.round((earned / total) * 100),
    checks: checks.map(({ key, label, state }) => ({ key, label, state })),
  };
}

export type RankedProperty<T extends MatchableProperty> = { property: T; match: PropertyMatch };

/** Junta os resultados das buscas por bairro, sem repetir, e ordena do que mais combina. */
export function rankPropertyMatches<T extends MatchableProperty>(lists: T[][], criteria: PropertySearchCriteria, minimumScore = 50) {
  const seen = new Map<string, T>();
  for (const list of lists) for (const property of list) if (!seen.has(property.id)) seen.set(property.id, property);
  const priceOf = (property: T) => propertyDealPrice(property, criteria.deal ?? propertyDeal(property)) ?? Infinity;
  return [...seen.values()]
    .map((property) => ({ property, match: scorePropertyMatch(property, criteria) }))
    .filter(({ match }) => match.score === null || match.score >= minimumScore)
    .sort((left, right) => (right.match.score ?? 0) - (left.match.score ?? 0)
      || priceOf(left.property) - priceOf(right.property));
}

export type NeighborhoodPriceStat = {
  key: string;
  name: string;
  city: string | null;
  count: number;
  medianPerSquareMeter: number;
  averagePrice: number;
};

function median(values: number[]) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function neighborhoodKey(name?: string | null, city?: string | null) {
  return `${normalizeSearchText(name)}|${normalizeSearchText(city)}`;
}

/** Preço do m² por bairro: mediana do preço dividido pela área, só de imóveis com preço e área. */
export function neighborhoodPriceStats(properties: MatchableProperty[], deal: PropertyDeal): NeighborhoodPriceStat[] {
  const groups = new Map<string, { name: string; city: string | null; perSquareMeter: number[]; prices: number[] }>();
  for (const property of properties) {
    if (!property.bairro?.trim() || propertyDeal(property) !== deal) continue;
    const price = propertyDealPrice(property, deal);
    const area = propertyArea(property);
    if (!price || !area) continue;
    const key = neighborhoodKey(property.bairro, property.cidade);
    const group = groups.get(key) ?? { name: property.bairro.trim(), city: property.cidade?.trim() || null, perSquareMeter: [], prices: [] };
    group.perSquareMeter.push(price / area);
    group.prices.push(price);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .map(([key, group]) => ({
      key,
      name: group.name,
      city: group.city,
      count: group.prices.length,
      medianPerSquareMeter: Math.round(median(group.perSquareMeter)),
      averagePrice: Math.round(group.prices.reduce((sum, value) => sum + value, 0) / group.prices.length),
    }))
    .sort((left, right) => right.medianPerSquareMeter - left.medianPerSquareMeter);
}

/** Posição de um valor entre o menor e o maior, de 0 a 4, para a escala de cor do mapa. */
export function priceTone(value: number, min: number, max: number) {
  if (max <= min) return 2;
  return Math.max(0, Math.min(4, Math.floor(((value - min) / (max - min)) * 5)));
}
