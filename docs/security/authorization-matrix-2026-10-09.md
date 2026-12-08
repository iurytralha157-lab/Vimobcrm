# Matriz de autorização atual: identidade e gestão

Leitura estática do checkout `main` em 09/10/2026 (`HEAD 1539ac4a`, com alterações locais em andamento). A matriz descreve a **API Go neste checkout**, não comprova quais versões, grants, políticas ou sessões estão ativos em produção. `J` = Bearer JWT válido (sessões de recuperação são recusadas); `A` = `J` mais consulta da sessão a `auth.sessions`; `T` = contexto de tenant resolvido com perfil ativo, organização/membresia ativa para usuários comuns e gate de cobrança. `withPermission` e `withActivePermission` exigem organização selecionada. [Rotas e wrappers](../../apps/api/internal/app/routes.go#L133-L202), [autenticação](../../apps/api/internal/httpserver/middleware.go#L180-L216), [sessão ativa](../../apps/api/internal/httpserver/active_session.go#L17-L45), [tenant](../../apps/api/internal/tenant/repository.go#L98-L159).

| Fluxo | Método e rota | Sessão | Organização | Permissão e hierarquia efetivas | Efeito comprovado no código |
| --- | --- | --- | --- | --- | --- |
| Convites: consultar e criar | `GET`, `POST /v1/invitations` | `A+T` | Organização exigida; usuário comum limitado à sua, SuperAdmin pode indicar outra no `organizationId` | `users_manage`; criar `admin`/`manager` exige também papel `owner`/`admin` e `permissions_manage`, ou SuperAdmin | Lista convites sem token; cria convite de papel `user`, `manager` ou `admin`, com identidade/e-mail checados. [Rotas](../../apps/api/internal/app/routes.go#L338-L343), [repositório](../../apps/api/internal/admin/repository.go#L273-L370), [escopo](../../apps/api/internal/admin/repository.go#L2047-L2060). |
| Convites: alterar papel, reenviar, excluir | `PATCH /v1/invitations/{id}`, `POST /v1/invitations/{id}/resend`, `DELETE /v1/invitations/{id}` | `A+T` | `PATCH` usa apenas a organização do contexto; reenvio/exclusão aceitam qualquer organização para SuperAdmin | `users_manage`; papel atual ou novo `admin`/`manager` exige a regra privilegiada acima | Altera só convite pendente e não expirado; reenvio gira o token; exclusão alcança só convite não usado. [Repositório](../../apps/api/internal/admin/repository.go#L508-L554), [reenvio](../../apps/api/internal/admin/repository.go#L553-L705), [exclusão](../../apps/api/internal/admin/repository.go#L970-L1008). |
| Prévia e aceite de novo cadastro | `GET /v1/public/invitations/{token}`, `POST /v1/public/invitations/{token}/accept` | Pública, sem `J`; token é capacidade | Organização vem do convite; não há tenant escolhido pelo solicitante | Sem `users_manage`; exige token válido/não expirado, limite por IP e token; novo cadastro exige senha, dados e consentimentos. Conta existente é encaminhada para login | Prévia mostra dados restritos; aceite cria/retoma identidade e grava membresia com papel do convite. Conta globalmente inativa não é reativada por convite comum. [Rotas](../../apps/api/internal/app/routes.go#L474-L475), [limite](../../apps/api/internal/admin/invitation_rate_limit.go#L12-L78), [aceite](../../apps/api/internal/admin/invitation_accept.go#L79-L156), [ativação](../../apps/api/internal/admin/invitation_accept.go#L429-L558). |
| Aceite de conta existente | `POST /v1/invitations/{token}/accept` | `A` | Organização vem do convite; não requer membresia prévia nem `T` | E-mail da identidade autenticada deve coincidir com o convite; consentimentos exigidos | Marca convite usado e ativa/insere membresia; repetição só retorna sucesso se o aceite já estiver efetivamente concluído. [Rota](../../apps/api/internal/app/routes.go#L343), [aceite](../../apps/api/internal/admin/invitation_accept.go#L254-L344), [sessão](../../apps/api/internal/app/auth_sessions.go#L14-L31). |
| Usuários da organização | `GET`, `POST /v1/users` | `GET`: `J+T`; `POST`: `A+T` | Organização exigida; lista só membros da organização | `GET` básico não exige permissão específica e mostra membros ativos; `include_inactive=true` exige `users_manage`; `include_inactive=filters` exige permissões de filtro e pode limitar a equipe. `POST` exige `users_manage` | `POST` retorna `invitation_required`: novas identidades internas passam por convite. [Rotas](../../apps/api/internal/app/routes.go#L725-L730), [lista](../../apps/api/internal/users/repository.go#L44-L125), [criação](../../apps/api/internal/users/repository.go#L175-L185). |
| Alterar membro | `PATCH /v1/users/{id}` | `A+T` | Alvo deve pertencer à organização ativa | `users_manage` e hierarquia para o papel atual e desejado (`owner > admin > manager > user`). Papel `manager` ou superior exige `owner`/`admin` com `permissions_manage` ou SuperAdmin. No próprio vínculo, o papel deve permanecer igual e o status enviado deve ser ativo | Atualiza papel ou atividade do vínculo e preserva campos omitidos. Campos de perfil no payload retornam `403 global_profile_fields_forbidden`. [Repositório](../../apps/api/internal/users/repository.go) |
| Editar o perfil próprio | `PATCH /v1/settings/profile`, `POST /v1/settings/profile/avatar` | `A+T` | Alvo é o usuário autenticado | Sessão ativa e identidade autenticada | Atualiza o perfil compartilhado da própria conta. Omitir WhatsApp preserva o valor e enviar `null` limpa. Avatar usa o fluxo próprio de upload. [Perfil](../../apps/api/internal/settings/repository_profile.go) |
| Impacto e remoção de membro | `GET /v1/users/{id}/delete-impact`; `DELETE /v1/users/{id}` | `A+T` | Alvo da organização ativa | `users_manage`; ambas impedem autoexclusão, alvo SuperAdmin e papel acima do ator; `DELETE` repete a checagem após travar a membresia | `DELETE` transfere vínculos exigidos, desativa/soft-delete a membresia e sincroniza acesso, sem apagar globalmente a conta. [Repositório](../../apps/api/internal/users/repository.go#L364-L448), [efeito](../../apps/api/internal/users/repository.go#L530-L582). |
| Cargos customizados | `GET/POST /v1/settings/roles`; `PATCH/DELETE /v1/settings/roles/{id}`; `GET/PUT /v1/settings/roles/{id}/permissions`; `GET/PUT /v1/settings/user-roles` | `A+T` | Organização exigida e usada nos filtros/escritas | `permissions_manage` (owner/admin/SuperAdmin têm acesso implícito). Criar/substituir grants e atribuir cargo exige que gestor não privilegiado só delegue chaves que possui. Cargo de sistema não é editável/excluível; exclusão exige nenhuma atribuição | Gerencia cargos, grants e atribuição por organização. A atribuição exige membresia e recusa alvo `owner` ou `admin`; reativar um cargo exige poder delegar as permissões já gravadas nele. [Rotas](../../apps/api/internal/app/routes.go#L542-L553), [cargos](../../apps/api/internal/settings/roles.go#L109-L296), [atribuição](../../apps/api/internal/settings/roles.go#L373-L485). |
| Permissões individuais | `GET/PUT/DELETE /v1/settings/users/{id}/permissions` | `A+T` | Alvo da organização ativa | `permissions_manage`; `PUT/DELETE` não alteram alvo `owner`/`admin`; gestor não privilegiado não altera a si mesmo nem concede permissão que não possui | Lê o conjunto efetivo; `PUT` substitui overrides e `DELETE` restaura herança, com evento de recarga de acesso. [Rotas](../../apps/api/internal/app/routes.go#L549-L551), [regras](../../apps/api/internal/settings/user_permissions.go#L22-L169), [delegação](../../apps/api/internal/settings/user_permissions.go#L298-L335). |
| Catálogo de permissões | `GET /v1/settings/permissions` | `J+T` | Não exige organização na rota | Sem `permissions_manage` | Retorna somente catálogo estático. [Rota](../../apps/api/internal/app/routes.go#L548), [repositório](../../apps/api/internal/settings/roles.go#L54-L67). |
| SuperAdmin global | `GET/PATCH/DELETE /v1/admin/users[/{id}]`, `POST /v1/admin/users/{id}/reset-password`; `GET/POST/PATCH/DELETE /v1/admin/organizations[/{id}]` e rotas administrativas de acesso/módulos | `A+T` | Pode operar globalmente sem membresia da organização alvo | `adminContext` exige `IsSuperAdmin`, derivado de `public.users.role = 'super_admin'` e perfil ativo; permissão de tenant não substitui esse papel | Lista/edita usuários globais, `DELETE` apenas desativa usuário, reset dispara e-mail de recuperação; administra organizações. [Rotas](../../apps/api/internal/app/routes.go#L308-L318), [guard](../../apps/api/internal/admin/handler.go#L918-L928), [usuários](../../apps/api/internal/admin/repository.go#L1828-L1874), [origem do papel](../../apps/api/internal/tenant/repository.go#L98-L121). |

## Revisões e validação

### P03 em 1 de dezembro de 2026

Equipe envia apenas `role` ou `is_active`. Convites continuam pelo fluxo
de convites. A suspensão da conta continua no admin global. A operação
do tenant trava primeiro a conta e depois o vínculo atual. O estado
global da conta continua separado da atividade do vínculo. O evento
`access.membership.changed` usa a atividade do vínculo gravado. O campo
`is_active` da resposta mantém a atividade efetiva para a tela de equipe.

A suíte Go de usuários passou com uma fixture PostgreSQL 18.6 em memória.
O ensaio cobriu dois vínculos, atividade global separada, rejeição de
payload legado e operações simultâneas de perfil e vínculo. A mesma
fixture confirmou que omitir WhatsApp mantém o valor e que `null` limpa.
As suítes Go de configurações e admin, os 11 testes OpenAPI e os 7 testes
de validação do cliente também passaram. Os testes de integração
opcionais que exigem o schema completo ficaram fora dessa fixture.

Na publicação, confirme em homologação uma identidade sintética com dois
vínculos. Verifique a resposta tipada a um payload legado, uma alteração
de vínculo na organização secundária e uma edição legítima do perfil.
Se for preciso reverter a interface, preserve o bloqueio de perfil no
endpoint de gestão. A correção local dispensa migração de banco.

### P09 em 1 de dezembro de 2026

Uma sessão normal exige JWT válido, `exp` futuro, linha correspondente
em `auth.sessions` e `not_after` futuro ou nulo. As rotas com contexto
de organização também conferem a conta, o vínculo e as permissões
exigidas. Métodos de recuperação seguem para a troca de senha com a
mesma validade da sessão. Os callbacks públicos e jobs autenticados
como serviço usam suas autoridades próprias. [Guard HTTP](../../apps/api/internal/httpserver/active_session.go) · [Consulta da sessão](../../apps/api/internal/app/auth_sessions.go)

| Superfície | Sessão ativa | Revogada ou `not_after` vencido | JWT vencido | Vínculo inativo |
| --- | --- | --- | --- | --- |
| Go, incluindo presença da organização, troca de organização e registro/listagem Web Push | Prossegue ao guard de tenant e permissão | HTTP 401 antes do handler | HTTP 401 | O guard de tenant recusa o acesso |
| SSE Go | Abre no tenant resolvido, revalida a sessão antes de entregar eventos e a cada minuto ocioso | Encerra na próxima revalidação | Encerra no vencimento do JWT | Bloqueia na admissão. A revogação dirigida fecha um stream aberto |
| Data API autenticada de módulos e tokens push | Mantém as leituras permitidas pela RLS de vínculo existente | Zero linhas para o usuário | Zero linhas | A RLS de conta e vínculo recusa a leitura |
| Data API de atividades de presença | Mantém o contrato de visita do usuário na organização | A política de sessão existente impede acesso | A política de sessão existente impede acesso | As políticas de associação continuam exigidas |

O navegador grava a atividade de presença em `user_activity_sessions`.
O CRM gerencia dispositivos push e módulos pelas rotas Go. O job
`send-push-notification` usa a conta de serviço para consultar
`push_tokens`. A API pública e os runtimes de automação e Google
Calendar consultam `organization_modules` com cliente de servidor.
A política de missões de gamificação também usa `organization_modules`
como predicado sob RLS. Por isso a migração conserva leituras
autenticadas válidas e grants de serviço. [Migração](../../supabase/migrations/20261201151103_require_active_session_for_module_and_push_reads.sql)

Aliases do mesmo override convergem para a chave canônica. Se valores
antigos discordarem, o `false` prevalece. Implicações de outras
permissões preservam a negação explícita. Escritas atuais seguem
rejeitando conflitos e gravando chaves canônicas. O conjunto de
owner/admin continua com o wildcard do contrato atual. A incidência
histórica em ambientes implantados depende de uma consulta agregada
por chave canônica com valores distintos. [Catálogo](../../apps/api/internal/permissions/catalog.go)

Passaram a suíte Go de sessão, recuperação e SSE, os testes das rotas
protegidas, a paridade de aliases em cache frio, cache quente e
transação e as 25 asserções pgTAP no PostgreSQL 18.6 descartável. A
consulta persistida do Go também foi reproduzida para sessão ativa,
expirada, revogada e pertencente a outro usuário.

Na homologação, confirmar o `not_after` no catálogo, as políticas
restritivas e os consumidores dependentes. Repetir a matriz com JWTs e
sessões sintéticas em Go, Data API e SSE. Conferir o cadastro e a
desativação de push, a recuperação, o login e a troca de organização.
Acompanhar HTTP 401/403 por rota e os contadores internos SSE
`inactiveSessionChecks` e `sessionCheckErrors`. A entrega da revogação
em canais Supabase abertos e a pressão de consultas em SSE serão
medidas nos canários de versão e capacidade. A reversão precisa manter
a recusa de credenciais expiradas ou revogadas.

### P15 em 1 de dezembro de 2026

| Operação | Autorização e escopo | Campos ou efeito |
| --- | --- | --- |
| Financeiro, DRE e analytics financeiros | Sessão ativa, organização selecionada presente em `FINANCIAL_ORGANIZATION_IDS` e `financial_view` ou `financial_manage` conforme a operação | O ID determina o acesso antes da permissão da função. Nome da organização e apelidos têm efeito apenas na exibição. |
| `GET /v1/users` | Sessão e organização ativas | Membros ativos. Retorna `id`, `name`, `avatar_url`, `role` e `is_active`. |
| `GET /v1/users?include_inactive=filters` | Sessão e organização ativas com `lead_view_all`, `lead_view_team` ou `property_view`. O escopo de equipe continua sendo aplicado onde exigido. | Mesmos cinco campos, incluindo membros inativos correspondentes ao filtro. |
| `GET /v1/users?include_inactive=true` | Sessão e organização ativas com `users_manage` | Visão de equipe com e-mail, WhatsApp e organização base quando existentes. |
| `POST /v1/users/import-assignees/resolve` | Sessão e organização ativas com `lead_import` e `lead_operate` | Até 100 e-mails enviados no corpo. A resposta, na mesma ordem, contém apenas UUID para membro ativo com correspondência única ou `null`. |

Os seletores usados por Pipeline, Agenda, Contatos, WhatsApp, Automações,
imóveis, equipes e integrações passam a usar nome, avatar e ID. A gestão de
equipe mantém a busca por e-mail dentro da visão restrita. A importação de
contatos continua aceitando nome único, ID explícito e e-mail informado no
CSV. Para novas planilhas, o modelo usa ID de usuário. Consultas em cache
distinguem organização, usuário autenticado e tipo de catálogo.

O contrato, o procedimento de ativação e os canários estão no
[runbook de Financeiro e seletores](../runbooks/financial-entitlement-and-user-pickers.md).

### Evidência histórica
- **Superfícies diretas do banco:** a matriz de Go não governa PostgREST/Data API. Há migrations locais para retirar escrita direta nas tabelas de RBAC, módulos de organização e push tokens, preservando as leituras existentes sob RLS, além de restringir permissões legadas de leitura a membresia/cargo ativos e à organização correta. O teste pgTAP de módulos e push tokens passou com 17 asserções numa transação revertida no Supabase local; a migration não foi aplicada. A aplicação remota e o conjunto completo de grants/RLS para convites e membresias não foram verificados. [RBAC](../../supabase/migrations/20261009030511_harden_rbac_data_api_writes.sql#L1-L28), [módulos e push](../../supabase/migrations/20261009061817_restrict_module_and_push_token_data_api_writes.sql#L1-L23), [teste](../../supabase/tests/module_push_backend_gateway_security.test.sql#L1-L194), [permissões legadas](../../supabase/migrations/20261009034132_scope_legacy_permission_helper_to_active_membership.sql#L1-L59).
- **Prova operacional:** o teste de hierarquia de cargos passou em PostgreSQL descartável. Um smoke SQL da nova função de permissões passou em PostgreSQL descartável, incluindo cargo e atribuição inativos, escopo entre organizações e negação individual de `lead_view_all`. O replay local completo do Supabase parou em `20260921115616_add_silent_historical_lead_import.sql`, antes das novas migrations; por isso pgTAP completo, Data API HTTP com JWT reais, E2E e canários de produção continuam sem comprovação.
