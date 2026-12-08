# Checagens de SLA e pool na API Go

A API oferece `POST /v1/internal/operations/sla-check` e
`POST /v1/internal/operations/pool-check` para o agendador. As rotas exigem
`API_BACKGROUND_WORKERS_ENABLED` e um
`OPERATIONS_CHECKS_COMMAND_TOKEN` dedicado no servidor. O agendador envia
`X-Vimob-Operations-Token` por HTTPS e corpo vazio ou `{}`. Guarde o token no
mecanismo de segredos do ambiente.

O SLA avalia até dez lotes de cem leads por chamada e grava status, timeline,
atividade e avisos na mesma transação. A resposta `more` indica que a chamada
atingiu o limite de lotes. `busy` com HTTP 409 indica concorrência com outro
lote. O pool usa as RPCs existentes para revalidar cada candidato antes de
gravar efeitos. As respostas dos comandos contêm apenas contagens e estados.

## Verificação e troca

1. Em ambiente isolado, use as RPCs instaladas para verificar permissões,
   avisos, redistribuição, deduplicação e concorrência com atendimento. Os
   ensaios Go de PostgreSQL ficam em `apps/api/internal/leads`.
2. No ambiente alvo, inventarie os invocadores de cada rotina. Consulte
   `cron.job`, `cron.job_run_details` e as funções SQL intermediárias. Cruze
   os resultados com os logs HTTP e com outros agendadores do ambiente.
   Registre frequência, estado e horários e mantenha os comandos e segredos
   fora do inventário. Se a rotina estiver sem produtor ativo, valide a
   necessidade de agendamento antes de habilitar um novo produtor.
3. Confira a imagem da API e seu `/readyz`. Para trocar uma rotina ativa,
   pause o produtor anterior e aguarde chamadas já iniciadas ou enfileiradas.
   Depois, aponte somente aquela rotina para o comando Go.
4. Confira código HTTP, duração da execução e efeitos persistidos. A conclusão
   do job do Cron pode indicar apenas o enfileiramento de uma chamada HTTP.
   Se for preciso reverter, pause o novo produtor, aguarde o término das
   chamadas e restaure o agendamento anterior com a configuração registrada.

As checagens de saúde do WhatsApp seguem o
[roteiro do supervisor de sessões](../../apps/api/internal/whatsapp/session-health-cutover.md).

## Saúde de tráfego e progresso de filas

- `/healthz` mostra que o processo está executando. É o healthcheck da imagem.
- `/readyz` consulta o Postgres e sinaliza drenagem. As labels das stacks
  Swarm fazem o Traefik consultar essa rota para decidir o tráfego.
- `GET /v1/internal/operations/worker-health` usa o mesmo
  `X-Vimob-Operations-Token` dos comandos internos e devolve a revisão
  da API, a hora da leitura e agregados por fila. O endpoint acompanha
  o recibo Meta, inbox e outbox de WhatsApp, eventos de automação e
  publicações. A configuração de homologação recebe o segredo
  `STAGING_OPERATIONS_CHECKS_COMMAND_TOKEN` quando a coleta for aprovada.

A consulta tem uma execução simultânea por réplica e um segundo por
fila. Cada agregado conta até 1.001 itens, ordenados com os itens prontos
mais antigos primeiro. `sample_capped` indica limite inferior, e a
proporção de retries e leases descreve a amostra. `oldest_ready_seconds`
é a idade do item pronto mais antigo. `oldest_sampled_lease_seconds`
mede o claim de processamento mais antigo da amostra. A leitura de
`last_recent_success_at` considera os efeitos persistidos nas últimas
24 horas. O WhatsApp outbox usa a hora de aceite para envio.

Programe a leitura em um monitor operacional fora do healthcheck do
processo, usando a frequência acordada e agregando por fila. Defina a
janela de atraso e o responsável de cada fila. Compare idade, retries e
leases persistentes com os últimos efeitos observados. Em resposta
`partial`, trate uma fila com `observed: false` como sem observação.
Um executor desativado na réplica pode ter trabalho atendido por outra.

## Ensaio de falha e drenagem

1. Em ambiente descartável, confirme as duas réplicas com acesso ao mesmo
   banco sintético. Faça uma delas perder sua conexão com o banco. O
   `/readyz` dessa réplica deve responder 503 ou atingir o timeout do
   Traefik, enquanto seu `/healthz` continua respondendo.
2. Atrase um provedor simulado. Espere a idade do item pronto ou do lease
   aumentar e confirme que o Traefik ainda encaminha tráfego às réplicas
   prontas. A demora pertence ao alerta de fila.
3. Pare a primeira réplica com um recibo Meta em andamento. O worker
   devolve o claim atual para `received` sem consumir outra tentativa.
   A réplica irmã deve poder confirmar o recibo. O claim anterior fica
   inválido para liberação ou conclusão. Se a gravação da devolução
   falhar, a recuperação usa o vencimento do lease.
4. Registre SHA, duração e fase `worker_drain` ou `pool_close`. O log
   identifica os workers que não confirmaram saída no orçamento. A
   drenagem acompanha Meta inbox e feedback, WhatsApp inbox e outbox,
   publicações, inatividade de etapa, coordenadores de automação e
   trilhas de cobrança Asaas. Outras rotinas recebem o
   cancelamento do processo. Em caso de timeout, verifique o estado
   persistido e o recibo do provedor antes de reenviar.

O ensaio de duas réplicas exige inspeção da stack e confirmação do
balanceamento real. A validação local passou com PostgreSQL 18.6 em
memória. Uma segunda instância do repositório da Meta concluiu o
recibo liberado uma vez e o claim antigo foi rejeitado. O observador
também executou as cinco consultas no schema da fixture. O ensaio
do dataplane em homologação segue pendente.
