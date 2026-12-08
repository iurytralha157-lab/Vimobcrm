import type { Property } from "@/hooks/use-properties";
import { sitePublicationFormReadinessSchema } from "@/lib/validation/property-publications";
import {
  getPropertyPhotoCount,
  PROPERTY_MEDIA_MAX_PHOTOS,
} from "@/lib/property-media-draft";
import {
  removePropertyOwnerMutationFields,
  shouldRequirePropertyOwnerDetails,
} from "./property-owner-privacy";
import { formatFixedBRLCurrency } from "@/lib/utils/formatting";
import { parseLocaleNumber } from "@/components/features/properties/property-form/property-form-numbers";
import { createPropertyCreationDraftStore } from "@/components/features/properties/property-form/property-creation-draft";
import {
  buildPropertyPortfolioInput,
  getPortfolioValidationIssues,
  type PropertyFormPortfolioType,
  type PropertyFormThirdPartyKind,
} from "@/components/features/properties/property-form/property-form-portfolio";
export { normalizeLocaleNumberString, parseLocaleNumber, parseCurrencyInput, parseDecimalInput, formatCurrencyEditable } from "@/components/features/properties/property-form/property-form-numbers";
export interface PropertyFormData {
  // Existing fields
  title: string;
  tipo_de_imovel: string;
  tipo_de_negocio: string;
  portfolio_type: PropertyFormPortfolioType;
  third_party_kind: PropertyFormThirdPartyKind;
  partner_name: string;
  partner_contact: string;
  commission_split_percent: string;
  third_party_authorized_until: string;
  status: string;
  destaque: boolean;
  endereco: string;
  numero: string;
  complemento: string;
  quadra: string;
  lote: string;
  bairro: string;
  cidade: string;
  city_id: string;
  uf: string;
  cep: string;
  neighborhood_id: string;
  condominium_id: string;
  public_address_visibility: string;
  quartos: string;
  suites: string;
  banheiros: string;
  vagas: string;
  area_util: string;
  area_total: string;
  mobilia: string;
  regra_pet: boolean;
  andar: string;
  ano_construcao: string;
  preco: string;
  valor_locacao: string;
  condominio: string;
  iptu: string;
  seguro_incendio: string;
  taxa_de_servico: string;
  condominio_isento: boolean;
  iptu_isento: boolean;
  iptu_period: string;
  rent_adjustment_index: string;
  financing_mode: string;
  commission_percentage: string;
  descricao: string;
  imagem_principal: string;
  fotos: string[];
  video_imovel: string;
  detalhes_extras: string[];
  proximidades: string[];
  // New fields - Owner
  owner_name: string;
  owner_id: string;
  owner_phone_residential: string;
  owner_phone_commercial: string;
  owner_cellphone: string;
  owner_email: string;
  owner_media_source: string;
  owner_notify_email: boolean;
  // Structure
  finalidade: string;
  // Location
  pais: string;
  // General data
  cadastrado_por: string;
  referencia_alternativa: string;
  condicao_pagamento: string;
  valor_itr: string;
  valor_seguro_fianca: string;
  // Property details
  padrao: string;
  posicao_localizacao: string;
  situacao_imovel: string;
  ocupacao: string;
  autorizado_comercializacao: boolean;
  exclusividade: boolean;
  ano_reforma: string;
  // Extras
  usou_fgts: boolean;
  aceita_financiamento: boolean;
  aceita_permuta: boolean;
  financing_details: string;
  exchange_details: string;
  hidden_site_image_urls: string[];
  zoneamento: string;
  valor_venda_avaliado: string;
  valor_locacao_avaliado: string;
  comentarios_internos: string;
  marcadores: string[];
  // Key control
  local_chaves: string;
  // Publication
  anunciar: boolean;
  super_destaque: boolean;
  tour_virtual: string;
  descricao_site: string;
  // Signs
  placa_no_local: boolean;
  // Commissions
  tipo_comissao: string;
  corretor_id: string;
  comissao_venda: string;
  comissao_locacao: string;
  data_inicio_comissao: string;
  condicao_comercial: string;
  // Confidential
  codigo_iptu: string;
  numero_matricula: string;
  codigo_eletricidade: string;
  codigo_agua: string;
  status_descritivo: string;
  aprovacao_ambiental: string;
  projeto_aprovado: boolean;
  observacoes_documentacao: string;
}

