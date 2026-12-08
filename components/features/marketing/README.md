# Marketing

O domínio combina fatos diários da Meta com o histórico canônico do CRM sem
consultas Supabase dentro dos componentes.

## Camadas

- `components/features/marketing`: navegação, estados e visualização.
- `hooks/marketing`: composição dos dados e estado da integração.
- `hooks/use-campaign-insights.ts`: contrato React Query com a API Go.
- `apps/api/internal/analytics`: agregação, último toque Meta e funil do CRM.
- `apps/api/internal/integrations`: OAuth, seleção segura de Página e conta
  de anúncios e sincronização da Graph API.

## Semântica

- Investimento, impressões, cliques e resultados reportados vêm dos fatos
  diários da Meta.
- Leads do CRM usam o último toque pago registrado dentro do período, definido
  antes dos filtros de campanha. Os contadores por canal mostram formulários e
  leads de anúncios de WhatsApp com evidência no registro de entrada.
- A atribuição de WhatsApp pode usar o ID do anúncio nos dados de Marketing da
  mesma organização. Uma associação ambígua deixa as dimensões sem confirmação.
- A diferença entre resultados da Meta e leads do CRM serve para conferência.
  Os agregados da Meta podem se sobrepor e têm bases diferentes das do CRM.
- A conferência por ID usa recebimentos de formulário ainda retidos pelo Vimob,
  com assinatura, organização e campanha verificáveis. Pendências e casos
  indeterminados aparecem separados de falhas definitivas sem vínculo no CRM.
- O recorte por página usa a página comprovada no anúncio. A ausência de
  evidência de página deixa a cobertura paga parcial.
- Respondidos usam fatos de contato efetivo; qualificados usam o histórico de
  entrada em uma etapa marcada com `is_qualified`; ganhos e perdidos usam os
  timestamps do negócio depois da entrada atribuída.
- Vendas no CRM usam a data de fechamento (`won_at`) no fuso da organização e
  seguem o acesso do usuário aos leads. A venda aparece na campanha quando o
  último toque Meta válido até o fechamento tem um ID de campanha. Os totais de
  vendas no CRM e os ganhos do funil mostram períodos de referência diferentes.
- O alcance pago exibido no período é a soma do alcance diário do escopo e não
  representa pessoas únicas entre dias.
- Valores monetários só são somados quando há uma única moeda; múltiplas moedas
  permanecem separadas no contrato de qualidade.

## Telas

As abas ficam em `Marketing*Tab.tsx`, despachadas por `MarketingTabViews`.
`MarketingOverviewDashboard`, `MarketingPaidTable`, `MarketingFunnel`,
`MarketingMediaGallery`, `MarketingTrendChart`, `MarketingMetricCard`,
`MarketingSectionCard` e `MarketingCampaignDetailTable` não são mais usados por
elas e podem ser removidos depois de validar a homologação.

## Integração

A conexão somente leitura de Marketing está em `docs/marketing-connections.md`.

Uma conexão pronta para Marketing exige Page token e long-lived User token em
segredos Vault distintos, além de ao menos uma conta de anúncios selecionada.
Conexões antigas continuam recebendo leads, mas devem ser reconectadas antes de
sincronizar Ads Insights.

As tabelas de fatos não têm acesso direto para `anon` ou `authenticated`. A UI
passa pela API Go e pela permissão `dashboard_campaigns_view`.

O aplicativo da Meta usa como callback público
`https://api.vimobcrm.com.br/v1/public/integrations/meta/oauth/callback`. As
ações autenticadas usam `POST /v1/integrations/meta/oauth/actions` e a
sincronização usa `POST /v1/integrations/meta/marketing/sync`; nenhuma dessas
operações passa por Edge Functions.
