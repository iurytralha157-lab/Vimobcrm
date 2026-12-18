/**
 * What the generic webhook accepts and answers, written for the customer.
 * Source of truth: apps/api/internal/webhooks (ReceiveLead, receiveLeadWithIdentityMode,
 * validateIncomingLeadFields, writeWebhookError) and the outgoing delivery payload built by the
 * migration 20260907230630_add_durable_outgoing_webhook_delivery.
 */

export type WebhookFieldDoc = Readonly<{
  field: string;
  aliases?: readonly string[];
  required?: boolean;
  description: string;
  /** Key of field_mapping that lets the customer use another name for this field. */
  mappable?: MappableField;
}>;

export type MappableField =
  | "name" | "phone" | "email" | "message" | "property_code" | "form_name"
  | "cpf" | "income" | "interest_value" | "business_type" | "city" | "state" | "neighborhood";

export const MAPPABLE_FIELDS: ReadonlyArray<Readonly<{ key: MappableField; label: string }>> = [
  { key: "name", label: "Nome" },
  { key: "phone", label: "Telefone" },
  { key: "email", label: "E-mail" },
  { key: "message", label: "Mensagem" },
  { key: "property_code", label: "Código do imóvel" },
  { key: "form_name", label: "Nome do formulário" },
  { key: "cpf", label: "CPF" },
  { key: "income", label: "Renda familiar" },
  { key: "interest_value", label: "Valor de interesse" },
  { key: "business_type", label: "Venda ou locação" },
  { key: "city", label: "Cidade" },
  { key: "state", label: "UF" },
  { key: "neighborhood", label: "Bairro" },
];

export const LEAD_FIELDS: readonly WebhookFieldDoc[] = [
  { field: "name", aliases: ["nome", "full_name", "fullName"], required: true, description: "Nome do lead. De 2 a 180 letras.", mappable: "name" },
  { field: "phone", aliases: ["telefone", "whatsapp"], description: "Telefone com DDD (10 a 15 números). É ele que junta o lead com um que já existe.", mappable: "phone" },
  { field: "email", description: "E-mail válido.", mappable: "email" },
  { field: "message", aliases: ["mensagem", "contact_notes", "notes"], description: "Mensagem ou observação do lead (até 10 mil letras).", mappable: "message" },
  { field: "property_id", aliases: ["propertyId", "interest_property_id"], description: "ID do imóvel de interesse no Vimob." },
  { field: "property_code", aliases: ["propertyCode", "codigo_imovel"], description: "Código do imóvel de interesse (até 120 letras).", mappable: "property_code" },
  { field: "business_type", aliases: ["finalidade", "transaction_type", "purpose"], description: "Venda ou locação: \"venda\", \"locacao\" (também aceita sale, rent, aluguel, compra). As filas de distribuição podem separar os leads por isso.", mappable: "business_type" },
  { field: "cpf", aliases: ["documento", "document"], description: "CPF com 11 números, com ou sem pontos. Em outro formato é ignorado.", mappable: "cpf" },
  { field: "income", aliases: ["renda", "renda_familiar"], description: "Renda familiar. Número ou texto como \"8.500,00\".", mappable: "income" },
  { field: "interest_value", aliases: ["valor_interesse", "valor", "budget"], description: "Quanto o lead quer investir. Número ou texto como \"450.000,00\".", mappable: "interest_value" },
  { field: "city", aliases: ["cidade"], description: "Cidade do lead.", mappable: "city" },
  { field: "state", aliases: ["uf", "estado"], description: "UF com 2 letras (ex.: SP).", mappable: "state" },
  { field: "neighborhood", aliases: ["bairro"], description: "Bairro do lead.", mappable: "neighborhood" },
  { field: "custom_fields", description: "Objeto com os campos personalizados da sua conta, ex.: {\"placa\": \"ABC1D23\"}. Só entram os campos que já existem em Configurações; nomes desconhecidos são ignorados." },
];