export const initialFormData: PropertyFormData = {
  title: "",
  tipo_de_imovel: "",
  tipo_de_negocio: "Venda",
  portfolio_type: "ready",
  third_party_kind: "",
  partner_name: "",
  partner_contact: "",
  commission_split_percent: "",
  third_party_authorized_until: "",
  status: "ativo",
  destaque: false,
  endereco: "",
  numero: "",
  complemento: "",
  quadra: "",
  lote: "",
  bairro: "",
  cidade: "",
  city_id: "",
  neighborhood_id: "",
  condominium_id: "",
  uf: "",
  cep: "",
  public_address_visibility: "parcial",
  quartos: "",
  suites: "",
  banheiros: "",
  vagas: "",
  area_util: "",
  area_total: "",
  mobilia: "",
  regra_pet: false,
  andar: "",
  ano_construcao: "",
  preco: "",
  valor_locacao: "",
  condominio: "",
  iptu: "",
  seguro_incendio: "",
  taxa_de_servico: "",
  condominio_isento: false,
  iptu_isento: false,
  iptu_period: "mensal",
  rent_adjustment_index: "",
  financing_mode: "sim",
  commission_percentage: "",
  descricao: "",
  imagem_principal: "",
  fotos: [],
  video_imovel: "",
  detalhes_extras: [],
  proximidades: [],
  owner_id: "",
  owner_name: "",
  owner_phone_residential: "",
  owner_phone_commercial: "",
  owner_cellphone: "",
  owner_email: "",
  owner_media_source: "",
  owner_notify_email: false,
  finalidade: "Residencial",
  pais: "Brasil",
  cadastrado_por: "",
  referencia_alternativa: "",
  condicao_pagamento: "",
  valor_itr: "",
  valor_seguro_fianca: "",
  padrao: "",
  posicao_localizacao: "",
  situacao_imovel: "",
  ocupacao: "",
  autorizado_comercializacao: true,
  exclusividade: false,
  ano_reforma: "",
  usou_fgts: false,
  aceita_financiamento: true,
  aceita_permuta: false,
  financing_details: "",
  exchange_details: "",
  hidden_site_image_urls: [],
  zoneamento: "",
  valor_venda_avaliado: "",
  valor_locacao_avaliado: "",
  comentarios_internos: "",
  marcadores: [],
  local_chaves: "",
  anunciar: false,
  super_destaque: false,
  tour_virtual: "",
  descricao_site: "",
  placa_no_local: false,
  tipo_comissao: "",
  corretor_id: "",
  comissao_venda: "",
  comissao_locacao: "",
  data_inicio_comissao: "",
  condicao_comercial: "",
  codigo_iptu: "",
  numero_matricula: "",
  codigo_eletricidade: "",
  codigo_agua: "",
  status_descritivo: "",
  aprovacao_ambiental: "",
  projeto_aprovado: false,
  observacoes_documentacao: "",
};

export const DEFAULT_PURPOSE_OPTIONS = [
  "Residencial",
  "Comercial",
  "Industrial",
  "Rural",
];
export const DEFAULT_DEAL_OPTIONS = [
  "Venda",
  "Aluguel",
  "Venda e Aluguel",
  "Temporada",
  "Lançamento",
];
export const RENT_ADJUSTMENT_INDEXES = [
  "IGP-M",
  "IPCA",
  "INPC",
  "IVAR",
  "INCC",
  "IPC-FIPE",
  "IGP-DI",
  "Sem reajuste definido",
];

export function appendUniqueOption(options: string[], value: string) {
  const trimmed = value.trim();
  if (!trimmed) return options;
  if (options.some((option) => normalize(option) === normalize(trimmed)))
    return options;
  return [...options, trimmed];
}

export function optionsWithCurrent(options: string[], current: string) {
  return appendUniqueOption(options, current);
}

