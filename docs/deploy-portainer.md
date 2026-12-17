# Deploy de homologacao no Portainer

Este deploy usa duas imagens:

- `vimob-crm-web`: Next.js em modo `standalone`, porta `3000`.
- `vimob-crm-api`: API Go, porta `8081`.

## Repositorio

- GitHub: `https://github.com/iurytralha157-lab/Vimobcrm`
- Stack recomendada no Portainer Swarm: `deploy/portainer-stack.yml`
- Stack alternativa apenas para Docker Compose standalone: `deploy/portainer-stack.build.yml`

## Fluxo recomendado

1. Configurar as variaveis do GitHub Actions.
2. Fazer push na branch `main`.
3. O GitHub Actions publica imagens no GitHub Container Registry.
4. Criar uma Stack no Portainer usando `deploy/portainer-stack.yml`.
5. Apontar os dominios no proxy/reverse proxy.

Se a tela do Portainer mostrar que o deploy usa `docker stack deploy`, voce esta em Swarm. Nesse caso, use `deploy/portainer-stack.yml`, porque Swarm espera imagens prontas e nao faz build a partir do Compose.

Se quiser testar sem GHCR, use um ambiente Docker Compose standalone apontando para `deploy/portainer-stack.build.yml`. Essa opcao faz o build das imagens no servidor, entao o primeiro deploy demora mais e precisa de mais CPU/RAM.

## Variaveis do GitHub Actions

Em `Settings > Secrets and variables > Actions > Variables`:

```env
VIMOB_NEXT_PUBLIC_SUPABASE_URL=https://seu-projeto.supabase.co
VIMOB_NEXT_PUBLIC_SUPABASE_ANON_KEY=sua-chave-publica
VIMOB_NEXT_PUBLIC_API_URL=https://api.vimobcrm.com.br
VIMOB_NEXT_PUBLIC_SITE_URL=https://app.vimobcrm.com.br
```

Essas variaveis entram no build do Next.js. O workflow nao possui fallback para
o projeto Supabase: se `VIMOB_NEXT_PUBLIC_SUPABASE_URL` ou
`VIMOB_NEXT_PUBLIC_SUPABASE_ANON_KEY` estiver ausente, o build falha antes de
publicar imagens. Se trocar a URL da API ou o dominio publico depois, gere uma
nova imagem web.

Para Web Push, reuse o par VAPID atual sempre que possivel. A API valida se `WEB_PUSH_VAPID_PUBLIC_KEY` e `WEB_PUSH_VAPID_PRIVATE_KEY` pertencem ao mesmo par antes de iniciar e entrega somente a chave publica ao navegador em `/v1/public/push-config`. Assim, a chave VAPID nao fica congelada no build web e a chave privada continua somente no Portainer/segredos da API.

## Variaveis da Stack no Portainer

Configure na Stack, sem commitar valores reais:

