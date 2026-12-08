import type { ZodIssue } from "zod";
import type { ValidationIssue } from "@/components/features/properties/property-form/property-form-model";

const fields: Record<string, ValidationIssue> = {
  title: { label: "Título do imóvel", tab: "structure", fieldId: "property-title" },
  status: { label: "Status do imóvel", tab: "structure", fieldId: "property-status" },
  tipo_de_imovel: { label: "Tipo do imóvel", tab: "structure", fieldId: "property-type" },
  tipo_de_negocio: { label: "Modalidade", tab: "structure", fieldId: "property-deal-type" },
  quartos: { label: "Quartos", tab: "characteristics", fieldId: "property-bedrooms" },
  suites: { label: "Suítes", tab: "characteristics", fieldId: "property-suites" },
  banheiros: { label: "Banheiros", tab: "characteristics", fieldId: "property-bathrooms" },
  vagas: { label: "Vagas", tab: "characteristics", fieldId: "property-parking-spaces" },
  area_util: { label: "Área útil", tab: "characteristics", fieldId: "property-usable-area" },
  area_total: { label: "Área total", tab: "characteristics", fieldId: "property-total-area" },
  andar: { label: "Andar", tab: "characteristics", fieldId: "property-floor" },
  ano_construcao: { label: "Ano de construção", tab: "characteristics", fieldId: "property-construction-year" },
  ano_reforma: { label: "Ano da reforma", tab: "characteristics", fieldId: "property-renovation-year" },
  preco: { label: "Preço de venda", tab: "values", fieldId: "property-sale-price" },
  valor_locacao: { label: "Valor de locação", tab: "values", fieldId: "property-rental-price" },
  condominio: { label: "Taxa de condomínio", tab: "values", fieldId: "property-condominium-fee" },
  iptu: { label: "IPTU", tab: "values", fieldId: "property-property-tax" },
  cep: { label: "CEP", tab: "location", fieldId: "property-cep" },
  cidade: { label: "Cidade", tab: "location", fieldId: "property-city-manual" },
  bairro: { label: "Bairro", tab: "location", fieldId: "property-neighborhood-manual" },
  uf: { label: "UF", tab: "location", fieldId: "property-state" },
  owner_email: { label: "E-mail do proprietário", tab: "owner", fieldId: "property-owner-email" },
  owner_name: { label: "Nome do proprietário", tab: "owner", fieldId: "property-owner-name" },
  owner_phone_residential: { label: "Telefone residencial do proprietário", tab: "owner", fieldId: "property-owner-phone-residential" },
  owner_phone_commercial: { label: "Telefone comercial do proprietário", tab: "owner", fieldId: "property-owner-phone-commercial" },
  owner_cellphone: { label: "Celular do proprietário", tab: "owner", fieldId: "property-owner-cellphone" },
  referencia_alternativa: { label: "Referência alternativa", tab: "structure", fieldId: "property-alternative-reference" },
  descricao: { label: "Descrição interna", tab: "media", fieldId: "property-internal-description" },
  seguro_incendio: { label: "Seguro incêndio", tab: "values", fieldId: "property-fire-insurance" },
  taxa_de_servico: { label: "Taxa de limpeza/serviço", tab: "values", fieldId: "property-service-fee" },
  valor_itr: { label: "ITR rural", tab: "values", fieldId: "property-rural-tax" },
  valor_venda_avaliado: { label: "Valor de venda avaliado", tab: "values", fieldId: "property-appraised-sale-price" },
  valor_locacao_avaliado: { label: "Valor de locação avaliado", tab: "values", fieldId: "property-appraised-rental-price" },
  cadastrado_por: { label: "Responsável pela captação", tab: "owner", fieldId: "property-captor" },
  descricao_site: { label: "Descrição pública", tab: "media", fieldId: "property-public-description" },
  third_party_kind: { label: "Parceiro ou proprietário particular", tab: "structure", fieldId: "property-third-party-kind" },
  partner_name: { label: "Nome do parceiro", tab: "structure", fieldId: "property-partner-name" },
  partner_contact: { label: "Contato do parceiro", tab: "structure", fieldId: "property-partner-contact" },
  commission_split_percent: { label: "Divisão de comissão", tab: "structure", fieldId: "property-commission-split" },
  third_party_authorized_until: { label: "Autorização válida até", tab: "structure", fieldId: "property-third-party-authorized-until" },
  comissao_venda: { label: "Comissão de venda", tab: "commissions", fieldId: "property-sale-commission" },
  comissao_locacao: { label: "Comissão de locação", tab: "commissions", fieldId: "property-rental-commission" },
};

export function propertySchemaIssuesToForm(issues: readonly ZodIssue[]): ValidationIssue[] {
  const seen = new Set<string>();
  return issues.flatMap((issue) => {
    const field = String(issue.path[0] ?? "");
    const mapped = fields[field] ?? { label: "Dados do imóvel", tab: "structure" };
    if (seen.has(mapped.fieldId ?? mapped.label)) return [];
    seen.add(mapped.fieldId ?? mapped.label);
    return [{ ...mapped, message: issue.message }];
  });
}