export const formatCurrencyDisplay = (value: string): string => {
  if (!value) return "";
  const parsed = parseLocaleNumber(value);
  if (parsed === null || !Number.isFinite(parsed)) return "";
  return formatFixedBRLCurrency(parsed);
};

export const onlyCepDigits = (value: string) => value.replace(/\D/g, "").slice(0, 8);
export const formatCep = (value: string) => {
  const digits = onlyCepDigits(value);
  return digits.length > 5
    ? `${digits.slice(0, 5)}-${digits.slice(5)}`
    : digits;
};

const DRAFT_KEY_PREFIX = "property-form-draft";

export type ValidationIssue = {
  label: string;
  tab: string;
  fieldId?: string;
  message?: string;
};

export const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

const RENTAL_DEAL_TYPES = new Set([
  "aluguel",
  "locacao",
  "locacao anual",
  "rent",
  "temporada",
  "season",
  "venda e aluguel",
  "venda e locacao",
  "venda locacao",
  "venda/locacao",
  "venda/aluguel",
  "venda_locacao",
]);

const SALE_DEAL_TYPES = new Set([
  "venda",
  "sale",
  "lancamento",
  "launch",
  "release",
  "venda e aluguel",
  "venda e locacao",
  "venda locacao",
  "venda/locacao",
  "venda/aluguel",
  "venda_locacao",
]);

const SEASONAL_DEAL_TYPES = new Set(["temporada", "season"]);

export function normalizePropertyStatus(value?: string | null) {
  switch (normalize(value || "")) {
    case "":
    case "active":
    case "ativo":
    case "available":
    case "disponivel":
      return "ativo";
    case "reserved":
    case "reservado":
      return "reservado";
    case "sold":
    case "vendido":
      return "vendido";
    case "rented":
    case "alugado":
    case "locado":
      return "alugado";
    case "inactive":
    case "inativo":
      return "inativo";
    case "draft":
    case "rascunho":
    case "private":
    case "privado":
      return "rascunho";
    case "archived":
    case "arquivado":
      return "arquivado";
    default:
      return value?.trim() || "ativo";
  }
}
export const isLandType = (value: string) =>
  ["terreno", "lote"].includes(normalize(value));
export const isRentalType = (value: string) =>
  RENTAL_DEAL_TYPES.has(normalize(value));
export const isSaleType = (value: string) =>
  SALE_DEAL_TYPES.has(normalize(value));
export const isSeasonalType = (value: string) =>
  SEASONAL_DEAL_TYPES.has(normalize(value));
export const isSupportedDealType = (value: string) =>
  SALE_DEAL_TYPES.has(normalize(value)) ||
  RENTAL_DEAL_TYPES.has(normalize(value));

export type PropertyMutationInput = Omit<
  Partial<Property>,
  "id" | "code" | "organization_id" | "created_at" | "updated_at" | "metadata"
> & {
  metadata?: Record<string, unknown>;
  property_type_id?: string | null;
};
export type PropertyOwnership = Property & {
  created_by?: string | null;
  responsible_user_id?: string | null;
};

const PROPERTY_MANAGER_ONLY_MUTATION_FIELDS = [
  "commission_percentage",
  "comissao_venda",
  "comissao_locacao",
  "tipo_comissao",
  "data_inicio_comissao",
  "condicao_comercial",
  "condicao_pagamento",
  "comentarios_internos",
  "local_chaves",
  "numero_matricula",
  "codigo_iptu",
  "codigo_eletricidade",
  "codigo_agua",
  "observacoes_documentacao",
  "documents",
  "arquivos",
  "metadata",
  "valor_venda_avaliado",
  "valor_locacao_avaliado",
  "ocupacao",
  "situacao_imovel",
  "autorizado_comercializacao",
  "referencia_alternativa",
  "external_id",
  "external_provider",
  "imoview_codigo",
  "vista_codigo",
  "created_by",
  "aprovacao_ambiental",
  "projeto_aprovado",
  "status_descritivo",
  "faixa_valor_imovel",
  "renda_familiar",
  "is_demo",
  "commission_split_percent",
  "third_party_authorized_until",
] as const;

const PROPERTY_MANAGER_ONLY_MEDIA_MUTATION_FIELDS = [
  "imagem_principal",
  "image_urls",
  "fotos",
  "documents",
  "arquivos",
  "tour_virtual",
  "video_imovel",
] as const;