```env
VIMOB_WEB_IMAGE=ghcr.io/iurytralha157-lab/vimob-crm-web:<github.sha>
VIMOB_API_IMAGE=ghcr.io/iurytralha157-lab/vimob-crm-api:<github.sha>

# Usado somente pela stack build standalone e preso ao loopback do host.
WEB_PORT=3000
# Usado somente pela stack build standalone e preso ao loopback do host.
API_PUBLIC_PORT=8081
TRAEFIK_NETWORK=public
TRAEFIK_HTTPS_ENTRYPOINT=websecure
TRAEFIK_CERT_RESOLVER=letsencrypt
VIMOB_WEB_DOMAIN=app.vimobcrm.com.br
VIMOB_API_DOMAIN=api.vimobcrm.com.br

NEXT_PUBLIC_SUPABASE_URL=https://seu-projeto.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sua-chave-publica
NEXT_PUBLIC_VIMOB_API_URL=https://api.vimobcrm.com.br
NEXT_PUBLIC_SITE_URL=https://app.vimobcrm.com.br
APP_PUBLIC_URL=https://app.vimobcrm.com.br
VIMOB_INTERNAL_API_URL=http://api:8081

API_CORS_ALLOWED_ORIGINS=https://app.vimobcrm.com.br
API_TRUSTED_PROXY_CIDRS=10.23.0.0/24,10.24.0.0/24
AUTOMATION_RUNTIME_WORKER_ENABLED=true
STAGE_INACTIVITY_WORKER_ENABLED=false
STAGE_MOVEMENT_WORKER_ENABLED=true
POOL_CHECK_WORKER_ENABLED=false
POOL_CHECK_WORKER_INTERVAL=1m
POOL_CHECK_WORKER_SINCE=
CHAVES_NA_MAO_INTEGRATION_ENABLED=false
AUTOMATION_COMMAND_TOKEN=
PROPERTY_DEVELOPMENT_RESERVATION_WORKER_ENABLED=true
PROPERTY_PUBLICATION_WORKER_ENABLED=true
SUPABASE_PROJECT_URL=https://seu-projeto.supabase.co
SUPABASE_JWKS_URL=https://seu-projeto.supabase.co/auth/v1/.well-known/jwks.json
SUPABASE_JWT_ISSUER=https://seu-projeto.supabase.co/auth/v1
SUPABASE_JWT_AUDIENCE=authenticated
SUPABASE_SERVICE_ROLE_KEY=sua-chave-server-side
SUPABASE_SECRET_KEY=sua-chave-secreta-server-side
BILLING_EDGE_CLIENT_IP_SIGNING_SECRET=segredo-hmac-exclusivo-com-no-minimo-32-caracteres
DATABASE_URL=postgresql://...
DATABASE_MAX_CONNS=8
DATABASE_MIN_CONNS=0
DATABASE_MAX_CONN_IDLE_TIME=2m

RESEND_API_KEY=
PUBLIC_SIGNUP_RECOVERY_SECRET=
RESEND_FROM_EMAIL=Vimob CRM <naoresponde@vimobcrm.com.br>
RESEND_REPLY_TO=contato@vimobcrm.com.br
RESEND_WEBHOOK_SECRET=
EMAIL_ASSET_BASE_URL=https://vimobcrm.com.br
EMAIL_INTERNAL_SECRET=
SUPPORT_EMAIL=contato@vimobcrm.com.br

WEB_PUSH_VAPID_PUBLIC_KEY=chave-publica-vapid
WEB_PUSH_VAPID_PRIVATE_KEY=chave-privada-vapid
WEB_PUSH_VAPID_SUBJECT=mailto:contato@vimobcrm.com.br

FCM_PROJECT_ID=id-do-projeto-firebase
FCM_SERVICE_ACCOUNT_JSON=json-da-service-account-compactado-ou-base64
FCM_SERVICE_ACCOUNT_FILE=

ASAAS_API_KEY=
ASAAS_BASE_URL=https://api.asaas.com/v3
ASAAS_RECONCILIATION_ENABLED=true
ASAAS_BILLING_SPLIT_WORKERS_ENABLED=false

EVOLUTION_GO_API_URL=https://seu-evolution-go
EVOLUTION_GO_API_KEY=sua-chave-evolution-go
EVOLUTION_GO_IMAGE_DIGEST=sha256:<digest-real-de-64-hex>
EVOLUTION_GO_WEBHOOK_URL=https://seu-projeto.supabase.co/functions/v1/evolution-go-webhook
EVOLUTION_GO_BACKEND_WEBHOOK_URL=https://api.vimobcrm.com.br/v1/whatsapp/webhook/evolution-go
WHATSAPP_WEBHOOK_PROCESSOR_MODE=native
WHATSAPP_WEBHOOK_ROLLOUT_SESSION_IDS=*
WHATSAPP_OUTBOX_WORKER_INTERVAL=1s
WHATSAPP_OUTBOX_WORKER_BATCH=10
WHATSAPP_OUTBOX_WORKER_CONCURRENCY=4
WHATSAPP_WEBHOOK_WORKER_INTERVAL=1s
WHATSAPP_WEBHOOK_WORKER_BATCH=10
WHATSAPP_WEBHOOK_WORKER_CONCURRENCY=4
WHATSAPP_MEDIA_WORKER_ENABLED=false
WHATSAPP_MEDIA_WORKER_INTERVAL=2s
WHATSAPP_MEDIA_WORKER_LEASE=5m
WHATSAPP_SESSION_SUPERVISOR_INTERVAL=1m
WHATSAPP_SESSION_SUPERVISOR_BATCH=10
WHATSAPP_SESSION_SUPERVISOR_RECOVERY_SESSION_IDS=

META_APP_ID=id-do-app-meta
META_APP_SECRET=segredo-do-app-meta
META_WEBHOOK_VERIFY_TOKEN=token-igual-ao-configurado-no-meta-webhooks
META_GRAPH_VERSION=v25.0
META_GRAPH_BASE_URL=https://graph.facebook.com
META_OAUTH_CALLBACK_URL=https://api.vimobcrm.com.br/v1/public/integrations/meta/oauth/callback
META_OAUTH_ALLOWED_ORIGINS=https://app.vimobcrm.com.br
META_WEBHOOK_WORKER_ENABLED=true
```

`API_TRUSTED_PROXY_CIDRS` e obrigatoria em producao e deve listar os CIDRs
exatos das redes pelas quais o `web` e o Traefik alcancam a API.
Os valores acima sao apenas exemplo: descubra os subnets reais com
`docker network inspect <rede>`, incluindo a rede interna da stack e a rede
`${TRAEFIK_NETWORK}`. Nunca use `0.0.0.0/0`, `::/0` nem uma faixa publica que
nao seja publicada oficialmente pelo provedor do proxy externo. A API
so considera `X-Forwarded-For` quando o peer TCP pertence a essa lista, percorre
a cadeia da direita para a esquerda e ignora prefixos injetados pelo cliente;
uma chamada direta fora dessas redes e limitada pelo endereco TCP real.

O proxy de borda deve sobrescrever ou anexar o IP TCP observado ao fim de
`X-Forwarded-For`. Caso exista outro balanceador antes do Traefik, inclua apenas
o CIDR real desse balanceador na configuracao de `forwardedHeaders.trustedIPs`
do entrypoint do Traefik e na lista da API quando ele aparecer na cadeia.

