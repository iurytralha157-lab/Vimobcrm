# Piloto de chamadas de WhatsApp com Evolution Go 0.7.3

O piloto usa uma sessão pareada para mensagens e chamadas de voz individuais. O MeowCaller é ligado ao cliente WhatsMeow da instância antes da conexão. O navegador abre uma conexão de áudio temporária, autorizada pelo CRM para aquela chamada.

Valide primeiro com API, banco e Storage isolados, uma organização e dois aparelhos de teste. Use o pareamento criado pelo fluxo normal de sessões do Vimob. Em produção, o canário exige autorização explícita por configuração e aceita um único ID de sessão do CRM.

## Imagem da Evolution Go

A imagem fixa o commit oficial 0.7.3 e aplica os patches de mídia, inicialização e conexão da Vimob antes do patch de voz. Execute na raiz do checkout do piloto.

~~~powershell
docker build -f deploy/evolution-go-hardened/Dockerfile -t vimob/evolution-go:0.7.3-vimob.calls.4 .
~~~

| Variável da Evolution Go | Valor no piloto |
| --- | --- |
| EVOGO_CALLS_ENABLED | Inicialmente false. Use true quando a instância de teste existir. |
| EVOGO_CALLS_INSTANCE_IDS | ID exato da instância na Evolution Go. |
| EVOGO_CALL_MEDIA_HMAC_SECRET | Chave aleatória de pelo menos 32 bytes, compartilhada com a API. |
| EVOGO_CALL_MEDIA_ORIGINS | Origem HTTPS exata do navegador do CRM de teste. |
| EVOGO_CALL_RECORDING_DIR | Diretório privado em volume próprio. |
| EVOGO_CALL_RECORDING_RETENTION_HOURS | Retenção da cópia na Evo, sete dias por padrão. |

Configure a instância de teste para tocar e o webhook para apontar para a API isolada. Use HTTPS no endpoint de mídia. No piloto executado na própria máquina, a API em modo development também aceita 127.0.0.1 com porta explícita e o navegador precisa abrir o CRM em 127.0.0.1. Exclua o parâmetro token dos logs de acesso do WebSocket /call/media.

## Configuração do CRM

1. Use o schema do CRM e a migration `20261129162316_whatsapp_calls_contacts.sql` no banco isolado. Confira as permissões de `whatsapp_calls` e o bucket privado `whatsapp-call-recordings` antes de habilitar a API.
2. Aponte EVOLUTION_GO_API_URL e EVOLUTION_GO_API_KEY para o provedor isolado. Defina EVOLUTION_GO_CALL_PILOT_SESSION_ID com o UUID da conexão no Vimob e EVOLUTION_GO_CALL_MEDIA_HMAC_SECRET com a chave compartilhada. Mantenha API_BACKGROUND_WORKERS_ENABLED e WHATSAPP_WEBHOOK_WORKER_ENABLED ligados neste ambiente isolado.
3. Depois de parear e trocar mensagens, habilite whatsapp_calls_enabled em advanced_settings somente na sessão de teste. Habilite o motor de voz para o ID correspondente na Evo e reinicie a Evo com a mesma base de autenticação.
4. Configure NEXT_PUBLIC_EVOLUTION_GO_CALL_MEDIA_HOSTS com o host exato da Evo no build Web. No piloto local, informe 127.0.0.1:33283. Use o dono da conexão, com permissão de operar o WhatsApp e atendimento iniciado para conversas vinculadas a um lead.

A API emite um ticket de áudio de 30 segundos, vinculado à chamada, à instância e ao operador. O provedor valida o ticket e a origem do navegador. A fila de gravações lê somente a sessão do piloto. O CRM emite URLs assinadas de gravação após verificar a organização, o dono da sessão e a visibilidade do lead.

## Aceite em dois aparelhos

1. Envie e receba mensagens pela sessão pareada. No CRM, ligue para o outro aparelho e confirme que ele toca e que os dois lados se ouvem.
2. Ligue do outro aparelho e atenda no CRM. Confira os estados, o encerramento e uma linha por chamada no histórico. Use áudio de teste consentido. Aguarde a transferência e ouça os dois canais da gravação pelo CRM.
3. Reinicie a Evo mantendo a base da sessão. Sem ler outro QR, confirme a reconexão, a troca de mensagens e uma nova chamada com áudio nos dois sentidos.
4. Verifique que outro operador e outra organização ficam sem acesso ao áudio, à gravação e aos comandos da chamada.

Ao desligar pelo Vimob, o histórico passa para **Ligação encerrada** assim que o provedor envia o comando e fecha a sessão de áudio local. Quando o outro aparelho desliga, o histórico é atualizado pelo evento de encerramento do WhatsApp.

Para interromper o piloto, desligue EVOGO_CALLS_ENABLED e desabilite whatsapp_calls_enabled na sessão de teste. Preserve os registros até conferir o histórico e a gravação.

## Promoção para uma conexão em produção

Valide o conjunto de Web, API, schema e provedor em homologação com uma conexão de teste. Confira o digest do provedor ativo, a imagem de cada réplica, as sessões conectadas e a situação do ledger no ambiente de destino. Siga [Canary e rollback do WhatsApp](../deploy-portainer.md#canary-e-rollback-do-whatsapp) para conferir as imagens e a compatibilidade das filas.

Selecione a conta de teste pelo dono e pela organização. Configure `EVOLUTION_GO_CALL_PRODUCTION_CANARY=true`, o UUID exato em `EVOLUTION_GO_CALL_PILOT_SESSION_ID` e o endereço público HTTPS em `EVOLUTION_GO_CALL_MEDIA_PUBLIC_URL`. Use o ID correspondente da instância em `EVOGO_CALLS_INSTANCE_IDS`, restrinja `EVOGO_CALL_MEDIA_ORIGINS` à origem HTTPS do CRM e confira que o Web foi compilado com o host público em `NEXT_PUBLIC_EVOLUTION_GO_CALL_MEDIA_HOSTS`. A chave que assina os tickets fica na API e no provedor. Confira que o proxy faz o upgrade do WebSocket sem gravar o ticket nos logs.

Antes, durante e depois de uma chamada, envie mensagens de teste pelos dois aparelhos. Confira a entrega no destinatário e a entrada no histórico da mesma conversa. Valide áudio nos dois sentidos, desligamento pelos dois lados, as duas faixas da gravação e a reconexão da mesma sessão. Use outra conexão de teste para verificar que ela continua operando mensagens sem voz habilitada.

Se o canário afetar mensagens, desabilite `whatsapp_calls_enabled` na sessão do teste para impedir novas chamadas. Preserve as gravações e os dados de mensagens e use o plano de reversão compatível com as versões e filas do ambiente.
