# Entrada Meta e confirmação atômica no CRM

A API aceita o recibo assinado e a inbox valida uma rota ativa única por
página e formulário. A leitura carrega a geração de cada lado da rota.
Criar, enriquecer ou reabrir um lead exige a mesma geração no final da
transação. O worker toma locks curtos nas duas linhas antes de concluir a
gravação. Pausa, transferência, troca de configuração ou troca de
credencial incrementa a geração pertinente. Contadores e dados de saúde
ficam fora dessa comparação. Até uma pausa desfeita durante o processamento
deixa a geração anterior inválida.

`route_generation_changed` encerra o item em quarentena. Os efeitos da
transação são revertidos e a reconciliação segue a prova de propriedade
da página e formulário. Consulte o [P08](meta-webhook-item-recovery.md).

## Chamadas ao provedor

Se o webhook trouxer respostas do formulário, a entrada usa esse
recorte. Quando as respostas estiverem ausentes, o worker consulta o
objeto Lead Ads para identidade e os IDs de atribuição que a mesma
consulta retorna. A gravação conserva as informações opcionais já
incluídas no recibo ou no detalhe essencial.

O worker de entrada deixou de consultar anúncio, vídeo e story
separadamente. A sincronização de Marketing continua coletando os seus
snapshots, e o Dashboard mantém a consulta autorizada com cache e limite
de concorrência para mídias. O canário precisa conferir telas ou
integradores que esperavam copiar os dados opcionais diretamente para
novos leads. Um job próprio para esses consumidores depende desse
levantamento e de orçamento de chamadas.

## Sinal durável

`lead.meta_webhook_received` é registrado na fila Realtime na mesma
transação que grava o lead e a entrada. O cursor tem o mesmo lock do
stream existente. A tentativa usa aquisição sem espera no final da
transação. Se o cursor estiver ocupado, o worker reverte o lote de
escritas daquele lead e reprograma o item com
`realtime_cursor_busy`. O tailer das réplicas lê a linha confirmada e
usa o ID durável dela. Um replay idempotente do item concluído mantém
o mesmo evento do commit anterior.

Acompanhe a idade de `meta_webhook_events.received_at` até a criação da
entrada, os motivos `route_generation_changed`,
`provider_details_unavailable` e `realtime_cursor_busy`, e o atraso entre
o cursor confirmado e a entrega a outra réplica. Se a aquisição do cursor
provocar rollback além do orçamento medido, planeje a passagem para outbox
com relay pós-commit e valide a mesma ordenação.

## Validação e publicação

- Para o contrato P06, inclua a migration `20261201151822` no ledger
  exigido. Confira `route_revision bigint` em
  `public.meta_integrations` e `public.meta_form_configs` e permissão
  de INSERT em `private.realtime_events` no executor do worker.
- Os testes Go de Meta e Realtime passaram. O PostgreSQL 18.6 isolado
  confirmou contador, pausa e retomada, transferência, gravação do evento
  no mesmo escopo do lead e ausência de evento após rollback.
- Em homologação, drene os workers da versão anterior, aplique a expansão
  antes de ativar o candidato e use uma integração sintética. Pause e
  transfira a rota enquanto a consulta essencial aguarda resposta.
  Confira o cursor sob carga, o commit com interrupção antes do repasse e
  a retomada em duas réplicas. Valide também as telas dependentes da mídia
  opcional.
- Em reversão, mantenha a geração e o stream durável. Suspenda o worker
  e preserve recibos e checkpoints para a reconciliação daqueles itens.