`BILLING_EDGE_CLIENT_IP_SIGNING_SECRET` e obrigatorio no servico da API e deve
ser exatamente o mesmo segredo configurado na Edge Function
`asaas-create-charge` via `supabase secrets set`. Ele autentica, com HMAC, o IP
ja validado pela API; nunca o reutilize como API key. Se o IP publico nao puder
ser validado ou esse segredo estiver ausente, a API responde `503` e nao chama
a Edge Function, evitando que todas as tentativas caiam no IP compartilhado do
servidor.

Ative `ASAAS_BILLING_SPLIT_WORKERS_ENABLED` somente após medir as três
trilhas com a flag desligada e validar o isolamento dos workers com um
provedor simulado. Consulte o [runbook de cobrança Asaas](runbooks/asaas-billing-workers.md).

Na stack Swarm, os servicos `web` e `api` nao publicam portas no host: o unico
ingresso e o Traefik pela rede overlay. A stack build standalone prende
`WEB_PORT` e `API_PUBLIC_PORT` em `127.0.0.1`; use um proxy local corretamente
configurado ou um tunel SSH para testa-la. Nao exponha essas portas diretamente
na internet, pois o runtime Web do Next.js nao informa ao Route Handler qual
foi o peer TCP que enviou os headers e o ingress routing mesh do Docker pode
ocultar o peer TCP original da API.

OAuth e sincronização da Meta rodam exclusivamente na API Go. Configure no
aplicativo da Meta o callback exato
`https://api.vimobcrm.com.br/v1/public/integrations/meta/oauth/callback`. Mantenha
`META_APP_ID`, `META_APP_SECRET`, `META_OAUTH_CALLBACK_URL`, `META_OAUTH_ALLOWED_ORIGINS` e
`APP_PUBLIC_URL` apenas nas variáveis do serviço `vimob-crm-api`; nenhuma delas
deve ser exposta como `NEXT_PUBLIC_*` ou configurada no frontend.

O webhook da Meta também deve apontar exclusivamente para
`https://api.vimobcrm.com.br/v1/public/integrations/meta/webhook`. Depois de
validar OAuth, lead, Messenger e Instagram nessa rota, remova do projeto
Supabase as funções legadas `meta-oauth`, `instagram-oauth`,
`meta-campaign-insights`, `meta-messenger-proxy`, `meta-webhook`,
`meta-token-healthcheck` e `meta-webhook-replay`; mantê-las ativas cria um
segundo backend e invalida o contrato de segurança desta integração.

A sincronização manual tem deadline interno de 135 segundos. A API amplia o
deadline somente dessa resposta; se houver proxy ou load balancer adicional
além do Traefik do stack, configure o timeout upstream para pelo menos 150
segundos.

`FCM_SERVICE_ACCOUNT_JSON` habilita notificacoes push nativas pelo Firebase Cloud Messaging HTTP v1. Use o JSON da service account como segredo compactado em uma linha ou base64. `FCM_PROJECT_ID` pode ficar vazio se o JSON tiver `project_id`. `FCM_SERVICE_ACCOUNT_FILE` e alternativa para ambientes que montam o arquivo como secret.

`STAGE_INACTIVITY_WORKER_ENABLED` controla o processamento das regras de
inatividade da etapa na API. O padrão é `false`. Antes do corte, confira o valor
efetivo em cada réplica. Para preservar o worker ativo na produção atual,
defina `STAGE_INACTIVITY_WORKER_ENABLED=true` no Portainer e confirme o mesmo
valor nas novas réplicas. O processamento também exige os workers gerais da
API habilitados.

Para habilitar as ações de mover e distribuir leads por automação, configure o
mesmo segredo exclusivo `AUTOMATION_COMMAND_TOKEN` na API Go e no runtime Edge
do Supabase. Configure `AUTOMATION_COMMAND_API_URL` no Edge com a origem HTTPS
da API correspondente, sem caminho, parâmetros ou credenciais. O segredo fica
restrito ao servidor. Com o valor vazio, os comandos internos da API devolvem
`503`. Valide a autenticação do par antes de ativar fluxos com essas ações.

`RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` e `SUPABASE_SECRET_KEY` sao
obrigatorios em producao. `SUPABASE_SECRET_KEY` e injetada somente no runtime
server-side dos servicos web/API e nunca deve receber o prefixo `NEXT_PUBLIC_`.
No Resend, crie o webhook apontando para
`https://app.vimobcrm.com.br/api/email/webhook`, habilite os eventos de entrega
e falha usados no monitoramento e copie o signing secret para
`RESEND_WEBHOOK_SECRET`. As stacks recusam o deploy se qualquer um desses
segredos estiver vazio, evitando subir um fluxo que envia e-mails sem registrar
entrega, bounce ou complaint. Depois do deploy, execute um cadastro controlado,
confirme o e-mail e valide que o envio e o evento assinado apareceram em
`public.email_logs`; uma resposta `503` nesse endpoint significa configuracao
incompleta e bloqueia a liberacao do fluxo.

