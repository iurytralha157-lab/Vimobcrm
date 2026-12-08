# Automações: contrato operacional

O runtime é backend-owned. O navegador nunca escreve diretamente nas tabelas internas: publicação e administração passam pela API Go; execução passa por RPCs `security definer` concedidas somente a `service_role` e pelas Edge Functions versionadas neste repositório.

## Criação e publicação atômicas

`POST /v1/automations` aceita um rascunho sem grafo ou cria a automação já com `flow_definition` validado. Quando o grafo é enviado, automação, nós visuais, conexões e a primeira `automation_flow_versions` são gravados na mesma transação. Não existe mais a janela POST + PUT que deixava rascunho órfão. `is_active=true` só é aceito junto de um grafo publicável.

`PUT /v1/automations/{id}/flow` publica uma nova versão imutável e aceita:

- `flowDefinition` obrigatório;
- `name`, `description` e `isActive` opcionais.

`PATCH /v1/automations/{id}` aceita somente metadados/status. Trigger e grafo mudam exclusivamente pelos contratos versionados acima.

O grafo tem exatamente um trigger, é acíclico e totalmente alcançável. Condições usam os ramos `true` e `false`. Uma espera com resposta conecta pelo menos um dos ramos `replied` e `no_reply`. Se o resultado não tiver conexão, a execução termina após a espera. Uma espera comum usa a saída padrão.

Templates podem usar `{{lead.*}}`, `{{organization.name}}`, `{{date}}`, `{{now}}` e dados em `{{execution.*}}`. `date` é `DD/MM/AAAA` no `settings.timezone` do fluxo (ou timezone do trigger agendado; fallback `America/Sao_Paulo`); `now` é ISO 8601 UTC.

As ações `deal_status` e `property_interest` continuam deliberadamente bloqueadas na validação. `move_lead` e `assign_user` usam comandos transacionais canônicos, com validação de tenant, auditoria, atividade, ciclos de atenção e notificação push para o novo responsável.

O bloco `distribute_lead` pode seguir qualquer ramo, inclusive `replied`, e persiste somente o ID da fila em `config.round_robin_id` como destino operacional. Ao publicar, a API verifica se o autor pode administrar a fila ativa. Durante a execução, o comando interno `POST /v1/internal/automations/distribution-command` revalida autor, organização, acesso atual ao lead, versão do fluxo, nó e lease. Só confirma quando a fila escolhida atribui um novo responsável e o lead continua aberto. Se a fila estiver fechada, sem candidato, se o lead estiver protegido ou se outra fila prevalecer, o passo falha com motivo explícito e mantém o responsável. O comando não altera as regras da fila e não antecipa a rotação.

O endpoint reutiliza `AUTOMATION_COMMAND_TOKEN` na API e no Edge, e `AUTOMATION_COMMAND_API_URL` no Edge. Para liberar novos fluxos com esse bloco, instalar primeiro a migração `20261113153247_allow_automation_distribution_deferral.sql` e a API, depois atualizar os executores Edge e o editor. A migração mantém o contrato antigo de movimentação. Em reversão, desativar fluxos ativos que usam o novo bloco antes de voltar o editor, Edge e API. Preservar os efeitos confirmados para evitar repetição.

Esperas com `stop_on_reply` podem configurar handoff por mídia, resposta inesperada ou rajada de mensagens. Uma mensagem humana enviada na conversa cancela as execuções ativas do lead no banco, e `POST /v1/leads/{id}/automation-executions/cancel` oferece a mesma parada manual para a interface.

## Mídia e WhatsApp

O grafo persiste somente referência privada:

```json
{
  "media_bucket": "automation-media",
  "media_path": "<organization-uuid>/images/<arquivo>"
}
```

As pastas válidas são `images`, `audios` e `videos`. O runtime valida a organização e o MIME e copia os bytes originais para a chave `orgs/<organization-uuid>/sessions/<session-uuid>/outgoing/<provider-request-id>/<sha256>.<extensão>` no bucket privado `whatsapp-media`, sem sobrescrever o arquivo. A mensagem e a outbox guardam o mesmo SHA-256. O worker Go confere o digest dos bytes armazenados e gera uma URL assinada de 15 minutos para cada tentativa de envio. A exclusão do arquivo da galeria é bloqueada enquanto uma versão ativa ou execução `queued`, `running` ou `waiting` fizer referência a ele.

