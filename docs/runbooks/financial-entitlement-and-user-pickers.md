# Financeiro e catálogo de seleção de usuários

P15 · 1 de dezembro de 2026

## Financeiro

O Go valida a organização selecionada pela variável `FINANCIAL_ORGANIZATION_IDS`,
seguida da permissão da operação. Leitura e gestão continuam separadas. A Web lê
`NEXT_PUBLIC_FINANCIAL_ORGANIZATION_IDS` para menu, guia de configuração e entrada
na área. O Next.js inclui essa lista na imagem durante o build, e a API continua
sendo a autoridade de acesso. Uma lista vazia desabilita o módulo naquele
ambiente. Espaços e diferenças de caixa são normalizados.

1. Levantar em cada ambiente os IDs das organizações com acesso autorizado,
   incluindo as que vinham acessando pelo nome. Confirmar a lista com o responsável
   do módulo antes do primeiro rollout deste código.
2. Em homologação, usar os mesmos IDs de organizações sintéticas em
   `STAGING_FINANCIAL_ORGANIZATION_IDS` no GitHub Actions e no ambiente do stack.
   Em produção, a variável de build é `VIMOB_FINANCIAL_ORGANIZATION_IDS` e a do
   stack da API é `FINANCIAL_ORGANIZATION_IDS`. O compose de build local lê este
   último valor também para compilar a Web.
3. Conferir equivalência entre os valores da imagem Web e do stack da API do
   mesmo ambiente antes do corte. Publicar o par de imagens da mesma revisão na
   janela aprovada. As listas contêm IDs, que são públicos no bundle Web e por
   isso não devem conter dados de acesso além dos IDs.
4. Em homologação, confirmar navegação, dashboard financeiro e DRE com papel de
   leitura e com papel de gestão. Conferir HTTP 403 para organização fora da lista
   e regressão de autorização de escrita com papel de leitura. Repetir após
   renomear a organização sintética autorizada. Usar somente fixtures sintéticas.
5. Para reversão, restaurar a última lista aprovada na API e na Web. Uma lista
   Web diferente exige a imagem construída com a configuração correspondente.

O conjunto autorizado de IDs de ambientes remotos permanece pendente de
confirmação operacional. Este ajuste local ainda não valida habilitação de
clientes, execução monetária ou efeito no provedor de cobrança.

## Catálogo de usuários

O contrato de `GET /v1/users` distingue opções ativas, filtros históricos e
gestão de equipe. Opções ativas e filtros históricos retornam ID, nome, avatar,
papel e atividade. O contrato mantém a ordenação e o retorno integral por escopo,
sem paginação. Somente a visão com `include_inactive=true`, restrita a
`users_manage`, mantém os campos administrativos. Realtime invalida os catálogos
por organização, e mutações não copiam campos privados no cache dos seletores.

A importação usa `POST /v1/users/import-assignees/resolve` apenas quando uma
referência da planilha é um e-mail. O acesso exige `lead_import` e `lead_operate`.
A resposta mantém a ordem e contém UUID ou `null`, considerando somente membros
ativos da organização escolhida. Nomes homônimos exigem identificação inequívoca,
como ID explícito, e a preparação preserva a referência de organização ao trocar
de sessão ou tenant. O e-mail chega no corpo, fora da URL e dos parâmetros de log.

Validar em homologação com duas organizações sintéticas. Confirmar seletores e
filtros de Pipeline, imóveis, Agenda, grupos, WhatsApp e editores de automação.
Confirmar que a gestão de equipe mantém a busca autorizada e que usuário comum
recebe 403 na visão administrativa. Importar um CSV sintético com um responsável
por nome único, um por ID e um por e-mail. Conferir erro de linha para homônimos e
referências externas ou inativas. Repetir entre duas organizações e verificar
que a troca bloqueia preparação já iniciada no escopo anterior.

Antes de reduzir o retorno do seletor nos artefatos publicados, verificar os
clientes da versão anterior, inclusive abas abertas. O consumidor do novo
resolvedor e a rota precisam estar presentes na mesma janela. Uma reversão
preserva o catálogo mínimo e coloca campos privados apenas sob autorização de
gestão de equipe.

## Evidência no checkout principal

- PostgreSQL 18.6 descartável em memória exercitou os handlers e as consultas
  reais com duas organizações. A opção ativa e o filtro histórico retornaram
  somente os cinco campos, a visão administrativa exigiu `users_manage` e e-mails
  externos ou inativos retornaram `null`. Os testes de vínculo do P03 passaram
  na mesma execução. Oito testes opt-in usam um clone de schema integral e
  permaneceram fora desta execução.
- Go passou em `tenant`, `financial`, `analytics` e nos testes direcionados das
  rotas de gestão e analytics financeiros. O resolvedor rejeitou sessão revogada
  antes de consultar o tenant.
- Foram aprovadas as 11 verificações de contrato OpenAPI, os 32 testes de
  validação de usuários e importação de contatos e quatro verificações Web de ID
  com dados sintéticos. Os dois workflows e os quatro manifests YAML foram lidos
  pelo parser local. O TypeScript passou na verificação focada do schema e do
  consumidor de CSV e na checagem integral sem emissão de arquivos da aplicação.

[OpenAPI](../../packages/contracts/openapi/v1.yaml) · [Matriz de autorização](../security/authorization-matrix-2026-10-09.md)