`EVOLUTION_GO_API_URL` e `EVOLUTION_GO_API_KEY` fazem a API Go criar instancias, consultar QR Code, status e enviar mensagens diretamente no Evo Go. `EVOLUTION_GO_IMAGE_DIGEST` e evidencia obrigatoria para o go-live: copie o digest real da imagem implantada no formato `sha256:<64 hex>`; nao use tag, `latest` nem valor inventado. A API valida o formato e expoe o digest no health operacional. `EVOLUTION_GO_BACKEND_WEBHOOK_URL` e obrigatoria quando a Evolution esta habilitada e deve apontar para `/v1/whatsapp/webhook/evolution-go` da API Go. Ela e o callback de **todas** as sessoes e pode conter somente `session_id` e `instance_id`; nunca inclua `token`, `apikey` ou `webhook_token`. `EVOLUTION_GO_WEBHOOK_URL` e apenas o receptor interno da Edge Function: quando o processador esta em `edge`/fallback, a API o chama com `x-webhook-token` no header.

O valor de `DATABASE_MAX_CONNS` e **por replica**. O padrao operacional e 8 conexoes por replica, coerente com os stacks versionados. Antes de replicar a API, reserve folga para PostgREST, Auth, Realtime, operacoes e workers: `replicas da API × DATABASE_MAX_CONNS + demais consumidores` deve permanecer abaixo do orcamento do projeto Supabase. Em um pool de sessao com limite 20, nao configure uma unica replica com 20 conexoes: use no maximo 8 e mantenha as demais sessoes livres para os outros consumidores. Nao compense pressao aumentando o pool sem medir a capacidade; reduza concorrencia, use o pooler adequado e aumente replicas somente com uma medicao de capacidade. Controle a pressao dos workers de WhatsApp pelas variaveis `WHATSAPP_*_WORKER_INTERVAL`, `WHATSAPP_*_WORKER_BATCH` e `WHATSAPP_WEBHOOK_WORKER_CONCURRENCY`. A concorrencia do webhook (padrao 4, maximo 16) pode ocorrer entre sessoes e entre rotas independentes da mesma sessao; a ordem da mesma rota e a barreira `__session__` sao preservadas. O contrato de claim esta em [whatsapp-inbox.md](runbooks/whatsapp-inbox.md).

`WHATSAPP_WEBHOOK_ROLLOUT_SESSION_IDS` controla o processador nativo, as configuracoes avancadas e qualquer reconciliacao do callback que o supervisor faria no provider. Criacao e recriacao usam o ingresso seguro da API; uma sessao existente nao sofre mutacao de configuracao pelo supervisor fora da allowlist. Com a lista vazia e modo `edge`, a Evolution chama a API, a API grava a fila duravel e o worker encaminha o evento para a Edge usando header. Uma lista de UUIDs libera `native_fallback`/`native` apenas para aquelas sessoes; `*` libera o processador nativo para todas.

Antes de publicar uma API que grave `processing_lane`, execute, com cliente em autocommit, `supabase/cutovers/20260909_prepare_whatsapp_webhook_fair_claim_indexes.sql`; em seguida registre/aplique `20260909152547_optimize_whatsapp_webhook_fair_claim.sql` e somente depois troque a imagem da API. A API nova devolve `503` no ingresso e nao inicia o worker enquanto as colunas e os dois indices de claim nao estiverem prontos e validos. Linhas anteriores ao corte permanecem em `backlog`, sem backfill nem exclusao. O claim, as dependencias, o retry e a capacidade das lanes estao descritos em [whatsapp-inbox.md](runbooks/whatsapp-inbox.md).

O preparo inicial da outbox exige os indices de `supabase/cutovers/20260909_prepare_whatsapp_outbox_fast_lane_indexes.sql` e a migration `20260909164702_optimize_whatsapp_outbox_fast_lane.sql`. No release atual, cada lane reivindica mensagens prontas independentemente de mensagens anteriores ainda pendentes, em retry ou em processamento; texto e midia podem ser enviados em paralelo e a ordem em que chegam ao cliente e eventual. Para a fila de midia, aposente primeiro o `media-worker` Edge, confirme zero jobs em `processing`, execute `supabase/cutovers/20260909_prepare_whatsapp_media_queue.sql` e aplique `20260904225214_harden_whatsapp_media_queue.sql`. Em uma fila populada, execute depois `supabase/cutovers/20260912_scale_whatsapp_media_queue.sql` em autocommit e aplique `20260912152432_scale_whatsapp_media_queue_safely.sql`. Estas instrucoes de preparo pertencem ao corte inicial dessas filas; nao reaplique migrations ja registradas durante uma atualizacao comum. Em uma troca de algoritmo da outbox, confirme compatibilidade antes de deixar workers de duas versoes processarem ao mesmo tempo.

`WHATSAPP_SESSION_SUPERVISOR_RECOVERY_SESSION_IDS` controla mutacoes de reconexao no provider. Vazio desativa a reconexao automatica e mantem a sincronizacao de status em segundo plano; a manutencao ja existente de webhook/configuracao em sessoes conectadas continua independente. Comece com um UUID canario e monitore o PostgreSQL do Evolution Go; o supervisor aplica espera progressiva e abre o circuito depois de tres falhas. Nao use `*` enquanto a imagem implantada do Evolution Go nao tiver a correcao de ciclo de vida dos pools de reconnect validada.