`GET /v1/automation-media` é paginado por `limit`/`offset` (máximo 100 por página). A interface oferece carregamento incremental, sem truncar silenciosamente a galeria.

Se o lead ainda não tiver conversa, o resolvedor valida a sessão `evolution_go` ativa e conectada na mesma organização, normaliza telefone/JID e cria ou reutiliza a conversa individual. A admissão exige o atendimento do autor da versão no vínculo ativo. A RPC grava mensagem, preview, timeline e outbox em uma transação antes da chamada ao provedor. O worker confirma o atendimento e as permissões ao iniciar o envio e atualiza o status com o resultado do provedor.

## Eventos, atrasos e execução

Produtores transacionais geram `lead_created`, `lead_stage_changed`, `tag_added` e `message_received`. Eles são fail-open: falha no outbox gera warning sem impedir a escrita principal do CRM. `scheduled` é one-shot. O scan de `inactivity` tem índice próprio e worker separado a cada 60 segundos, para nunca atrasar mensagens, delays ou execuções acordados a cada 5 segundos.

Cada execução aponta para um snapshot em `automation_flow_versions`; cada nó registra `automation_execution_steps`. Entrada em espera, fechamento do step e retomada são transações com fencing. Uma resposta durável cujo `occurred_at` esteja entre o início e o deadline vence a corrida com timeout; timeout avança para `no_reply`. Não existe update intermediário de `resume_branch`.

Estados: `queued -> running -> waiting -> queued -> running -> completed`; terminais alternativos são `failed` e `cancelled`. Lease/CAS é conferido antes de efeitos e transições. O runner processa no máximo cinco execuções em paralelo e faz checkpoint depois de 50 nós.

Histórico detalhado:

`GET /v1/automation-executions/{id}/steps?limit=50&offset=0`

Métricas de cards não são inferidas da página de 50 execuções: `GET /v1/automation-executions/summary` agrega todos os registros por automação. Os counts são exatos; a amostra `activeExecutionIds` traz até 100 IDs e sinaliza `activeIdsTruncated`. `POST /v1/automations/{id}/executions/cancel` cancela todas as execuções ativas no servidor e fecha seus steps na mesma transação.

## Idempotência, webhooks e operação

`automation_effect_dispatches.effect_key` reserva cada efeito uma vez. Timeout ou resultado de rede ambíguo vira `unknown` e nunca é reenviado automaticamente.

Webhooks exigem `AUTOMATION_WEBHOOK_ALLOWED_HOSTS`; allowlist vazia desabilita o efeito. Redirects são bloqueados, DNS privado/reservado (inclusive IPv4-mapped IPv6) é recusado, request tem timeout e a resposta é lida em streaming até 64 KiB. Se `AUTOMATION_WEBHOOK_HMAC_SECRET` estiver definido, o runtime envia `X-Vimob-Signature: sha256=...`, além de `Idempotency-Key`.

Profundidade causal é limitada a 10 e o circuit breaker abre após dez execuções da mesma automação/lead por hora. Decisões de circuito e deduplicação ficam registradas no evento.

Diagnóstico tenant-safe:

- `GET /v1/automation-runtime/issues?limit=50&offset=0` retorna contadores e lista de dead letters, falhas, circuitos, duplicações e efeitos ambíguos;
- `POST /v1/automation-runtime/issues/{kind}/{id}/retry` recoloca somente eventos comprovadamente seguros. Efeitos `unknown/sending` nunca têm retry automático.

## Integração Go

O bootstrap chama uma vez:

```go
automationsRepository.StartRuntimeWorker(ctx, logger)
```

Esse método inicia o runner crítico e o worker desacoplado de inatividade. Rotas a registrar no app:

- `Handler.ListExecutionSteps`;
- `Handler.ListExecutionSummaries` e `Handler.CancelAutomationExecutions`;
- `Handler.ListRuntimeIssues`;
- `Handler.RetryRuntimeIssue`.

`ProcessRuntimeOnce(ctx)` e `ProcessInactivityOnce(ctx)` permitem probes locais determinísticos.

