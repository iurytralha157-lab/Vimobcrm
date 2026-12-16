# Clique na notificação

## Objetivo

Tocar em uma notificação push leva direto ao destino dela (o card do lead, a
tarefa, a conversa do WhatsApp, a automação), **na organização que mandou o
aviso**, sem passar pelo seletor de organização. Se for preciso entrar na
conta, depois do login a pessoa cai no destino da notificação, não na página
inicial.

## Como funciona

- Todo push leva dois dados a mais: `organization_id` e `notification_id`.
- O destino aberto pelo toque é o link da notificação com
  `?organization=<id>&notification=<id>`.
- Ao abrir um link assim, o CRM:
  1. troca para a organização do link, se a pessoa faz parte dela, sem mostrar
     o seletor (uma tentativa por link);
  2. marca a notificação como lida;
  3. tira os dois parâmetros do endereço.
- **Sem sessão**: o destino fica guardado no aparelho por até 10 minutos. O
  login leva direto a ele. Se quem entrou é outra pessoa, o destino guardado é
  descartado.
- **Seletor de organização**: quando o link aponta para uma organização da
  própria pessoa, o seletor escolhe sozinho e segue para o destino.
- **Não faz mais parte da organização**: aviso "Você não faz mais parte da
  organização que enviou este aviso." e a pessoa vai para Notificações.
- **A troca de organização falhou**: aviso "Não foi possível abrir a
  organização deste aviso. Tente de novo." e a pessoa vai para Notificações.
- Notificação de WhatsApp de outra organização abre a conversa na organização
  que avisou; a permissão conferida é a de lá, pela API.

## Onde fica

| Parte | Lugar |
|---|---|
| Dados do push | `apps/api/internal/leads/notification_delivery_clients.go` (`newPushPayload`, `clickData`) |
| Link | `lib/notification-link.ts`, `lib/notification-routing.ts` |
| Push do navegador | `public/sw.js` |
| Toque no aplicativo | `components/features/notifications/NativeNotificationTapBridge.tsx`, `lib/native-notification-tap.ts` |
| Destino guardado | `lib/pending-notification-destination.ts` |
| Troca de organização e leitura | `components/shared/layout/AppLayout.tsx` |
| Seletor e login | `components/features/auth/screens/SelectOrganizationScreen.tsx`, `components/features/auth/login-form.tsx`, `lib/auth/post-login-destination.ts` |

O ouvinte do toque no aplicativo saiu de `hooks/use-push-notifications.ts`
(que agora só registra o aparelho) e fica acima do login e do seletor, para
funcionar também quando a pessoa ainda não entrou.

## Testes

- `apps/api/internal/leads/notification_push_click_data_test.go`
- `lib/notification-link.test.ts`, `lib/pending-notification-destination.test.ts`,
  `lib/native-notification-tap.test.ts`, `lib/notification-routing.test.ts`,
  `lib/auth/post-login-destination.test.ts`
- `scripts/tests/pwa-push-service-worker.test.mjs`
- `hooks/native-push-action.test.mjs`, `hooks/push-device.runtime.test.mjs`
- `components/shared/layout/notification-destination.runtime.test.mjs`
  (navegador, com a tela real do CRM, do seletor e do toque)

## Limites conhecidos

- Nada disto foi conferido em um celular de verdade. A casca do aplicativo
  (Android/iPhone) não está neste repositório; o que foi testado é o código
  web que ela carrega.
- Notificações enviadas antes desta versão não levam a organização: o toque
  nelas continua como era.
- Um toque feito quando a sessão mudou no meio do caminho navega como a pessoa
  que está logada; a API continua decidindo o que ela pode abrir.