Mantenha `WHATSAPP_SESSION_SUPERVISOR_BATCH=10` no canario. O fallback interno do binario e 50 quando a variavel nao existe; depois do soak e do teste de capacidade, aumente explicitamente para 50 e, se necessario, no maximo 100 por ciclo. Aproximadamente 200 sessoes sao cobertas ao longo de ciclos sucessivos; `200` nao e um batch valido. O batch amplia cobertura de leitura; nao amplia a allowlist de mutacao.

`WHATSAPP_MEDIA_WORKER_ENABLED` ativa a fila duravel de download sob demanda e fica desligado por padrao. Habilite-o somente depois de aposentar o worker Edge e aplicar `20260904225214_harden_whatsapp_media_queue.sql` seguido de `20260912152432_scale_whatsapp_media_queue_safely.sql`. O worker aceita tanto `*` quanto uma allowlist canario em `WHATSAPP_WEBHOOK_ROLLOUT_SESSION_IDS`; o claim no banco impede que ele saia desse escopo. `WHATSAPP_MEDIA_WORKER_CONCURRENCY` controla slots globais entre replicas (padrao 4, maximo 16), com no maximo um download ativo por sessao. O advisory lock protege apenas a atribuicao curta do slot; nenhuma chamada HTTP segura transacao ou lock. `WHATSAPP_MEDIA_WORKER_INTERVAL` controla o polling e `WHATSAPP_MEDIA_WORKER_LEASE` recupera jobs abandonados. Mantenha `WEBHOOK_FILES=false` no Evolution Go para que videos e anexos sejam materializados somente pela fila cercada.

O enriquecimento de avatar do lead nao exige uma variavel nova no Portainer. Aplique `20260920170647_add_durable_whatsapp_lead_avatar_enrichment.sql` **antes** da imagem de API que inicia o worker e mantenha `API_BACKGROUND_WORKERS_ENABLED=true`. A fila e backend-only e usa a mesma conexao PostgreSQL owner que os demais workers privados; nao conceda acesso a `service_role`, `authenticated` ou `anon`. O primeiro contato direto elegivel cria um job, uma segunda mensagem distinta libera a ultima tentativa e contatos posteriores nao voltam a consultar o provider. A chamada `/user/avatar` e o download ocorrem fora da transacao da mensagem, com uma tentativa ativa por sessao; grupos, newsletters e eventos sem binding ativo ficam fora. O orcamento fixo dessa lane e 90 segundos para `/user/avatar`, 150 segundos para processamento e 180 segundos de lease. Isso cobre o handler de 80 segundos do Evolution Go (incluindo o `sendIQ` de ate 75 segundos), mais download, upload, reconciliacao no Storage e finalizacao; nao reduza esses valores de forma independente. Cada replica da API mantem uma unica lane global serial e isolada para avatar; no pior caso do budget completo, espere cerca de 24 jobs por hora por replica, sem consumir concorrencia do webhook ou da outbox. Essa serializacao global evita ampliar pressao no provider nesta entrega; qualquer paralelismo futuro deve ser limitado entre sessoes e preservar uma unica tentativa ativa por sessao. A imagem e copiada para `whatsapp-media` privado e o banco guarda somente o object path; os endpoints autenticados entregam URL assinada com validade maxima de uma hora e nunca reutilizada quando restam menos de 15 minutos. Nao execute backfill em massa: os registros legados com URL externa sao reparados naturalmente no proximo contato.

No canario, acompanhe apenas agregados e nunca imprima JID, telefone, URL assinada ou token:

```sql
select status, attempts, count(*)
from private.whatsapp_avatar_jobs
group by status, attempts
order by status, attempts;

select count(*) as leads_with_durable_whatsapp_avatar
from public.leads
where whatsapp_avatar_storage_path is not null;
```

Antes de ampliar o rollout, confirme que `attempts` nunca passa de 2, que jobs nao ficam em `processing` alem da lease e que o card recebe uma URL assinada depois do evento `lead.whatsapp_avatar_updated`. O rollback da imagem pode deixar jobs `pending`/`awaiting_next_contact` no banco sem perder mensagens; nao remova a migration nem torne o bucket publico.

`DATABASE_URL` deve usar a conexao direta ou o pooler Supabase em modo sessao (porta 5432). Nao use o pooler transacional (porta 6543): a serializacao do lifecycle do WhatsApp e do sync de Marketing depende de advisory locks de sessao mantidos entre as consultas da operacao.

## Notificações de WhatsApp

O worker Go consome `private.notification_deliveries` e envia os avisos ao
Evolution. O manifesto de release exige que `notification-evolution-failover`
permaneça aposentada. A configuração `standard_failover.enabled` também precisa
estar desativada. Uma instalação que ainda tenha o gatilho antigo pode marcar
avisos novos como `processing` e gravar uma referência de remetente obsoleta
mesmo com a função Edge aposentada.

Antes de publicar, reverter ou liberar tráfego após restaurar o banco, rode a
consulta abaixo no banco de destino. Só avance com `pronto_para_enviar = true`.
A consulta devolve apenas um booleano e não lê credenciais para a saída.

