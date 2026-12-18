/**
 * Customer guide of the public API v1, written for the API pop-up.
 * Source of truth: apps/api/internal/publicapi (routes, scopes, errors) and
 * packages/contracts/openapi/v1.yaml (/v1/public/api/*).
 */

import type { ApiKeyScope } from "@/lib/validation";

export const API_SCOPES: ReadonlyArray<Readonly<{ scope: ApiKeyScope; title: string; description: string }>> = [
  { scope: "leads:write", title: "Criar leads", description: "Manda leads novos para o funil (entram na fila de distribuição)." },
  { scope: "leads:read", title: "Ler leads e funis", description: "Consulta os leads, em qual funil e coluna estão e quem atende." },
  { scope: "properties:read", title: "Ver imóveis", description: "Lista e consulta os imóveis da imobiliária." },
  { scope: "properties:write", title: "Criar e editar imóveis", description: "Cria, altera, desativa e reativa imóveis." },
];

export function scopeTitle(scope: string) {
  return API_SCOPES.find((item) => item.scope === scope)?.title ?? scope;
}

export type EndpointDoc = Readonly<{
  method: "GET" | "POST" | "PATCH";
  path: string;
  scope: ApiKeyScope;
  description: string;
}>;

export const LEAD_ENDPOINTS: readonly EndpointDoc[] = [
  { method: "POST", path: "/leads", scope: "leads:write", description: "Cria um lead (ou registra a volta de quem já existe pelo telefone)." },
  { method: "GET", path: "/leads", scope: "leads:read", description: "Lista os leads, do mais antigo alterado para o mais novo. Filtros abaixo." },
  { method: "GET", path: "/leads/{id}", scope: "leads:read", description: "Um lead: funil, coluna, corretor, tags e origem." },
  { method: "GET", path: "/pipelines", scope: "leads:read", description: "Os funis ativos e as colunas (etapas) de cada um, na ordem do quadro." },
];

export const PROPERTY_ENDPOINTS: readonly EndpointDoc[] = [
  { method: "GET", path: "/properties", scope: "properties:read", description: "Lista os imóveis. Aceita limit, offset, status e search." },
  { method: "GET", path: "/properties/{id}", scope: "properties:read", description: "Todos os dados de um imóvel." },
  { method: "POST", path: "/properties", scope: "properties:write", description: "Cria um imóvel. Mande Idempotency-Key para não duplicar se repetir." },
  { method: "PATCH", path: "/properties/{id}", scope: "properties:write", description: "Altera só os campos enviados." },
  { method: "POST", path: "/properties/{id}/deactivate", scope: "properties:write", description: "Desativa o imóvel (status inativo). Nada é apagado." },
  { method: "POST", path: "/properties/{id}/activate", scope: "properties:write", description: "Reativa o imóvel (status ativo)." },
];

export type FieldDoc = Readonly<{ field: string; required?: boolean; description: string }>;

export const LEAD_CREATE_FIELDS: readonly FieldDoc[] = [
  { field: "name", required: true, description: "Nome (2 a 180 letras)." },
  { field: "phone", required: true, description: "Telefone com DDD (10 a 15 números). Junta com o lead que já existe." },
  { field: "email", description: "E-mail válido." },
  { field: "message", description: "Mensagem do lead." },
  { field: "property_id / property_code", description: "Imóvel de interesse (ID do Vimob ou código)." },
  { field: "source_detail / form_name", description: "De onde veio (nome da página ou do formulário)." },
  { field: "campaign_id, campaign_name, adset_id, adset_name, ad_id, ad_name, form_id", description: "Dados da campanha de anúncio." },
  { field: "utm_source, utm_medium, utm_campaign, utm_content, utm_term", description: "UTMs da visita." },
  { field: "occurred_at", description: "Quando o lead se cadastrou (data ISO). Padrão: agora." },
  { field: "business_type", description: "venda ou locacao (também aceita sale, rent, aluguel). As filas de distribuição podem separar os leads por isso." },
  { field: "cpf", description: "CPF com 11 números, com ou sem pontos. Em outro formato é ignorado." },
  { field: "income", description: "Renda familiar. Número (8500) ou texto (\"8.500,00\")." },
  { field: "interest_value", description: "Quanto o lead quer investir. Número ou texto (\"450.000,00\")." },
  { field: "city, state, neighborhood", description: "Cidade, UF (2 letras) e bairro." },
  { field: "custom_fields", description: "Até 50 pares nome: valor. Os nomes iguais aos campos personalizados da conta são salvos neles; os outros ficam como respostas do formulário." },
];

export const LEAD_LIST_PARAMS: readonly FieldDoc[] = [
  { field: "limit", description: "Quantos por página (1 a 100, padrão 50)." },
  { field: "cursor", description: "Para a próxima página, mande o next_cursor da resposta anterior." },
  { field: "updated_since", description: "Só os alterados desde esta data (ISO). Bom para sincronizar." },
  { field: "pipeline_id / stage_id", description: "Só os leads de um funil ou de uma coluna (IDs do /pipelines)." },
  { field: "phone / email", description: "Procura pelo telefone (só números) ou pelo e-mail." },
];

