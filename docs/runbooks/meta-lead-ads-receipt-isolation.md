# Meta Lead Ads · isolamento do recibo por organização

## Contrato

O webhook Go grava o recibo assinado na inbox `public.meta_webhook_events`
para reprocessamento e auditoria de ingestão. Uma página pode atender mais de
uma organização com formulários diferentes. O worker resolve cada submissão
pelo par página/formulário e entrega à gravação somente os dados da submissão
resolvida. Isso vale para entrada, reentrada e enriquecimento de um lead
pendente. A resposta do formulário, a atribuição de campanha e os campos
tipados continuam disponíveis aos consumidores autorizados do lead.

As projeções Go de detalhe, atividades, histórico legado e paginado,
contatos/exportação, auditoria e contexto de IA removem cópias reconhecíveis
do recibo Lead Ads. Os campos da submissão e os webhooks de outros provedores
são preservados. A migração mantém o RLS e as colunas tipadas que o papel
`authenticated` já podia ler. Ela retira o acesso direto de clientes a
`leads.metadata`, `lead_meta.payload` e `lead_meta.raw_payload`.
O `service_role` e a API canônica conservam o acesso necessário.

O patch preserva recibos de ingestão e linhas históricas. Uma cópia antiga
pode continuar armazenada internamente e a API filtra sua projeção.
Reconciliação, retenção ou expurgo do passivo exigem uma operação própria, com
evidência de pertencimento e aprovação. A retenção da inbox segue seu contrato
existente.

## Validação local

A migração passou em um PostgreSQL 17 descartável com duas organizações e
grants legados simulados. Cada papel autenticado continuou lendo os campos
tipados da própria organização. As leituras de JSON protegido, linha inteira,
curingas e filtros sobre colunas protegidas foram negadas. O papel anônimo
permaneceu bloqueado e o `service_role` manteve acesso às duas cópias originais.

As suítes Go de `meta`, `leads`, `ai`, `audit` e `jsonvalue` passaram
no checkout principal. A verificação de fronteiras de imports e o lock das
295 migrações também passaram.

A regressão de ingestão passou em PostgreSQL 17, com a migração do P01
aplicada ao schema focal do repositório. Os dois formulários compartilharam
a página. A entrada, a reentrada e a duplicata foram verificadas para os
dois tenants. Cada lead, metadado Meta, atividade e evento de entrada
persistiu apenas os dados do seu formulário. O recebimento original reteve
as duas submissões na inbox. O teste usou respostas sintéticas no próprio
evento e rodou sem acesso ao provedor.

```powershell
go test ./apps/api/internal/meta ./apps/api/internal/leads ./apps/api/internal/ai ./apps/api/internal/audit ./apps/api/internal/jsonvalue -count=1
go test ./apps/api/internal/meta -run '^TestMetaSharedPageReceiptPersistsOnlyEachTenantSubmission$' -v -count=1
node scripts/architecture/check-import-boundaries.mjs
node scripts/supabase/verify-migrations.mjs
```

- A regressão Go de escrita monta dois formulários na mesma página e confirma
  que as projeções de cada submissão mantêm suas próprias respostas e
  campanha. A fixture inclui o recibo misto e uma mensagem independente para
  conferir que nenhuma projeção os incorpora.
- A regressão Go de leitura verifica dois tenants no detalhe, atividades,
  nos dois formatos de histórico e nos JSONs da exportação. Os marcadores
  da organização remota ficam ausentes e os campos autorizados permanecem.
- Use apenas banco descartável/loopback e dados sintéticos. Os testes de Meta
  que escrevem no banco exigem `META_INTAKE_TEST_DATABASE_URL` apontando para
  a fixture isolada. O banco de CI restrito à inbox não contém o schema
  necessário para a regressão completa de ingestão.

## pgTAP integral em 1 de dezembro de 2026

Os **139 arquivos pgTAP** foram executados no PostgreSQL 17 do Supabase,
em um contêiner sem rede. Dois bancos descartáveis partiram da mesma
baseline versionada e das 56 migrações subsequentes ao bootstrap. O controle
usou os testes de `main` e o candidato incluiu a migração e os testes do
P01. O inventário registra também 32 arquivos SQL de outros tipos.

O candidato teve **76 arquivos aprovados, 1 com SKIP, 37 com falha TAP e
25 interrompidos por erro SQL**. A execução emitiu 2.825 asserções, com
2.682 aprovadas, 142 falhas e 1 SKIP. Os mesmos 62 arquivos tiveram
falhas ou erros SQL no controle pré-P01. O comparativo e os testes focais
foram preservados junto aos logs por arquivo.