```sql
select count(*) = 1
  and coalesce(bool_and(
    value #> '{notification_dispatch,whatsapp,enabled}' = 'true'::jsonb
    and coalesce(
      value #> '{notification_dispatch,whatsapp,standard_failover,enabled}',
      'false'::jsonb
    ) = 'false'::jsonb
  ), false) as pronto_para_enviar
from public.system_settings
where key = 'notifications';
```

Depois da publicação, confirme que um aviso real de novo lead entra na fila e
é aceito pelo Evolution. Use um único aviso de teste para um usuário interno
autorizado e confirme que ele chega ao aparelho. Registre separadamente se o
CRM recebeu a confirmação automática de entrega. Se faltar esse registro,
investigue o recibo do mesmo envio pelo ID do provedor antes de decidir sobre
qualquer reenvio.

## Canary e rollback do WhatsApp

Nunca use `latest` no canario. Antes do deploy, registre os dois tags atualmente executados e fixe `VIMOB_API_IMAGE` e `VIMOB_WEB_IMAGE` no mesmo tag imutavel `${github.sha}` publicado pelo workflow. Guarde os tags anteriores como par de rollback; nao misture uma API nova com um web antigo sem uma validacao especifica dessa combinacao.

Antes de editar a stack, rode o preflight **no checkout canônico** `D:\Vimob\workspaces\vimob-crm` no PowerShell. Prepare o contrato aprovado e as observações no [runbook de compatibilidade](runbooks/release-compatibility.md). Use o SHA aprovado pelo CI e as referências com digest. A bridge deve usar a referência da API.

```powershell
$approvedContractPath = 'D:\Vimob\outputs\release\approved-contract.json'
$observationsPath = 'D:\Vimob\outputs\release\observations.json'
$approved = Get-Content -Raw -LiteralPath $approvedContractPath | ConvertFrom-Json
node scripts/qa/release-image-preflight.mjs `
  --expected-sha $approved.candidate.sha `
  --web-image $approved.candidate.images.web `
  --api-image $approved.candidate.images.api `
  --bridge-image $approved.candidate.images.bridge `
  --environment '<ambiente aprovado>' `
  --release-contract $approvedContractPath `
  --release-observations $observationsPath
```

O comando valida a evidência de imagens, catálogo PostgreSQL, ledger, Edge e
flags antes de consultar `origin/main` com `git ls-remote`. Exige checkout
canônico limpo e o mesmo SHA no HEAD, em `origin/main` e nas imagens
candidatas. Colete os digests e as demais observações nas respectivas
origens. Depois da troca, confira cada réplica e o efeito do canário da jornada.

Para esta atualizacao de compartilhamento, envio e selecao da inbox, preserve explicitamente os valores em uso em producao: `WHATSAPP_WEBHOOK_PROCESSOR_MODE=native` e `WHATSAPP_WEBHOOK_ROLLOUT_SESSION_IDS=*`. O canario funcional usa uma sessao de teste nesse modo existente; trocar para `native_fallback`, `edge` ou uma lista de um UUID alteraria o processamento das demais sessoes. O callback permanece na API.

Se for necessario reverter esta atualizacao:

1. Registre as imagens Web, API e webhook bridge anteriores com tag e digest; confira que a API anterior conhece a inbox e a outbox duraveis e o callback sem credenciais na URL. A migration aditiva de compartilhamento permanece no banco.
2. Antes de trocar a API, verifique se existe outbox `pending`, `retry` ou `processing` de envios com `session_access_grant_id`. A API anterior nao aplica a nova trava de revogacao; se houver trabalho compartilhado pendente, pare a reversao da API e corrija para frente ou conclua a situacao com um plano especifico. Nao reenvie nem descarte mensagens para forcar a reversao.
3. Troque Web, API e webhook bridge pelo mesmo par de imagens anterior compativel. Preserve `WHATSAPP_WEBHOOK_PROCESSOR_MODE=native` e `WHATSAPP_WEBHOOK_ROLLOUT_SESSION_IDS=*`; nao use `edge` como fallback generico.
4. Confirme a imagem em cada replica, `/readyz`, envio, recebimento e historico com a sessao de teste. Se o banco ou a fila nao estiverem compativeis com a API anterior, pare e prepare uma correcao na versao nova em vez de forcar o rollback.

Durante a atualizacao, mantenha a acao de falha do Swarm em `pause` e verifique as duas replicas da API antes de liberar novos compartilhamentos. A stack usa `start-first`, uma replica por vez, com monitor de oito minutos; por alguns instantes podem existir versoes diferentes da API, por isso a migration deve entrar primeiro e nenhuma concessao nova deve ser feita antes de ambas estarem na mesma imagem.

Consulta de leitura para a trava do passo 2 (zero e necessario, mas nao prova sozinho que a reversao e segura):

```sql
select status, count(*) as shared_outbox_items
from public.whatsapp_outbox
where status in ('pending', 'retry', 'processing')
  and nullif(payload->>'session_access_grant_id', '') is not null
