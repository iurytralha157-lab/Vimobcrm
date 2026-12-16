# Bolsão sem responsável

## Objetivo

Um lead que chega e não encontra ninguém para atender (fora do horário, todos
indisponíveis, ou nenhuma fila serve) não fica solto: ele entra no **bolsão**.
Quem pode atender é avisado só por push, vê o lead como "sem responsável" e
precisa **pegar o lead** antes de mexer nele.

O recurso é liberado **por organização**, no super admin, pelo módulo
`lead_pool` ("Bolsão sem responsável"). Com o módulo desligado, nada muda: o
lead sem responsável continua como era antes.

## Como funciona

1. **Entrada.** Quando a distribuição termina sem dono (`no_available_members`
   ou `no_matching_queue`) e o lead está aberto e sem responsável, ele entra no
   bolsão e o histórico ganha o registro "Lead no bolsão". Isso inclui a fila
   que está fora do horário dela (ver `docs/horario-da-fila.md`). Vale para filas
   sem calendário próprio; filas com `operating_schedule` continuam no bolsão
   gerenciado que já existia.
2. **Aviso.** Uma notificação "Lead novo no bolsão" por pessoa da audiência,
   **somente push** (aplicativo ou navegador registrado). Não vai por WhatsApp
   nem por e-mail. Quem já recebeu o alerta de lead do Meta sem responsável
   para o mesmo lead nos 10 minutos anteriores não recebe um segundo aviso.
3. **Quem vê (audiência).**
   - Lead de uma fila: os participantes da fila, os líderes das equipes deles
     e os administradores.
   - Lead sem fila: administradores e quem tem o papel de gestor.
   - Os demais não veem o lead enquanto ele estiver no bolsão.
4. **O que a audiência vê.** O card no quadro com a marca "Bolsão" e o botão
   "Pegar lead". Telefone e e-mail ficam ocultos para quem não é
   administrador, no lead, no quadro e em Contatos.
5. **Pegar.** Clicar no card, tentar arrastar ou usar o botão abre a pergunta
   "Este lead está no bolsão. Quer pegar para você e iniciar o atendimento?".
   Ao confirmar, a pessoa vira a responsável, o lead sai do bolsão e o
   histórico registra "Lead pego no bolsão". Se duas pessoas confirmam ao
   mesmo tempo, uma pega e a outra é avisada de que o lead já foi assumido.
6. **Administrador.** Abre o card, que fica só para leitura, com a faixa
   "Lead no bolsão · sem responsável" e três ações: "Pegar para mim", "Mudar
   responsável" e "Distribuir pela fila" (esta some quando o lead não tem
   fila). O histórico registra para quem o lead foi passado e por quem.
7. **Saída.** O lead sai do bolsão quando ganha responsável (por qualquer
   caminho, inclusive a redistribuição automática quando alguém fica
   disponível) ou quando o negócio é fechado.
8. **Bloqueios enquanto está no bolsão.** Mover de coluna, editar, anotar,
   mandar mensagem e trocar status são recusados pela API (não só pela tela)
   para todos, inclusive administradores, até o lead ter responsável.

## Onde fica

| Parte | Lugar |
|---|---|
| Tabela e regras | `supabase/migrations/20261215190000_unassigned_lead_pool.sql` (`private.unassigned_lead_pool`) |
| Quem vê o lead | `private.queue_pool_read_access` e `private.queue_pool_metadata`, as mesmas funções do bolsão gerenciado |
| Entrada | gatilho `capture_unassigned_lead_pool` em `private.lead_distribution_events` |
| Saída | gatilho `zz_release_unassigned_lead_pool` em `public.leads` |
| Aviso | `private.enqueue_unassigned_lead_pool_alert`, evento `lead_pool_available` |
| Pegar, passar, distribuir | `apps/api/internal/leads/lead_pool.go`, pelas rotas que já existiam (`claim-queue-pool`, `assign`, `redistribute`) |
| Tela | `components/features/leads/lead-detail/LeadPoolClaimDialog.tsx`, `LeadPoolAdminBar.tsx`, `QueuePoolClaimButton.tsx` |
| Liberação | módulo `lead_pool` em `organization_modules` (`config/constants.ts`) |

Não há rota nova. `queuePool` na resposta ganhou `kind: "unassigned"` e
`canAssign`; `roundRobinId` vem vazio quando o lead não tem fila.

## Ordem para colocar em produção

1. Migration no Supabase Studio.
2. Imagem nova da API.
3. Imagem nova do site (web).
4. Só então ligar o módulo `lead_pool`, primeiro em uma conta de teste.

A ordem importa: a API nova depende das funções da migration, e a tela antiga
não aceita os campos novos de `queuePool` (ela daria erro ao listar um lead do
bolsão). Com o módulo desligado, nenhum lead entra no bolsão, então as três
primeiras etapas não mudam nada para as contas.

Desligar o módulo solta os leads que estavam no bolsão (voltam a ser leads
sem responsável comuns). Ligar de novo recoloca os que continuam sem dono.

## Testes

- `apps/api/internal/leads/lead_pool_test.go`.
- `lib/queue-pool.test.ts`, `hooks/lead-history/lead-pool-history.test.ts`,
  `components/features/admin/admin-plan-form.test.ts`.
- `components/features/leads/lead-detail/lead-pool.runtime.test.mjs` (pergunta,
  faixa do administrador e botão do card, em navegador).
- `components/features/leads/lead-detail/assignee-change.runtime.test.mjs`
  (troca de responsável de lead do bolsão).
- `components/features/pipelines/pipeline-screen/pipeline-pickup-contract.runtime.test.mjs`
  (tentar arrastar um lead do bolsão).

## Limites conhecidos

- O telefone é ocultado no lead, no quadro e em Contatos. Outras telas que
  mostram telefone (listas de conversas do WhatsApp, por exemplo) não foram
  cobertas.
- Gestor que não participa da fila do lead não vê o lead enquanto ele está no
  bolsão. Hoje ele veria um lead sem responsável da organização.
- Entram no bolsão só os leads que chegarem depois de o módulo ser ligado. Os
  leads antigos sem responsável não são recolhidos.
- A chegada do push no celular e o toque nele não foram conferidos em aparelho
  de verdade.
- O desempenho foi medido em banco de teste: organizações sem lead no bolsão
  pagam menos de 1 microssegundo a mais por lead listado.