export const PROPERTY_FIELDS: readonly FieldDoc[] = [
  { field: "title", required: true, description: "Título do anúncio." },
  { field: "tipo_de_negocio", required: true, description: "venda, aluguel ou lancamento." },
  { field: "tipo_de_imovel", required: true, description: "Apartamento, Casa, Terreno, Sala comercial…" },
  { field: "preco / valor_locacao", description: "Valor de venda e de aluguel." },
  { field: "condominio / iptu", description: "Valores mensais." },
  { field: "quartos, suites, banheiros, vagas", description: "Números inteiros." },
  { field: "area_util / area_total", description: "Em m²." },
  { field: "cep, endereco, numero, complemento, bairro, cidade, uf", description: "Endereço." },
  { field: "descricao", description: "Descrição do imóvel." },
  { field: "status", description: "ativo, reservado, vendido, alugado ou inativo." },
  { field: "external_id", description: "O código do imóvel no seu sistema, para achar depois." },
];

export type ResponseDoc = Readonly<{ status: number; code?: string; description: string }>;

export const API_RESPONSES: readonly ResponseDoc[] = [
  { status: 200, description: "Deu certo (leitura, alteração, ou repetição de um pedido já feito)." },
  { status: 201, description: "Criado (lead ou imóvel novo)." },
  { status: 400, code: "invalid_api_input", description: "Algum dado está faltando ou em formato errado." },
  { status: 401, code: "invalid_api_key", description: "Chave errada, removida ou vencida." },
  { status: 402, code: "billing_access_required", description: "A assinatura do Vimob está pendente." },
  { status: 403, code: "api_scope_denied", description: "A chave não tem a permissão para isso. Gere outra com a permissão marcada." },
  { status: 403, code: "api_key_owner_unavailable", description: "Quem gerou a chave não tem mais acesso. Gere uma chave nova." },
  { status: 403, code: "api_module_unavailable", description: "A API não está ligada nesta conta." },
  { status: 404, code: "not_found", description: "O lead ou imóvel não existe (ou é de outra conta)." },
  { status: 409, code: "idempotency_conflict", description: "A mesma Idempotency-Key foi usada com dados diferentes." },
  { status: 429, code: "api_rate_limited", description: "Passou do limite: 120 pedidos por minuto e 1.000 por hora por chave. Espere 60 s." },
  { status: 503, code: "lead_intake_destination_unavailable", description: "Nenhum funil ou fila ativa para receber o lead agora." },
];

export const ERROR_EXAMPLE = JSON.stringify(
  { error: { code: "api_scope_denied", message: "Esta chave de API não tem permissão para isso.", requestId: "req_01H…" } },
  null,
  2,
);

export function createLeadExample(base: string) {
  return `curl -X POST "${base}/leads" \\
  -H "Authorization: Bearer SUA_CHAVE" \\
  -H "Idempotency-Key: site-lead-000123" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "João Silva",
    "phone": "+55 11 99999-9999",
    "email": "joao@email.com",
    "message": "Quero visitar o apartamento",
    "property_code": "AP0123",
    "business_type": "venda",
    "interest_value": 450000,
    "income": "12.000,00",
    "city": "São Paulo",
    "state": "SP",
    "utm_source": "google"
  }'`;
}

export const CREATE_LEAD_RESPONSE = JSON.stringify({ data: { id: "7b0c9f2e-…", reentry: false, idempotent: false } }, null, 2);

export function listLeadsExample(base: string) {
  return `curl "${base}/leads?updated_since=2026-12-01T00:00:00Z&limit=50" \\
  -H "Authorization: Bearer SUA_CHAVE"`;
}

export const LEAD_RESPONSE = JSON.stringify(
  {
    data: [
      {
        id: "7b0c9f2e-…",
        name: "João Silva",
        phone: "+5511999999999",
        email: "joao@email.com",
        source: "api",
        deal_status: "open",
        pipeline: { id: "1a2b…", name: "Vendas" },
        stage: { id: "5e6f…", name: "Visita agendada", position: 2, is_won: false, is_lost: false },
        stage_entered_at: "2026-12-18T15:40:02Z",
        assigned_user: { id: "9a8b…", name: "Carla Corretora", email: "carla@imobiliaria.com.br" },
        tags: [{ id: "c3d4…", name: "Quente" }],
        created_at: "2026-12-18T13:05:22Z",
        updated_at: "2026-12-18T15:40:02Z",
      },
    ],
    next_cursor: "eyJ1IjoiMjAyNi0xMi0xOFQxNTo0MDowMloiLCJpIjoiN2IwYyJ9",
  },
  null,
  2,
);

export function pipelinesExample(base: string) {
  return `curl "${base}/pipelines" -H "Authorization: Bearer SUA_CHAVE"`;
}

export function createPropertyExample(base: string) {
  return `curl -X POST "${base}/properties" \\
  -H "Authorization: Bearer SUA_CHAVE" \\
  -H "Idempotency-Key: erp-imovel-4512" \\
  -H "Content-Type: application/json" \\
  -d '{
    "title": "Apartamento 3 quartos no Centro",
    "tipo_de_negocio": "venda",
    "tipo_de_imovel": "Apartamento",
    "preco": 650000,
    "quartos": 3,
    "suites": 1,
    "vagas": 2,
    "area_util": 92,
    "cidade": "Curitiba",
    "uf": "PR",
    "bairro": "Centro",
    "external_id": "4512"
  }'`;
}

export function deactivatePropertyExample(base: string) {
  return `curl -X POST "${base}/properties/ID_DO_IMOVEL/deactivate" \\
  -H "Authorization: Bearer SUA_CHAVE"`;
}