group by status
order by status;
```

```sql
select id, instance_name, status
from public.whatsapp_sessions
where provider = 'evolution_go'
  and coalesce(advanced_settings->>'webhook_url', '') ~* '([?&])(webhook_token|apikey|token)=';

select 'inbox' as queue, status, count(*)
from public.whatsapp_webhook_inbox
where status in ('pending', 'retry', 'processing')
group by status
union all
select 'outbox', status, count(*)
from public.whatsapp_outbox
where status in ('pending', 'retry', 'processing')
group by status;
```

Se a primeira consulta retornar uma sessao, o corte de seguranca ainda nao terminou: confira a conectividade com a Evolution Go e os logs do supervisor. Se a segunda retornar trabalho pendente, nao troque a imagem da API ate a drenagem. Nunca imprima a URL completa de um webhook legado.

### Corte definitivo das credenciais em URL

Antes de um novo piloto de credenciais por sessão, registre a linha de base de
época, idade da fila, barreiras, execução Edge e resultados duráveis com a
[observação do P14](runbooks/whatsapp-inbox.md#observação-por-sessão-e-preparo-para-rotação--p14--01122026).
O piloto de armazenamento protegido depende de compatibilidade entre Go, Edge
e provedor. Preserve as URLs tokenless, os recibos e a referência anterior
válida durante a janela que for comprovada no canário sintético. Mantenha voz,
mídia e a recuperação histórica em seus gates próprios.

Este corte deve ser executado uma unica vez e nesta ordem. Nao aplique a migration antes da convergencia das sessoes: ela possui uma trava proposital e falhara enquanto existir callback ativo fora do backend tokenless.

1. Suba a nova imagem da API no Portainer com `EVOLUTION_GO_BACKEND_WEBHOOK_URL=https://api.vimobcrm.com.br/v1/whatsapp/webhook/evolution-go`. Ainda nao publique a versao endurecida da Edge Function e nao aplique a migration.
2. Confirme `/readyz` e acompanhe o supervisor ate a consulta de URLs com segredo retornar zero. O ingresso da API autentica o token da instancia em memoria, remove campos de credencial do payload antes de gravar a inbox e encaminha para a Edge com `x-webhook-token`.
3. Confirme que inbox e outbox nao possuem itens parados e valide recebimento em pelo menos uma sessao conectada e uma desconectada/reconectada.
4. Aplique manualmente `supabase/cutovers/20260719015030_complete_whatsapp_webhook_token_cutover.sql`. Ela rotaciona os tokens de webhook, remove campos de autenticacao dos payloads historicos da inbox, remove o marcador legado e instala constraints que impedem novas credenciais tanto nas URLs armazenadas quanto no payload duravel. O arquivo fica fora de `supabase/migrations` para nunca entrar em um `db push` comum.
5. Publique `supabase/functions/evolution-go-webhook`. A funcao endurecida rejeita `token`, `apikey` e `webhook_token` na query em qualquer metodo; o worker interno continua autenticando pelo header.
6. Repita as consultas de URL e filas, verifique os logs sem imprimir query strings e execute o teste funcional de envio, recebimento, historico, QR Code e reconexao.

Se qualquer passo falhar, pare antes do seguinte. O rollback seguro mantem a nova API e o callback tokenless; nunca restaure uma imagem que volte a gravar segredo na URL.

A imagem da API usa `/healthz` para liveness, com cinco minutos de tolerância
na inicialização. Nas stacks Swarm, o Traefik consulta `/readyz` em cada
backend da API a cada 15 segundos, com timeout de 12 segundos. A API
responde 503 se estiver drenando ou se o Postgres estiver indisponível.
Uma fila atrasada continua sendo visível nos indicadores funcionais.
O healthcheck da imagem mantém a checagem de processo e o Swarm usa
essa checagem durante `start-first`.

