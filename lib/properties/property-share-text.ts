import {
  formatShortMoney,
  propertyArea,
  propertyDeal,
  propertyDealPrice,
  propertyTypeName,
  type MatchableProperty,
} from "@/lib/properties/property-match";

export type ShareableProperty = MatchableProperty & { title?: string | null; code?: string | null };

function firstName(name?: string | null) {
  return name?.trim().split(/\s+/)[0] || "";
}

/** Mensagem pronta para colar na conversa do lead, com o link do site quando o imóvel está publicado. */
export function buildPropertyShareText<T extends ShareableProperty>(
  properties: T[],
  options: { leadName?: string | null; linkFor?: (property: T) => string | null } = {},
) {
  const name = firstName(options.leadName);
  const greeting = name ? `Oi, ${name}!` : "Oi!";
  const intro = properties.length === 1
    ? `${greeting} Separei um imóvel que combina com o que você procura:`
    : `${greeting} Separei ${properties.length} imóveis que combinam com o que você procura:`;
  const blocks = properties.map((property) => {
    const deal = propertyDeal(property);
    const price = propertyDealPrice(property, deal);
    const area = propertyArea(property);
    const title = property.title?.trim() || [propertyTypeName(property), property.bairro?.trim()].filter(Boolean).join(" na ") || "Imóvel";
    const facts = [
      price ? `${formatShortMoney(price)}${deal === "locacao" ? "/mês" : ""}` : null,
      property.quartos ? `${property.quartos} ${property.quartos === 1 ? "quarto" : "quartos"}` : null,
      property.vagas ? `${property.vagas} ${property.vagas === 1 ? "vaga" : "vagas"}` : null,
      area ? `${Math.round(area)} m²` : null,
    ].filter(Boolean).join(" · ");
    const place = [property.bairro?.trim(), property.cidade?.trim()].filter(Boolean).join(", ");
    const link = options.linkFor?.(property) ?? null;
    return [`• ${title}`, place ? `  ${place}` : null, facts ? `  ${facts}` : null, link ? `  ${link}` : null].filter(Boolean).join("\n");
  });
  return [intro, "", blocks.join("\n\n"), "", "Quer que eu marque uma visita?"].join("\n");
}
