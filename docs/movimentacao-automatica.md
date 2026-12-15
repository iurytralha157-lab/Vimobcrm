# Movimentação automática por coluna

## Objetivo

Quando algo acontece com um lead da coluna, o CRM faz sozinho o que o gestor
escolheu: mover para outra coluna, transferir para outra pessoa, avisar alguém
ou iniciar uma automação. O gestor liga, em cada coluna, os acontecimentos que
interessam e escolhe as ações. Fica em **Configurações da coluna ›
Movimentação**.

## Gatilhos

Cada coluna aceita uma regra por gatilho.

| Gatilho | O que conta | De onde vem |
| --- | --- | --- |
| Corretor fez contato | Mensagem no WhatsApp, ligação ou e-mail feitos por uma pessoa | `lead_action_facts` com `qualifies_first_outreach` e sem `is_automated` |
| Lead respondeu | Mensagem do lead no WhatsApp | `lead_action_facts` de `whatsapp_message` com `is_inbound` |
| Visita ou reunião agendada | Compromisso de visita ou reunião criado | `lead_timeline_events` `agenda_created` |
| Visita ou reunião realizada | Compromisso concluído | `agenda_completed` |
| Cliente não compareceu | Compromisso marcado como no-show | `agenda_no_show` |
| Visita ou reunião cancelada | Compromisso cancelado | `agenda_cancelled` |
| Lead sem responder | O lead ficou na coluna pelo prazo (5 minutos a 365 dias) sem enviar mensagem | varredura periódica |
| Lead marcado como ganho | O lead da coluna foi marcado como ganho, pelo card ou ao entrar em uma coluna de Ganho | `lead_action_facts` de `status_change` com `to_status = won` |
| Lead marcado como perdido | O lead da coluna foi marcado como perdido, pelo card ou ao entrar em uma coluna de Perdido | `lead_action_facts` de `status_change` com `to_status = lost` |

Só entram mensagens que o CRM registra como atendimento do lead, as mesmas que
contam para o primeiro contato e para a inatividade: mensagens de conversa
vinculada ao lead. Não contam reações nem mensagens gravadas como
`suppressed`, `unlinked_ephemeral`, `promoted_unlinked` ou
`observed_unattended`. Mensagem automática (fluxo, cadência, resposta da IA)
não conta como contato do corretor.

## Quem tem

- Toda organização. Nenhum módulo libera ou bloqueia a movimentação.
- Ver as regras: quem gerencia a pipeline (`pipeline_manage`) ou tem
  `automations_view` ou `automations_manage`. Salvar: `pipeline_manage` ou
  `automations_manage`. Dono e administrador da conta têm as duas coisas.
- Só a ação "Iniciar automação" depende do módulo Automações da organização.
  Sem ele a opção não aparece, a API recusa ligar uma regra que inicia
  automação (com o motivo) e uma regra antiga mostra a automação como
  indisponível, para ser tirada.
- Quem não pode listar as automações (sem `automations_view`) mantém ou tira a
  automação que a regra já tinha, mas não escolhe outra.

## Gatilhos com IA: liberação por organização

- Os gatilhos que usarem IA só podem ser ligados em organização liberada. A
  liberação é o módulo `stage_movement_ai`, "Movimentação IA", em **Super
  admin › Organizações › a organização › Editar › Módulos liberados**. Nasce
  desligado para todas. É dada organização por organização: o cadastro de
  plano não oferece esse módulo (`ORGANIZATION_ONLY_MODULE_KEYS` em
  `config/constants.ts`) e trocar o plano da organização no formulário
  redefine os módulos pelos do plano sem mexer nela.
- Na API, `stagemovement.AIModule` é a liberação e `aiTriggers` (em
  `types.go`) é a lista dos gatilhos que dependem dela. Um gatilho posto nessa
  lista já fica travado ao salvar: sem a liberação, a regra não liga (pode ser
  desligada). Na tela, `hasModule('stage_movement_ai')`.
- Ainda não existe gatilho com IA: a lista está vazia e ligar o módulo não
  muda nada na aba Movimentação. Quando o primeiro gatilho com IA entrar, a
  leitura da conversa pela IA também precisa conferir a liberação antes de
  enviar qualquer texto ao provedor, e parar quando ela for desligada.

