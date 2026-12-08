# Ordem, revogação e capacidade do Realtime

O cursor é um inteiro monotônico global. O trigger e as mutações Go
coordenam a atribuição do ID com o mesmo lock de transação. A mutação
manual de lead e a ingestão Meta tentam o lock perto do commit e
revertem a transação se ele estiver ocupado. Em reconexões, a réplica
lê a partir de `Last-Event-ID` respeitando organização e audiência.

A API valida a sessão individualmente na entrada. Fanout, replay e
streams ociosos consultam o estado atual em lotes de até 256 pares
exatos de sessão e usuário. A janela de coleta é de até 2 ms. Cada
consulta usa um snapshot novo e aplica `auth.sessions.not_after`.
Revogação, erro, prazo vencido ou fila cheia encerram o stream
afetado. O vencimento do JWT estabelece o prazo máximo daquele token.
A revogação de vínculo encerra o stream direcionado ao usuário.

Nos diagnósticos agregados de saúde, use os deltas de `sessionEntry`,
`sessionReplay`, `sessionFanout` e `sessionIdle` para comparar o número
de checagens e os microssegundos por réplica. Em
`runtime.realtimeSessionBatch`, compare os deltas de `pairs` e
`queries` para medir a agregação. `queueFull` mede rejeições por
saturação. Cruze os resultados com `sessionCheckErrors` e com a
prontidão direta. `cursorLeadMutation` e
`cursorMetaIntake` expõem tentativas, contenção, falhas e duração da
consulta com `pg_try_advisory_xact_lock`. Essa consulta é não bloqueante.
Para medir a espera dos escritores que passam pelo trigger bloqueante,
colete `pg_stat_activity.wait_event` e `pg_locks` no laboratório com
conexões de observação independentes. Compare com as respostas
`lead_realtime_busy`, atraso de fila, p95/p99 e resets.

Mantenha cursores e autorização compatíveis durante a troca de imagens.
Reproduza o perfil de referência e uma rajada com dois tenants e duas
réplicas. Derrube uma réplica, reconecte, confira o cursor e reconcilie
cada evento esperado. Um TTL para decisões de sessão exigiria um
objetivo explícito de revogação. O lote atual faz uma consulta nova
por grupo e preserva o formato de cursor implantado.

No ensaio de 1/12/2026, a topologia complementar usou duas réplicas
Go, PostgreSQL direto com pool pgx e PostgreSQL em tmpfs. A fase de
600 SSE e 8 req/s passou. Na rampa de 3.000 SSE e 25 req/s, a
proteção encerrou o teste após 8 respostas 503 em 142 requisições.
As respostas chegaram sem código da API ou identificação de réplica.
Amostras mostraram pressão de CPU do banco e aumento do tempo das
checagens de fanout. Elas não registraram contenção mensurável nas
tentativas de cursor instrumentadas.

O reteste com Supavisor ajustou o bootstrap do schema de metadados
`_supavisor` e usou os tempos externos de prontidão da stack
versionada. A sustentação de 6.000 SSE a 25 req/s parou por timeouts,
mesmo com 12 conexões por réplica e 3,5 vCPU no PostgreSQL do
laboratório. O failover isolado a 10 req/s recuperou os 6.000 SSE
na réplica sobrevivente em 12,74 s. Os 3.000 clientes afetados
reconectaram. Os 11.400 avisos da coorte foram entregues sem
duplicação ou cruzamento de organização. A janela registrou
13 respostas HTTP 502 e cinco recibos WhatsApp ainda pendentes
ao fim da observação. A sustentação e a drenagem integral
permanecem como gates.