export const ORIGIN_FIELDS: readonly WebhookFieldDoc[] = [
  { field: "form_name", aliases: ["formName", "source_detail"], description: "Nome do formulário ou da página. Se não vier, usamos o nome do webhook.", mappable: "form_name" },
  { field: "form_id", aliases: ["formId"], description: "ID do formulário." },
  { field: "campaign_id", aliases: ["campaignId"], description: "ID da campanha." },
  { field: "campaign_name", aliases: ["campaignName"], description: "Nome da campanha." },
  { field: "adset_id", aliases: ["adsetId"], description: "ID do conjunto de anúncios." },
  { field: "adset_name", aliases: ["adsetName"], description: "Nome do conjunto de anúncios." },
  { field: "ad_id", aliases: ["adId"], description: "ID do anúncio." },
  { field: "ad_name", aliases: ["adName"], description: "Nome do anúncio." },
  { field: "utm_source", description: "Origem (ex.: facebook, google)." },
  { field: "utm_medium", description: "Mídia (ex.: cpc)." },
  { field: "utm_campaign", description: "Campanha da UTM." },
  { field: "utm_content", description: "Conteúdo da UTM." },
  { field: "utm_term", description: "Termo da UTM." },
];

export const CONTROL_FIELDS: readonly WebhookFieldDoc[] = [
  { field: "event_id", aliases: ["external_id", "submission_id", "leadgen_id"], description: "ID único do envio no seu sistema. Se o mesmo envio chegar duas vezes, o Vimob não duplica." },
  { field: "occurred_at", aliases: ["submitted_at", "created_at", "timestamp"], description: "Quando o lead se cadastrou (data ISO ou número Unix). Se não vier, vale a hora do recebimento." },
];

export const REQUEST_HEADERS: ReadonlyArray<Readonly<{ name: string; required?: boolean; description: string }>> = [
  { name: "Authorization: Bearer <TOKEN>", required: true, description: "O token do webhook. Também aceita o cabeçalho X-Webhook-Token." },
  { name: "Content-Type: application/json", required: true, description: "O corpo vai em JSON." },
  { name: "Idempotency-Key", description: "Opcional. Mesmo papel do event_id: evita lead duplicado quando o envio é repetido." },
];

export type ResponseDoc = Readonly<{ status: number; code?: string; title: string; description: string; example?: string }>;

const errorExample = (code: string, message: string) =>
  JSON.stringify({ error: { code, message, requestId: "req_01H..." } }, null, 2);

export const INCOMING_RESPONSES: readonly ResponseDoc[] = [
  {
    status: 200,
    title: "Lead recebido",
    description: "O lead entrou no funil. Se o telefone já existia, vira reentrada (reentry: true). Repetição do mesmo event_id devolve idempotent: true.",
    example: JSON.stringify({ ok: true, leadId: "7b0c9f2e-…", reentry: false, message: "Lead criado com sucesso" }, null, 2),
  },
  { status: 400, code: "invalid_webhook_input", title: "Dados inválidos", description: "Faltou o nome, o telefone ou e-mail está em formato errado, ou algum campo passou do tamanho.", example: errorExample("invalid_webhook_input", "Webhook input is invalid.") },
  { status: 401, code: "invalid_webhook_token", title: "Token errado ou webhook pausado", description: "Confira o token e se o webhook está ligado aqui no Vimob." },
  { status: 409, code: "idempotency_conflict", title: "ID de envio repetido com dados diferentes", description: "O mesmo event_id (ou Idempotency-Key) já foi usado com outro conteúdo." },
  { status: 429, code: "webhook_rate_limited", title: "Muitos envios seguidos", description: "Espere 60 segundos (cabeçalho Retry-After) e mande de novo." },
  { status: 503, code: "lead_intake_destination_unavailable", title: "Sem destino para o lead", description: "Nenhum funil ou fila ativa pode receber o lead agora. Revise as filas de distribuição." },
  { status: 500, code: "webhook_operation_failed", title: "Erro no Vimob", description: "Tente de novo em alguns minutos. Se continuar, fale com o suporte com o requestId." },
];