## Ações

Cada regra ligada precisa de pelo menos uma ação. Podem ser combinadas.

| Ação | O que faz | Como é feito |
| --- | --- | --- |
| Mover para | Leva o lead para outra coluna da mesma pipeline | `moveStageTx`, o mesmo movimento do quadro |
| Transferir para | Troca o responsável pelo lead | `transferLeadAssignee`, com o motivo `stage_movement_rule` em `assignments_log` |
| Avisar | Notificação no CRM para o responsável pelo lead ou para uma pessoa escolhida | `public.notifications`, tipo `lead_attention`, canal `in_app` |
| Iniciar automação | Coloca o lead em uma automação ativa da conta | execução enfileirada como no início manual |

Mover e transferir andam juntos: ou os dois acontecem, ou nenhum. Aviso e
automação são complementares: se um deles falhar, a regra continua aplicada e
o problema aparece em "Últimas ações" (por exemplo "automação já em
andamento" ou "sem responsável para avisar").

## Ganho e perdido

- A regra nunca muda o resultado do negócio. Um lead ganho continua ganho e um
  lead perdido continua perdido, com o motivo que já tinha.
- Marcado como ganho não pode ir para coluna de Perdido; marcado como perdido
  não pode ir para coluna de Ganho. Coluna de Ganho só é destino do gatilho de
  ganho.
- Colunas de Ganho e de Perdido aceitam só o próprio gatilho e não movem o
  lead para fora (isso reabriria o negócio). Transferir, avisar e iniciar
  automação funcionam nelas.
- Vale uma vez por marcação, e só se ela ainda for a última mudança de
  resultado do lead.
- Se a regra de uma coluna leva o lead para a coluna de Ganho ou de Perdido, a
  regra dessa coluna de chegada também roda para a mesma marcação.

## Regras de funcionamento

- A regra vale para o lead que está na coluna. Só conta o que foi gravado
  depois de o lead entrar nela e depois de a regra ser ligada.
- Cada regra vale para o mesmo lead no máximo uma vez por passagem pela coluna
  (nos gatilhos de ganho e perdido, uma vez por marcação). Se alguém devolver
  o lead na mão, só um acontecimento novo aciona a regra de novo.
- Quando uma regra leva o lead para outra coluna, o que aconteceu depois do
  acontecimento que causou o movimento continua valendo para as regras da
  coluna nova (o lead respondeu enquanto o primeiro movimento era decidido).
- O movimento é o mesmo do quadro (`moveStageTx`): atividade, auditoria,
  cadência, automações "ao entrar" e fluxos de "mudança de etapa" disparam
  como em um movimento manual.
- Roda em nome de quem ligou a regra e com as permissões dessa pessoa. Se ela
  perder o acesso, a regra para de agir e o motivo aparece em "Últimas
  ações".
- Destino: coluna ativa da mesma pipeline. Nos gatilhos que não são de ganho e
  perdido, nunca uma coluna de Ganho; coluna de Perdido é aceita com o motivo
  da perda preenchido.
- Pessoa para transferir ou avisar: membro ativo da conta. Automação: ativa e
  com versão publicada. Se deixarem de valer, a tela mostra "indisponível" e a
  regra registra o motivo em vez de agir.
- Regras do mesmo gatilho que fariam o lead andar em círculo são recusadas ao
  salvar. Um lead não é movido mais de 6 vezes por hora.
- Desligar a regra guarda o destino; ligar de novo começa uma ativação nova.
- Regra que as colunas não permitem (círculo, destino de Ganho, coluna
  arquivada, Perdido sem motivo, regra sem nenhuma ação, mover para fora de
  uma coluna de Ganho ou de Perdido) é recusada com o motivo na resposta
  (`stage_movement_rule_refused`, 422).

## Registro

- Histórico do lead: "Movido: A → B", creditado a "Automação", com o detalhe
  "Regra da coluna: <gatilho>".
- Transferência feita pela regra aparece no histórico do lead como "Regra da
  coluna".
- Aba Movimentação › Últimas ações: cada decisão sobre os leads da coluna, o
  que foi feito (movido, transferido, avisado, automação iniciada) ou por que
  não foi feito. O nome do lead só aparece para quem pode ver todos os leads.
- Banco: `private.stage_movement_log` guarda cada decisão; `details` guarda
  para quem foi transferido, quem foi avisado, a automação iniciada e os
  problemas das ações complementares. O valor `moved` em `outcome` significa
  "regra aplicada", mesmo quando a regra não move o lead.

## Peças

- Banco (`supabase/migrations/20261215010000_stage_movement_rules.sql`):
  `private.stage_movement_rules`, `stage_movement_signals`, `stage_movement_log`
  e dois gatilhos (`lead_action_facts` e `lead_timeline_events`) que só
  enfileiram um sinal quando a coluna atual do lead tem regra ligada para
  aquele acontecimento. Os gatilhos nunca impedem a gravação original.
- API (`apps/api/internal/stagemovement`): rotas `GET/POST /v1/stage-movement-rules`,
  `PUT /v1/stage-movement-rules/{id}` e `GET /v1/stage-movement-rules/activity`;
  worker que avalia os sinais a cada 10 segundos.
- Movimento e transferência: `apps/api/internal/leads/stage_movement_move.go`.
- Início de automação: `apps/api/internal/automations/stage_rule_queue.go`.
- Tela: `components/features/pipelines/stage-movement/`.

## Operação

- `STAGE_MOVEMENT_WORKER_ENABLED` (padrão `true`): `false` para o worker. Com
  ele parado, a tela avisa e não deixa ligar regras.
- Não exige módulo. Permissões em "Quem tem".
- Antes de a migration ser aplicada, o worker não faz nada e a tela mostra que
  a função está indisponível.

## Como conferir

- `go test ./apps/api/internal/stagemovement/` e, com um PostgreSQL local,
  `TestStageMovementRulesLocalPostgres` em `apps/api/internal/leads`
  (`VIMOB_RUN_AUTOMATION_STAGE_DB_TESTS=LOCAL_WRITE_TEST` e
  `AUTOMATION_STAGE_TEST_DATABASE_URL`). Esse teste não roda no GitHub.
- A jornada de release do GitHub aplica a migration em um banco novo e sobe a
  API com o worker ligado.
- Em 14/12/2026 o fluxo inteiro foi exercitado com a API compilada e o schema
  completo (baseline + todas as migrations) em um PostgreSQL local: regras
  criadas pela API, lead criado pela API, ligação, mensagem do WhatsApp,
  visita, no-show, tempo sem resposta até Perdido, devolução manual, regra
  desligada, permissões e isolamento entre contas.
- Em 15/12/2026, no mesmo ambiente, os gatilhos de ganho e perdido e as quatro
  ações: perdido pelo card (movido para Perdido mantendo resultado e motivo,
  transferido, gestor avisado, regra da coluna de chegada acionada), ganho
  pelo card (movido para Ganho, responsável avisado, automação enfileirada),
  automação já em andamento, lead arrastado para Perdido, transferir sem
  mover e as recusas ao salvar.
- Em 15/12/2026, também no mesmo ambiente: organização sem o módulo
  Automações cria regra, o lead é movido e o responsável é avisado; iniciar
  automação é recusado com o motivo; quem só gerencia a pipeline lê e cria
  regras e o corretor sem permissão não; o super admin liga e desliga
  "Movimentação IA" de uma organização e o gestor da conta não consegue.

## Limites conhecidos

- O aviso é uma notificação dentro do CRM. Não foi conferido se esse tipo de
  notificação também gera push no celular.
- Não há botão de desfazer: o que a regra fez se desfaz na mão.
- O início de automação não tem teste automático próprio no repositório; foi
  conferido no ambiente local descrito acima.
- Arquivar uma coluna que é destino de uma regra não é bloqueado: a regra para
  de mover e a tela mostra "Destino indisponível".
- Áudio, imagem e o conteúdo das mensagens não são lidos: os gatilhos olham o
  fato de a mensagem existir, não o que ela diz.