Antes de ativar as labels, confirme em homologação que o Traefik enxerga
cada tarefa da API em vez de um único VIP do Swarm. Chamadas diretas ao
endereço interno da API seguem o balanceamento desse endereço. Teste
uma réplica que perde o banco e confirme que o tráfego no Traefik segue
somente para a réplica pronta. Exija também uma passagem do smoke HTTP e
o [controle de progresso por fila](runbooks/phase52-operations-checks.md#saúde-de-tráfego-e-progresso-de-filas).

Na parada, a API dá até 10 segundos às requisições HTTP e usa até 120
segundos para os workers acompanhados e o fechamento do pool. O orçamento
fica abaixo dos 140 segundos de `stop_grace_period` das stacks. Confirme
o valor efetivo do serviço ao atualizar.

Antes de atualizar para a entrega ordenada do SSE, aplique a migration
`20261123043951_serialize_realtime_event_cursor_allocation.sql` pelo fluxo
de banco da release. Ela serializa a alocação dos IDs de todos os gravadores
do log até o commit. Acompanhe a espera por lock e o atraso do realtime
durante o rollout. A migration também aceita os gravadores da imagem
anterior e pode ficar instalada durante um rollback de imagem. A entrega
ordenada passa a valer na conexão depois que a réplica que a atende recebe
a nova API.

Os movimentos manuais e as edições de etapa ou funil gravam o aviso de
tempo real na mesma transação. Se outro produtor estiver com o lock do
cursor, a transação libera os locks do lead antes de tentar novamente.
Depois das tentativas internas, `lead_realtime_busy` indica que a tentativa
foi revertida e pode ser repetida com a mesma revisão observada.

O ingresso da Meta confirma a gravação do recibo e sinaliza o worker local.
Mantenha `API_BACKGROUND_WORKERS_ENABLED=true` e
`META_WEBHOOK_WORKER_ENABLED=true` nas réplicas que consomem a fila.
Durante a troca de versões, acompanhe recibos pendentes e sua idade. A
proteção contra conclusões antigas entra em vigor após a saída dos
processos da versão anterior.

Em webhooks de saída, o aviso `outgoing webhooks require delivery reconciliation`
indica que uma última tentativa expirou sem resultado persistido. O worker
encerra a reserva com `last_error = 'delivery_outcome_unknown'`. Para investigar,
use o identificador durável da entrega (`X-Vimob-Delivery`) e a chave de
idempotência para conferir o recebimento com o destino. Um 2xx pode ter chegado
antes da interrupção da API. Resolva o resultado com evidência do destino antes
de decidir por um reenvio.

No Portainer:

1. `Stacks` -> `Add stack`.
2. Escolher `Repository`.
3. Repository URL: `https://github.com/iurytralha157-lab/Vimobcrm`.
4. Branch: `main`.
5. Compose path:
   - Portainer Swarm: `deploy/portainer-stack.yml`;
   - Docker Compose standalone: `deploy/portainer-stack.build.yml`.
6. Colar as variaveis acima em `Environment variables`.
7. Deploy.

Se `WEB_PUSH_VAPID_PUBLIC_KEY` ou `WEB_PUSH_VAPID_PRIVATE_KEY` estiverem ausentes, malformadas ou nao pertencerem ao mesmo par, a API falha ao iniciar em vez de subir com push quebrado. Se a chave privada antiga tiver sido perdida, gere um novo par, configure as duas chaves correspondentes na API/stack e publique a nova API; nao e necessario reconstruir a imagem web somente por causa da rotacao VAPID. Usuarios com subscriptions antigas sao reinscritos automaticamente quando abrirem o app novamente. Para push nativo do app, configure `FCM_SERVICE_ACCOUNT_JSON` ou `FCM_SERVICE_ACCOUNT_FILE`; `FCM_SERVER_KEY` e legado e nao deve ser usado em deploy novo.

## Dominios

No DNS/proxy:

- `app.vimobcrm.com.br` -> Traefik -> servico `web`, porta interna `3000`.
- `api.vimobcrm.com.br` -> Traefik -> servico `api`, porta interna `8081`.
- `vimobcrm.com.br` e `www.vimobcrm.com.br` podem apontar para o app ou para o site institucional, conforme decisao de DNS.

No Supabase Auth:

- Site URL: `https://app.vimobcrm.com.br`
- Redirect URLs: `https://app.vimobcrm.com.br/**`

## Usar Supabase antigo como producao oficial

Para usar o Supabase antigo como banco oficial do Vimob novo, configure todas as variaveis de Supabase com os dados do projeto antigo:

```env
NEXT_PUBLIC_SUPABASE_URL=https://projeto-antigo.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=chave-publica-do-projeto-antigo
SUPABASE_PROJECT_URL=https://projeto-antigo.supabase.co
SUPABASE_JWKS_URL=https://projeto-antigo.supabase.co/auth/v1/.well-known/jwks.json
SUPABASE_JWT_ISSUER=https://projeto-antigo.supabase.co/auth/v1
SUPABASE_SERVICE_ROLE_KEY=service-role-do-projeto-antigo
DATABASE_URL=postgresql://...
```

Com esse apontamento, leitura, escrita, upload, edicao, exclusao, reset de senha e Auth usam o Supabase antigo normalmente.

## Checklist de verificacao

```bash
curl https://api.vimobcrm.com.br/readyz
```

Depois testar:

- Login.
- Dashboard.
- Pipeline.
- Criar/mover lead.
- Agenda.
- WhatsApp: criar conexao, gerar QR Code e conferir `/readyz` da API.
- WhatsApp/conversas.
- Canary Vetter: confirmar exatamente as tres conversas historicas e 175 mensagens do lead `2136b3b3-5a1a-4983-b4ff-50746fa2e341`, sem misturar mensagens de outro lead.
- Canary Vetter: enviar para o telefone canonico do lead (`5522999922093`), receber uma resposta, reagir, anexar uma midia e recarregar a pagina para provar que nenhum item some.
- Canary Vetter: autenticar como um segundo corretor sem atribuicao e como usuario de outra organizacao; ambos devem receber `404/403` e nunca metadados, links de midia ou contagens do historico.
- Configuracoes.
- Logs de erro no Super Admin.

## Cuidados

- Nunca subir `.env.local`, senha do banco ou `service_role` no GitHub.
- Se o pacote GHCR ficar privado, configure login no Portainer com um token GitHub com `read:packages`.
- Para homologacao real, manter a API em subdominio separado facilita CORS, logs e rollback.