export const OUTGOING_EVENTS = [
  { value: "lead.created", label: "Lead criado", description: "Um lead novo entrou no Vimob (por qualquer canal)." },
  { value: "lead.reentered", label: "Lead voltou", description: "Um lead que já existia entrou de novo." },
  { value: "lead.stage_changed", label: "Lead mudou de coluna", description: "O lead foi para outra etapa do funil (arrastado, por automação ou pela API)." },
] as const;

export type OutgoingEvent = (typeof OUTGOING_EVENTS)[number]["value"];

export const OUTGOING_HEADERS: ReadonlyArray<Readonly<{ name: string; description: string }>> = [
  { name: "X-Vimob-Event", description: "Qual aviso é: lead.created, lead.reentered ou lead.stage_changed." },
  { name: "X-Vimob-Delivery", description: "ID único da entrega. Use para não processar a mesma entrega duas vezes." },
  { name: "X-Vimob-Timestamp", description: "Hora do envio (segundos Unix)." },
  { name: "X-Vimob-Signature", description: "Assinatura sha256=… (HMAC-SHA256 do segredo sobre timestamp, ponto e corpo)." },
];

export const OUTGOING_PAYLOAD_EXAMPLE = JSON.stringify(
  {
    id: "lead-entry:5d1c…",
    type: "lead.created",
    occurred_at: "2026-12-18T13:05:22.000000Z",
    data: {
      lead: {
        id: "7b0c9f2e-…",
        name: "João Silva",
        email: "joao@email.com",
        phone: "+5511999999999",
        message: "Tenho interesse no apartamento",
        property_id: "c1f0…",
        source: "webhook",
      },
      entry: {
        id: "5d1c…",
        entry_type: "initial",
        provider: "generic_webhook",
        source_detail: "Formulário do site",
      },
    },
  },
  null,
  2,
);

export const STAGE_CHANGED_PAYLOAD_EXAMPLE = JSON.stringify(
  {
    id: "lead-stage:7b0c9f2e-…",
    type: "lead.stage_changed",
    occurred_at: "2026-12-18T15:40:02.000000Z",
    data: {
      lead: { id: "7b0c9f2e-…", name: "João Silva", phone: "+5511999999999", source: "webhook", deal_status: "open" },
      pipeline: { id: "1a2b…", name: "Vendas" },
      from_stage: { id: "3c4d…", name: "Novo" },
      to_stage: { id: "5e6f…", name: "Visita agendada", is_won: false, is_lost: false },
      assigned_user: { id: "9a8b…", name: "Carla Corretora" },
    },
  },
  null,
  2,
);

export const SIGNATURE_EXAMPLE = `// Node.js: confira a assinatura antes de usar o aviso
const crypto = require("crypto");

function avisoValido(headers, corpoBruto, segredo) {
  const ts = headers["x-vimob-timestamp"];
  const esperado = "sha256=" + crypto
    .createHmac("sha256", segredo)
    .update(ts + "." + corpoBruto)
    .digest("hex");
  const recebido = String(headers["x-vimob-signature"] || "");
  return recebido.length === esperado.length &&
    crypto.timingSafeEqual(Buffer.from(recebido), Buffer.from(esperado));
}`;

export function incomingCurlExample(url: string, token: string) {
  return `curl -X POST "${url}" \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "João Silva",
    "phone": "11999999999",
    "email": "joao@email.com",
    "message": "Tenho interesse no apartamento",
    "property_code": "AP0123",
    "business_type": "venda",
    "interest_value": "450.000,00",
    "city": "São Paulo",
    "state": "SP",
    "form_name": "Formulário do site",
    "utm_source": "facebook",
    "utm_campaign": "lancamento_dezembro",
    "event_id": "site-000123"
  }'`;
}
