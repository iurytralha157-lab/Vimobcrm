# Compatibilidade de release

O preflight do Portainer usa um contrato aprovado da release e evidências
coletadas antes da troca. As duas imagens de API e as duas versões de Web
precisam ser compatíveis com a configuração expandida durante a troca de
réplicas. A bridge usa exatamente a referência da API da mesma versão.

O catálogo mínimo cobre as duas falhas históricas do upload e da automação.
O primeiro acesso ao upload depende das tabelas de intenção e limpeza, de
colunas tipadas e de privilégios de escrita da API. A execução da automação
depende da assinatura `public.claim_automation_events(text,integer)` e de
`EXECUTE` para `service_role`. A autenticação precisa de
`auth.sessions.not_after` do tipo `timestamptz`. O catálogo também verifica dependências
adicionais declaradas para a release.

## Contrato aprovado, versão 1

Registre o seguinte em um JSON fora do checkout.

| Campo | Valor esperado |
| --- | --- |
| `version` | inteiro `1` |
| `target` | `environment`, `projectRef` e `databaseFingerprint` |
| `previous` e `candidate` | objetos com `sha` completo aprovado e `images` contendo `web`, `api` e `bridge`, todos no formato `tag@sha256:<digest>` |
| `database.role` | papel de conexão do runtime Go no destino |
| `database.requiredMigrations` | lista revisada de versões de 14 dígitos que a release exige no ledger ativo |
| `database.cronJobs` | nomes dos jobs que precisam estar ativos no banco, ou lista vazia quando não houver dependência |
| `database.additionalChecks` | lista opcional das dependências adicionais observáveis no catálogo |
| `edge` | mapa por slug com `revision`, `sha256` do artefato e booleano `verifyJWT` esperados |
| `flags` | mapa com valores booleanos efetivos da configuração expandida e compatível |

O mapa Edge deve conter `automation-runner`, `get-worker-config` e
`public-site-ssr`. O mapa de flags deve conter `API_BACKGROUND_WORKERS_ENABLED`,
`AUTOMATION_RUNTIME_WORKER_ENABLED` e `META_WEBHOOK_WORKER_ENABLED`. Acrescente
dependências do fluxo que será ativado. As duas imagens devem aceitar o
artefato Edge e as flags registradas no momento da coexistência.

As dependências adicionais aceitam, por exemplo, estes objetos.

~~~json
[
  {"kind":"table","object":"public.example"},
  {"kind":"column","object":"public.example","argument":"id","expectedType":"uuid"},
  {"kind":"table grant","object":"public.example","argument":"INSERT"},
  {"kind":"routine","object":"public.example_rpc(uuid)"},
  {"kind":"routine grant","object":"public.example_rpc(uuid)","argument":"service_role EXECUTE"},
  {"kind":"routine grant","object":"private.example_rpc(uuid)","argument":"api EXECUTE"}
]
~~~

## Coleta para o destino correto

1. Confira de forma independente o projeto Supabase, o host ou túnel, o banco
   e o papel de execução. Compare com o destino e a stack aprovados.
   Configure a URI de conexão no ambiente de execução com o papel da API.
   O programa lê somente `VIMOB_RELEASE_DATABASE_URL`. A impressão digital
   usa host, porta, banco, login e modo TLS. Ela não contém a senha.
2. Calcule a impressão digital da conexão já confirmada com
   `node scripts/qa/release-database-catalog.mjs --fingerprint`. Registre-a em
   `target.databaseFingerprint` e aprove o contrato antes da coleta. Se usar
   túnel, confira também o destino remoto. O hash identifica o endpoint
   configurado e não autentica por si só o projeto por trás do túnel.
3. Salve o catálogo com o comando abaixo. A leitura roda em uma transação
   `READ ONLY`, confirma o papel e usa timeouts. O JSON identifica cada
   dependência, as versões consultadas do ledger e os jobs ativos relevantes.

~~~powershell
node scripts/qa/release-database-catalog.mjs $approvedContractPath |
  Set-Content -LiteralPath $catalogPath -Encoding utf8NoBOM
~~~

4. Colete o digest das imagens **anteriores** em cada serviço ou réplica do
   Portainer. Para as **candidatas**, use o registro de imagens e o build do
   CI aprovado. Confira também a revisão e o digest do artefato Edge
   efetivamente instalado e suas flags observadas. Use o mesmo método de
   hash para expectativa e observação. A configuração versionada é uma
   referência para a coleta. A revisão observada deve vir do ambiente.
5. Monte o JSON de observações com `version: 1`, `target`, `capturedAt` UTC,
   `images: {previous, candidate}` com os mapas das referências que foram
   observadas, `catalog` com o JSON da etapa 3, `edge` com os artefatos lidos
   e `routable: true` para cada dependência e `flags` com os valores lidos.
   Evidências do catálogo e da infraestrutura vencem após 30 minutos.
6. Execute o [preflight da imagem](../deploy-portainer.md#canary-e-rollback-do-whatsapp)
   imediatamente antes de trocar a stack. Se faltar uma relação, coluna,
   RPC, concessão, versão do ledger, job, digest ou observação, pare. Um
   catálogo compatível com ledger ausente continua em revisão. Siga
   [o fluxo de reconciliação do banco](../../supabase/README.md) antes
   de decidir se uma versão deve constar do ledger.

## Ordem, readback e reversão

1. Reproduza a troca em homologação descartável com as duas versões pinadas.
   Instale primeiro apenas a expansão compatível e confirme que a versão
   anterior continua atendendo. Rode o catálogo após a expansão. Separe
   migrações de limpeza e cutovers que removam contratos.
2. Confirme o digest de cada réplica candidata. Rode
   `release-readonly-smoke.mjs` com `--expected-release-sha`, leia novamente
   os artefatos Edge, as flags e o catálogo, e confira o progresso dos
   workers ativados. Use um upload e uma execução de automação sintéticos
   para verificar o efeito da jornada afetada.
3. Se falhar, interrompa a próxima ativação. Reverta Web, API e bridge para
   o conjunto anterior conhecido se ele aceitar o schema expandido e as
   configurações atuais. Mantenha a expansão durante o rollback. Se a
   reversão precisar reabrir exposição ou retirar um schema ainda em uso,
   prepare uma correção à frente.

## Validação de desenvolvimento

Use `node --test scripts/qa/release-compatibility.test.mjs scripts/qa/release-image-preflight.test.mjs scripts/qa/release-readonly-smoke.test.mjs scripts/tests/release-config-contract.test.mjs`.
O cenário PostgreSQL em memória é habilitado por
`VIMOB_RELEASE_TEST_PGLITE_ROOT`, que aponta para um diretório local com
`@electric-sql/pglite` instalado. Ele verifica uma matriz positiva, altera
a tabela, a coluna e os privilégios e confirma que cada divergência impede a
promoção. O ensaio local usa imagens e observações sintéticas. Os
artefatos publicados, a coexistência real e as jornadas em homologação
precisam de evidência própria.
