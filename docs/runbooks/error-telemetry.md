# Telemetria de erros e correlação

O cliente envia classe do evento, severidade, status HTTP, método, template
de rota retornado pela API, fase, duração e identificador da requisição.
Erros de renderização e Realtime usam categorias fixas. A API aceita o
formato legado de entrada e mantém apenas a projeção autorizada. Ela
resolve templates no roteador, gera o agrupador a partir dos campos
classificados e descarta URLs, query strings, fragmentos, mensagens
livres, stack, user agent e mapas legados de contexto.

Para investigar, use o `X-Request-ID` recebido do Go e o período do evento
para localizar o log HTTP da mesma requisição. O log de tenant registra
`resolve_failed` com classe da causa. A exportação registra o início da
requisição e a escrita da resposta. Uma leitura interrompida produz
`cancelled` ou `response_write_failed`, conforme o ponto da falha. A
escrita de uma resposta de página é uma evidência do servidor. A criação
do arquivo e a conclusão do download pertencem ao navegador.

O acesso a eventos continua no painel de superadmin. Para avaliar a
retenção, a Plataforma deve levantar contagens e datas por classe e
adotar uma janela aprovada com os responsáveis. Registros existentes
exigem uma decisão separada de retenção ou redação.

Publique primeiro a projeção do servidor. Em homologação, valide um pedido
sintético com um marcador inserido no caminho, filtro e erro. Confirme
que a telemetria e o destino de logs mantêm apenas o identificador,
template e classe esperados. Em seguida, repita com o cliente candidato,
uma falha de tenant e o cancelamento de uma página de exportação.