function removePropertyManagerOnlyMutationFields(
  input: PropertyMutationInput,
) {
  const mutable = input as Record<string, unknown>;
  for (const field of [
    ...PROPERTY_MANAGER_ONLY_MUTATION_FIELDS,
    ...PROPERTY_MANAGER_ONLY_MEDIA_MUTATION_FIELDS,
  ]) {
    delete mutable[field];
  }
}

export function propertyDraftKey(
  organizationId?: string | null,
  userId?: string | null,
) {
  return `${DRAFT_KEY_PREFIX}:${organizationId || "no-organization"}:${userId || "anonymous"}`;
}

const creationDraftStore = createPropertyCreationDraftStore(initialFormData);
export const readDraftState = creationDraftStore.read;

export function readDraft(draftKey: string) {
  return readDraftState(draftKey).draft;
}

export function saveDraft(draftKey: string, data: PropertyFormData) {
  return creationDraftStore.save(draftKey, data);
}

export function clearDraft(draftKey: string, options: { isEditing?: boolean } = {}) {
  return options.isEditing || creationDraftStore.clear(draftKey);
}

export function getPropertyFormRules(formData: PropertyFormData) {
  const isLand = isLandType(formData.tipo_de_imovel);
  const isRental = isRentalType(formData.tipo_de_negocio);
  const isSale = isSaleType(formData.tipo_de_negocio);
  const isSeasonal = isSeasonalType(formData.tipo_de_negocio);

  return {
    isLand,
    isRental,
    isSale,
    isSeasonal,
    supportsRentalContractTerms: isRental && !isSeasonal,
    supportsSaleTerms: isSaleType(formData.tipo_de_negocio),
  };
}

export function getPropertyValidationIssues(
  formData: PropertyFormData,
  options: { isEditing?: boolean; canEditOwnerDetails?: boolean } = {},
): ValidationIssue[] {
  const { isLand, isRental, isSale } = getPropertyFormRules(formData);
  const requireOwnerDetails = shouldRequirePropertyOwnerDetails(
    options.isEditing,
    options.canEditOwnerDetails,
  ) && !formData.owner_id;
  const hasOwnerContact = [
    formData.owner_cellphone,
    formData.owner_phone_residential,
    formData.owner_phone_commercial,
    formData.owner_email,
  ].some((value) => value.trim() !== "");
  const selectedPhotoCount = getPropertyPhotoCount(
    formData.fotos,
    formData.imagem_principal,
  );

  return [
    !["ativo", "reservado", "vendido", "alugado", "inativo", "rascunho", "arquivado"].includes(normalizePropertyStatus(formData.status))
      ? { label: "Selecione um status reconhecido para o imóvel", tab: "structure", fieldId: "property-status" }
      : null,
    !formData.cadastrado_por.trim()
      ? {
          label: "Responsável pela captação",
          tab: "owner",
          fieldId: "property-captor",
        }
      : null,
    requireOwnerDetails && !formData.owner_name.trim()
      ? {
          label: "Nome do proprietário",
          tab: "owner",
          fieldId: "property-owner-name",
        }
      : null,
    requireOwnerDetails && !hasOwnerContact
      ? {
          label: "Ao menos um contato do proprietário",
          tab: "owner",
          fieldId: "property-owner-cellphone",
        }
      : null,
    !formData.title.trim()
      ? {
          label: "Título do imóvel",
          tab: "structure",
          fieldId: "property-title",
        }
      : null,
    !formData.tipo_de_imovel.trim()
      ? {
          label: "Tipo de imóvel",
          tab: "structure",
          fieldId: "property-type",
        }
      : null,
    !isSupportedDealType(formData.tipo_de_negocio)
      ? {
          label: "Modalidade válida",
          tab: "structure",
          fieldId: "property-deal-type",
        }
      : null,
    !formData.public_address_visibility.trim()
      ? {
          label: "Visibilidade do endereço no site",
          tab: "location",
          fieldId: "property-address-visibility",
        }
      : null,
    isSale && !formData.preco.trim()
      ? {
          label: "Preço de venda",
          tab: "values",
          fieldId: "property-sale-price",
        }
      : null,
    isRental && !formData.valor_locacao.trim()
      ? {
          label: "Valor de locação",
          tab: "values",
          fieldId: "property-rental-price",
        }
      : null,
    isLand && !formData.area_total.trim()
      ? {
          label: "Área total",
          tab: "characteristics",
          fieldId: "property-total-area",
        }
      : null,
    !isLand && !formData.quartos.trim()
      ? {
          label: "Quartos",
          tab: "characteristics",
          fieldId: "property-bedrooms",
        }
      : null,
    ...getPortfolioValidationIssues(formData),
    !options.isEditing && selectedPhotoCount === 0
      ? { label: "Ao menos uma foto do imóvel", tab: "media" }
      : null,
    !options.isEditing && selectedPhotoCount > PROPERTY_MEDIA_MAX_PHOTOS
      ? {
          label: `No máximo ${PROPERTY_MEDIA_MAX_PHOTOS} fotos do imóvel`,
          tab: "media",
        }
      : null,
  ].filter((issue): issue is ValidationIssue => Boolean(issue));
}