As Edge Functions `automation-runner`, `automation-trigger`, `automation-delay-processor`, `automation-executor` e `automation-inactivity` exigem Bearer igual ao `SUPABASE_SERVICE_ROLE_KEY`. `automation-executor` aceita somente `execution_id`; não existe override de nó.

### Journal de passos e coordenação

`finalize_automation_step` confirma o step e o cursor em uma transação. A
tentativa atual precisa pertencer à organização, ao nó e ao lease ainda válido.
Caso o Edge perca a confirmação do RPC, registra `finalization_unconfirmed`
e deixa o banco decidir a recuperação pelo lease. O registro de efeitos
idempotentes continua sendo a referência para o envio. A confirmação de um
step recuperado fecha entradas antigas que ficaram em execução.

Em gatilhos de inatividade, `__me__` corresponde ao autor da versão
publicada. O produtor SQL e o Edge consultam a mesma versão. Versões sem
autor ficam sem candidato para esse filtro. Execuções preservam snapshots
de versão e registram `assignee_filter_source=published_version`.

1. Aplicar primeiro `20261201152541_finalize_automation_step_atomically.sql`
   e `20261201152542_add_automation_coordinator_leases.sql`. No contrato
   de release, registrar ambas no ledger e conferir
   `public.finalize_automation_step(uuid,uuid,uuid,text,text,integer,text,text,jsonb,text)`
   e `public.renew_automation_step_lease(uuid,uuid,text,integer)` com
   EXECUTE para `service_role` e sem execução pública. Conferir
   SELECT, INSERT, UPDATE e DELETE do login da API em
   `private.automation_coordinator_leases`.
2. Conferir e publicar os artefatos Edge depois do banco. Manter
   `AUTOMATION_RUNTIME_DURABLE_COORDINATION_ENABLED=false` enquanto o Go
   anterior estiver ativo. A troca entre gerações preserva o advisory lock
   nessa etapa. Registrar a flag por réplica e os hashes Edge no readback.
3. Em homologação, usar banco e Edge isolados com efeitos simulados.
   Conferir que uma espera no Edge permite outra consulta no pool de uma
   conexão, que a segunda réplica recusa um lease válido e que uma resposta
   incerta mantém o lease até vencer. Observar `mode`, `claim_ms` e
   `pool_held` nos logs. Conferir contagem de efeitos, histórico e cursor
   após parar um executor e retomar na outra réplica.
4. Ativar a flag de coordenação em uma troca com os coordenadores antigos
   drenados. O runtime e a inatividade usam leases separados no banco e
   liberam a conexão antes do HTTP. Se o Edge não confirmar, aguardar o
   vencimento em vez de apagar o lease. Os fencing tokens de cada item
   continuam protegendo a execução se uma chamada remota exceder a janela.
5. Para reverter, parar os coordenadores com a flag ativa, preservar
   leases e ledger de efeitos, aguardar o encerramento remoto ou
   vencimento dos leases e retornar as réplicas ao advisory lock. A
   reversão do Edge deve usar um bundle aprovado no contrato de release.

## Validação local

Nenhum comando abaixo publica função nem aplica migration remota:

```text
go test ./apps/api/internal/automations
go test ./apps/api/...
node --test scripts/qa/automation-step-journal.test.mjs
npx -y deno@2.1.14 check supabase/functions/_shared/automation-runtime.ts supabase/functions/automation-*/index.ts
npx -y deno@2.1.14 test --allow-env supabase/functions/_shared/automation-runtime.test.ts
```

`supabase/tests/automation_runtime_hardening.test.sql` cobre 29 contratos de banco, incluindo crash/race de delay, compatibilidade de espera simples, precedência reply-vs-timeout, lead sem conversa e persistência atômica do histórico/ledger. A migration também pode ser executada localmente dentro de uma transação forçada a rollback para validar DDL/RPC sem persistir estado.

Os cinco cenários do journal passaram em PostgreSQL descartável local.
Os testes executaram o produtor SQL de inatividade, a confirmação atômica
com rejeição de lease obsoleto, a falha que reverte step e cursor e a
confirmação perdida no Edge. O teste Go com pool de uma conexão e Edge
HTTP simulado confirmou que outra consulta e a recusa da segunda réplica
seguem disponíveis durante o HTTP. Homologação com duas tarefas Swarm e
com o manifesto Edge implantado é o gate de ativação.
