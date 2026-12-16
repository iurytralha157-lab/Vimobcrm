# Horário da fila

## Objetivo

Dar a cada fila de distribuição o seu próprio horário. Dentro do horário a
fila distribui em rodízio, como sempre. **Fora do horário ela não entrega o
lead a ninguém**: o lead fica no bolsão daquela fila e quem chegar pega.

Lead com **pessoa definida direto** (por exemplo, a pessoa escolhida no
formulário do Meta) não passa por isso: recebe a qualquer hora.

## Como funciona

- O horário fica em `settings.distribution_hours` da fila, no mesmo formato da
  escala semanal: fuso horário e sete dias, cada um desligado, o dia inteiro
  ou com início e fim. Fim menor que o início quer dizer que o turno termina
  no dia seguinte. O início está incluído; no horário de fim a fila fecha.
- Só vale para organização com o módulo `lead_pool` ("Bolsão sem
  responsável") ligado. Sem o módulo o horário é ignorado e a fila distribui
  como antes.
- Fila fechada, lead precisando de dono (chegada por qualquer origem,
  "Distribuir pela fila" do administrador, redistribuição): ninguém recebe. A
  tentativa fica registrada como "nenhum responsável disponível", marcada
  `queue_closed`, e o lead entra no bolsão com o motivo "fora do horário".
- O aviso do bolsão vai só por push para os participantes da fila, os líderes
  das equipes deles e os administradores. São também os únicos que veem o
  lead enquanto ele está no bolsão.
- Pegar um lead do bolsão funciona fora do horário.
- Quando a fila reabre, quem ainda está no bolsão só é distribuído sozinho se
  houver uma nova tentativa agendada para o lead (ver "Limites").

## Onde configurar

Gestão › Distribuição › fila › "Horário da fila". A seção aparece quando a
organização tem o módulo do bolsão. É preciso ligar ao menos um dia; para a
fila não distribuir nunca, desative a fila.

## Onde fica

| Parte | Lugar |
|---|---|
| Relógio e porteiro | `private.queue_hours_open`, `private.queue_hours_closed`, `private.queue_hours_gate`, na migration `20261215190000_unassigned_lead_pool.sql` |
| Chamada do porteiro | `apps/api/internal/distribution/queue_hours.go` (antes de `private.distribute_lead`) e `apps/api/internal/leads/round_robin_rotation.go` (redistribuição) |
| Validação ao salvar | `apps/api/internal/roundrobin/operating_schedule.go` (`normalizeDistributionHours`) |
| Liberação da tela | `GET /v1/round-robins/capabilities`, campo `queueHours` |
| Tela | `components/features/round-robin/distribution-queue-editor/DistributionQueueScheduleSection.tsx` (modo `hours`) |

Nenhuma função que já existia no banco foi trocada para isto. A API confere
se as funções novas existem antes de usá-las: API nova em banco sem a
migration distribui exatamente como antes.

## Por que não é a "escala semanal" que já existia no código

O repositório tem um motor completo de fila com calendário
(`settings.operating_schedule`). Em 15/12/2026 o banco de produção não tinha
esse motor inteiro: faltavam tabelas, gatilhos e cerca de trinta funções, e
havia um freio (`queue_managed_admission_hold`) recusando fila com
calendário. Levar o motor para produção é uma reconciliação grande do banco.
O horário da fila descrito aqui entrega o comportamento pedido sem depender
dele. Uma fila nunca tem os dois ao mesmo tempo.

## Testes

- `apps/api/internal/distribution/queue_hours_test.go`,
  `apps/api/internal/leads/queue_hours_test.go`,
  `apps/api/internal/roundrobin/operating_schedule_hours_test.go`.
- `lib/round-robin/operating-schedule.test.ts`, `lib/queue-pool.test.ts`.

## Limites conhecidos

- **Reabertura.** Em produção não existe o gatilho que agenda nova tentativa
  automática para todo lead que ficou sem dono (ele faz parte do motor que
  falta). Lead do Meta com fila tem a tentativa agendada pela própria
  entrada; nas outras origens o lead fica no bolsão até alguém pegar ou o
  administrador distribuir.
- A escala individual de cada corretor continua valendo dentro do horário da
  fila.
- O robô de redistribuição com fila fechada foi testado só em teste de
  unidade, não de ponta a ponta.
