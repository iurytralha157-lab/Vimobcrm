# Retirada do proxy legado de gravações

O checkout atual não tem chamadas mantidas a `telephony-recording-proxy`.
O hook antigo de URL de gravação exibe indisponibilidade localmente. O
schema versionado contém `telephony_calls`, mas o proxy dependia de
metadados de Storage e de uma tabela de auditoria que o schema não fornece.
A fonte candidata responde HTTP 410 sem autenticar, procurar gravações
ou consultar o Storage.

Antes de publicar, confirme tráfego real nos gateways e o consumidor
suportado de gravação da telefonia atual. Entregas legadas a migrar
precisam de prova de sessão ativa, vínculo da organização, autorização
sobre a chamada, auditoria e acesso à gravação. A retirada depende de
publicar e confirmar o substituto quando um consumidor externo for
encontrado. Preserve as gravações e os recibos existentes.