O teste de sessão passou a reutilizar o vínculo que o trigger da baseline
já criava. Passaram as 12 novas asserções do P01 no banco completo.
A falha antiga de leitura de `lead_attachments` pelo papel `anon`
reproduziu no controle quando a mesma massa de teste foi usada.
O teste do gateway passou a exigir acesso tipado e bloqueio de
`metadata`. A asserção ajustada passou. O harness oficial de permissões
também passou, com 31/31 asserções de permissões e 62/62 asserções de
sessão e isolamento entre organizações.

## Canário de homologação em 1 de dezembro de 2026

O canário usou duas organizações sintéticas, um usuário comum autenticado
por senha em cada uma e um lead atribuído a cada usuário. Cada lead tinha
um registro Meta com marcadores sintéticos de recibo. As leituras e
assinaturas foram filtradas pelos IDs das duas fixtures. Cada atualização
foi confirmada no banco depois de as duas assinaturas estarem ativas.

| Verificação | Antes da migração | Após a migração |
| --- | --- | --- |
| PostgREST com colunas tipadas | Cada usuário leu o lead e a campanha da sua organização. As consultas cruzadas retornaram zero linhas. | Mesmo resultado. |
| PostgREST com JSON de recibo | Os dois usuários leram `leads.metadata`, `lead_meta.payload` e `lead_meta.raw_payload` no próprio lead sintético. | Os três campos, os curingas, a expansão Meta com curinga e os filtros JSON testados retornaram HTTP 403 e SQLSTATE `42501`. |
| PostgREST anônimo | A leitura tipada de ambas as tabelas foi negada. | Mesmo resultado, HTTP 401 e SQLSTATE `42501`. |
| Realtime Postgres Changes | Cada sessão recebeu um `UPDATE` próprio com `metadata` e zero atualizações da outra organização. | Cada sessão recebeu um `UPDATE` próprio. Os registros novo e antigo vieram sem os campos protegidos. Zero eventos cruzados durante a janela de observação. |
| Acesso interno | O catálogo concedia leitura ao `service_role`. | O `service_role` leu os marcadores protegidos das duas fixtures em SQL. |

Passaram **26/26 verificações de controle** e **36/36 verificações após a
migração**. O catálogo confirmou RLS nas duas tabelas e publicação
`supabase_realtime` para `public.leads`. A observação de Realtime cobre
novas conexões e eventos `UPDATE`. A limpeza foi verificada em uma segunda
conexão, com zero organizações, perfis, memberships, leads, metadados Meta,
contas, identidades, sessões e refresh tokens sintéticos remanescentes.

- Projeto Supabase de homologação `lfkfuhvjvqgwyikzcfep`. O executor checou
  a sentinela `f7196a56-e7bb-4221-b61d-f3a95245338c` antes das escritas.
- [Migração canônica](../../supabase/migrations/20261201002653_restrict_meta_receipt_data_api_projection.sql)
  `20261201002653`, SHA-256
  `4097f8be5a3abf53bae1c70bf82059ea94e4e60b00fdd273a86ef47ed642a78d`.
  O suplemento `staging_forward_20261201002653_restrict_meta_receipt_data_api_projection`
  foi registrado no histórico de homologação como `20261201035120`.
- A API Go em homologação respondeu `ready` no commit
  `1548bfc1c352aa177b9668f2b391638869341f61`. A prova da projeção Go do P01
  está na validação local deste runbook. O canário remoto cobriu os
  transportes PostgREST e Realtime do Supabase. A publicação em produção
  permanece pendente.

## Antes de publicar

1. Identificar o commit e as versões de API, PostgREST e Supabase Realtime
   do ambiente. Confirmar que as Edge Functions antigas de Meta continuam
   aposentadas e a inbox segue restrita.
2. Conferir as permissões efetivas e os consumidores de leitura direta.
   Consultas de navegador a colunas protegidas ou à linha inteira devem usar
   a projeção da API Go, inclusive consumidores externos que usem `select *`.
3. Usar o canário registrado acima como evidência da migração em homologação
   e publicar a API do P01 em janela coordenada. Cobrir duas organizações,
   ingestão, reentrada, exportação, histórico e atualização em tempo real.
   Conferir autorização pelo cliente real e ausência de regressão em
   assinantes que dependam do canal Postgres Changes do ambiente.
4. Registrar SHA, migração, catálogo, resultado do canário e decisão antes
   de promover. Distinguir eventos já recebidos e dados já armazenados
   de novas gravações e respostas da API.

Se o canário revelar um consumidor incompatível, adaptar sua consulta ou
migrar para a API projetada. Reversão da aplicação deve preservar a projeção
segura ou restringir a superfície afetada enquanto o recibo durável continua
protegido. Restaurar permissões amplas reabriria leitura das cópias históricas.