/** Checks the fields needed for a new Site publication, not for saving a draft. */
export function getPropertyPublicationValidationIssues(
  formData: PropertyFormData,
  options: { isEditing?: boolean } = {},
): ValidationIssue[] {
  const { isRental, isSale } = getPropertyFormRules(formData);
  const publicPhotos = getPropertyPhotoCount(
    formData.fotos.filter(
      (image) => !formData.hidden_site_image_urls.includes(image),
    ),
    formData.hidden_site_image_urls.includes(formData.imagem_principal)
      ? ""
      : formData.imagem_principal,
  );
  const result = sitePublicationFormReadinessSchema.safeParse({
    title: formData.title,
    propertyType: formData.tipo_de_imovel,
    dealTypeSupported: isSupportedDealType(formData.tipo_de_negocio),
    status: normalize(formData.status),
    commercializationAuthorized: formData.autorizado_comercializacao,
    cep: formData.cep,
    uf: formData.uf,
    cidade: formData.cidade,
    bairro: formData.bairro,
    publicAddressVisibility: formData.public_address_visibility,
    saleRequired: isSale,
    salePrice: parseLocaleNumber(formData.preco) ?? 0,
    rentalRequired: isRental,
    rentalPrice: parseLocaleNumber(formData.valor_locacao) ?? 0,
    area: Math.max(
      parseLocaleNumber(formData.area_util) ?? 0,
      parseLocaleNumber(formData.area_total) ?? 0,
    ),
    publicDescription: formData.descricao_site,
    publicPhotoRequired: !options.isEditing,
    publicPhotoCount: publicPhotos,
  });
  if (result.success) return [];

  const issueByField: Record<string, ValidationIssue> = {
    commercializationAuthorized: { label: "Autorização de comercialização", tab: "characteristics", fieldId: "property-commercialization-authorized" },
    title: { label: "Título comercial", tab: "structure", fieldId: "property-title" },
    propertyType: { label: "Tipo de imóvel", tab: "structure", fieldId: "property-type" },
    dealTypeSupported: { label: "Modalidade válida", tab: "structure", fieldId: "property-deal-type" },
    status: { label: "Status ativo", tab: "structure", fieldId: "property-status" },
    cep: { label: "CEP válido com 8 dígitos", tab: "location", fieldId: "property-cep" },
    uf: { label: "UF", tab: "location", fieldId: "property-state" },
    cidade: { label: "Cidade", tab: "location", fieldId: formData.city_id ? "property-city-selector" : "property-city-manual" },
    bairro: { label: "Bairro", tab: "location", fieldId: formData.neighborhood_id ? "property-neighborhood-selector" : "property-neighborhood-manual" },
    publicAddressVisibility: { label: "Endereço público", tab: "location", fieldId: "property-address-visibility" },
    salePrice: { label: "Preço de venda positivo", tab: "values", fieldId: "property-sale-price" },
    rentalPrice: { label: "Preço de locação positivo", tab: "values", fieldId: "property-rental-price" },
    area: { label: "Área útil ou total", tab: "characteristics", fieldId: "property-usable-area" },
    publicDescription: { label: "Descrição pública no site", tab: "media", fieldId: "property-public-description" },
    publicPhotoCount: { label: "Ao menos uma foto pública", tab: "media" },
  };
  return result.error.issues.flatMap((issue) => {
    const field = String(issue.path[0] ?? "");
    return issueByField[field] ? [issueByField[field]] : [];
  });
}

