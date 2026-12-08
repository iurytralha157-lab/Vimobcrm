# Mapeamento de formulários Meta Lead Ads

## Configuração

Em **Integrações > Meta > Formulários**, escolha uma pergunta para cada campo
singular do CRM. Nome, e-mail, telefone, mensagem, cargo, empresa, cidade e
bairro recebem no máximo uma origem definida. **Campo extra** e **Ignorar**
podem ser usados em várias perguntas.

O mapa do formulário substitui o padrão da integração por chave externa.
As chaves são comparadas sem diferença de caixa ou espaços nas bordas.
A opção **Ignorar** pode cancelar um padrão herdado. Ao salvar, a API
valida os dois mapas em conjunto e devolve HTTP 409 com o código
`meta_form_mapping_conflict` e as perguntas em conflito. O editor mantém
o rascunho, destaca as perguntas e permite corrigir o destino, inclusive
quando uma chave herdada ficou fora da lista de perguntas carregadas.
Este check usa a configuração armazenada e o rascunho, sem consultar
o provedor durante a gravação.

## Formulários legados e reentradas

O recebimento avalia as respostas de um formulário sem depender da ordem.
Um mapeamento explícito tem prioridade sobre a inferência. Dentro do mesmo
nível, uma origem padrão de e-mail ou telefone tem prioridade sobre
uma origem genérica. Para o nome, `full_name` e `nome_completo` têm
prioridade entre origens do mesmo nível. Perguntas ignoradas ficam fora
da projeção. Quando duas origens válidas de mesma prioridade oferecem
resultados diferentes, o destino fica ausente da projeção e vai para revisão.
O formulário novo sugere somente origens padrão, uma por destino.

A entrada guarda as respostas recebidas e os destinos em revisão em
`meta_mapping_review_fields`. O marcador guarda os nomes dos destinos,
sem valores de resposta. Se o nome ficar indeterminado, o recibo continua
pendente para revisão do mapa. O worker não cria contato a partir do nome
padrão nesses casos. Um recibo já concluído permanece idempotente. Na
reentrada e no enriquecimento, o CRM preserva o nome existente, e-mail
preenchido em formato utilizável e telefone preenchido. Os novos valores
do formulário seguem disponíveis nas respostas da entrada.

## Diagnóstico e publicação

1. Conferir os mapas da integração e do formulário preservando a organização
   e a página de origem. Comparar contagens de destinos e usar exemplos
   sintéticos no diagnóstico. Evitar copiar respostas de leads para tickets
   e logs.
2. Corrigir no editor os mapeamentos conflitantes. Verificar nome, e-mail
   e telefone com duas ordens do mesmo formulário e conferir que o CRM
   manteve a identidade de um contato já registrado na reentrada.
3. Validar o worker Go candidato antes de atualizar a Web. Em homologação,
   conferir o erro tipado, a operação com formulário simples e a permanência
   dos recibos que ainda exigem revisão. A versão anterior do editor
   continua podendo corrigir um campo conhecido e receber o erro genérico
   da API.
4. Se houver indício de nomes trocados em entradas anteriores, delimitar o
   período e comparar por organização e formulário. Qualquer ajuste no
   histórico é uma operação separada, com validação do titular e da
   evidência de origem.