export function buildPropertyMutationInput(
  formData: PropertyFormData,
  options: {
    isEditing: boolean;
    canAssignProperty: boolean;
    canManagePropertyCatalogs: boolean;
    canEditOwnerDetails?: boolean;
  },
) {
  const { isRental, isSale, isSeasonal, supportsRentalContractTerms, supportsSaleTerms } =
    getPropertyFormRules(formData);
  const parseNum = (value: string) => parseLocaleNumber(value);
  const parseInteger = (value: string) => {
    const normalized = value.trim();
    if (!normalized) return null;
    // Preserve invalid values for the shared Zod schema to reject. Dropping a
    // fractional/invalid integer to null would silently clear persisted data.
    return Number(normalized.replace(",", "."));
  };

  const propertyData: PropertyMutationInput = {
    title: formData.title || null,
    tipo_de_imovel: formData.tipo_de_imovel,
    tipo_de_negocio: formData.tipo_de_negocio,
    status: formData.status,
    destaque: formData.destaque,
    endereco: formData.endereco || null,
    numero: formData.numero || null,
    complemento: formData.complemento || null,
    bairro: formData.bairro || null,
    cidade: formData.cidade || null,
    city_id: formData.city_id || null,
    neighborhood_id: formData.neighborhood_id || null,
    condominium_id: formData.condominium_id || null,
    uf: formData.uf || null,
    cep: formData.cep || null,
    public_address_visibility: formData.public_address_visibility,
    quartos: parseInteger(formData.quartos),
    suites: parseInteger(formData.suites),
    banheiros: parseInteger(formData.banheiros),
    vagas: parseInteger(formData.vagas),
    area_util: parseNum(formData.area_util),
    area_total: parseNum(formData.area_total),
    mobilia: formData.mobilia || null,
    regra_pet: formData.regra_pet,
    andar: parseInteger(formData.andar),
    ano_construcao: parseInteger(formData.ano_construcao),
    preco: isSale ? parseNum(formData.preco) : null,
    valor_locacao: isRental ? parseNum(formData.valor_locacao) : null,
    condominio: formData.condominio_isento
      ? null
      : parseNum(formData.condominio),
    iptu: isSeasonal || formData.iptu_isento ? null : parseNum(formData.iptu),
    seguro_incendio: parseNum(formData.seguro_incendio),
    taxa_de_servico: parseNum(formData.taxa_de_servico),
    commission_percentage: formData.commission_percentage
      ? parseFloat(formData.commission_percentage)
      : null,
    descricao: formData.descricao || null,
    video_imovel: formData.video_imovel || null,
    detalhes_extras: formData.detalhes_extras,
    proximidades: formData.proximidades,
    owner_id: formData.owner_id || null,
    owner_name: formData.owner_name || null,
    owner_phone_residential: formData.owner_phone_residential || null,
    owner_phone_commercial: formData.owner_phone_commercial || null,
    owner_cellphone: formData.owner_cellphone || null,
    owner_email: formData.owner_email || null,
    owner_media_source: formData.owner_media_source || null,
    owner_notify_email: formData.owner_notify_email,
    finalidade: formData.finalidade || null,
    pais: formData.pais || null,
    cadastrado_por: formData.cadastrado_por || null,
    referencia_alternativa: formData.referencia_alternativa || null,
    condicao_pagamento: formData.condicao_pagamento || null,
    valor_itr: parseNum(formData.valor_itr),
    valor_seguro_fianca: supportsRentalContractTerms
      ? parseNum(formData.valor_seguro_fianca)
      : null,
    padrao: formData.padrao || null,
    posicao_localizacao: formData.posicao_localizacao || null,
    situacao_imovel: formData.situacao_imovel || null,
    ocupacao: formData.ocupacao || null,
    autorizado_comercializacao: formData.autorizado_comercializacao,
    exclusividade: formData.exclusividade,
    ano_reforma: parseInteger(formData.ano_reforma),
    usou_fgts: supportsSaleTerms ? formData.usou_fgts : false,
    aceita_financiamento:
      supportsSaleTerms && formData.financing_mode !== "nao",
    aceita_permuta: supportsSaleTerms && formData.aceita_permuta,
    metadata: {
      financing_details:
        supportsSaleTerms && formData.financing_mode !== "nao"
          ? formData.financing_details.trim() || null
          : null,
      exchange_details:
        supportsSaleTerms && formData.aceita_permuta
          ? formData.exchange_details.trim() || null
          : null,
      condominio_isento: formData.condominio_isento,
      iptu_isento: formData.iptu_isento,
      iptu_period: formData.iptu_period || null,
      rent_adjustment_index: supportsRentalContractTerms
        ? formData.rent_adjustment_index || null
        : null,
      financing_mode: supportsSaleTerms
        ? formData.financing_mode || null
        : "nao",
      quadra: formData.quadra.trim() || null,
      lote: formData.lote.trim() || null,
    },
    zoneamento: formData.zoneamento || null,
    valor_venda_avaliado: isSale
      ? parseNum(formData.valor_venda_avaliado)
      : null,
    valor_locacao_avaliado: isRental
      ? parseNum(formData.valor_locacao_avaliado)
      : null,
    comentarios_internos: formData.comentarios_internos || null,
    marcadores: formData.marcadores,
    local_chaves: formData.local_chaves || null,
    super_destaque: formData.super_destaque,
    tour_virtual: formData.tour_virtual || null,
    descricao_site: formData.descricao_site || null,
    placa_no_local: formData.placa_no_local,
    tipo_comissao: formData.tipo_comissao || null,
    corretor_id: formData.corretor_id || null,
    comissao_venda: formData.comissao_venda
      ? parseFloat(formData.comissao_venda)
      : null,
    comissao_locacao: formData.comissao_locacao
      ? parseFloat(formData.comissao_locacao)
      : null,
    data_inicio_comissao: formData.data_inicio_comissao || null,
    condicao_comercial: formData.condicao_comercial || null,
    codigo_iptu: formData.codigo_iptu || null,
    numero_matricula: formData.numero_matricula || null,
    codigo_eletricidade: formData.codigo_eletricidade || null,
    codigo_agua: formData.codigo_agua || null,
    status_descritivo: formData.status_descritivo || null,
    aprovacao_ambiental: formData.aprovacao_ambiental || null,
    projeto_aprovado: formData.projeto_aprovado,
    observacoes_documentacao: formData.observacoes_documentacao || null,
    ...buildPropertyPortfolioInput(formData, {
      canManage: options.canManagePropertyCatalogs,
      canEditOwnerDetails: options.canEditOwnerDetails,
    }),
  };

  // The catalog row is authoritative for a selected owner. Echoing its contact
  // projection can be stale and the backend correctly rejects that as an
  // identity conflict, so inline details are sent only for a manual owner.
  if (formData.owner_id) {
    for (const field of [
      "owner_name",
      "owner_phone_residential",
      "owner_phone_commercial",
      "owner_cellphone",
      "owner_email",
      "owner_media_source",
      "owner_notify_email",
    ] as const) {
      delete propertyData[field];
    }
  }

  if (options.isEditing && !options.canAssignProperty) {
    delete propertyData.cadastrado_por;
    delete propertyData.corretor_id;
  }
  if (options.isEditing && !options.canManagePropertyCatalogs) {
    removePropertyManagerOnlyMutationFields(propertyData);
  }
  if (options.isEditing && options.canEditOwnerDetails === false) {
    removePropertyOwnerMutationFields(propertyData);
  }
  if (options.isEditing) {
    delete propertyData.tipo_de_imovel;
    delete propertyData.property_type_id;
  }

  return propertyData;
}

export type PropertyFormSetField = <K extends keyof PropertyFormData>(
  field: K,
  value: PropertyFormData[K],
) => void;
