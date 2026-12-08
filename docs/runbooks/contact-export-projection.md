# Exportação de contatos com projeção de identidade

Quando o usuário desliga campos dinâmicos e seleciona apenas ID, nome,
telefone, e-mail, criação ou atualização, o cliente pede a projeção
`identity`. O servidor exige a mesma permissão de exportação e usa os
mesmos filtros e regras de visibilidade. O caminho reduzido lê apenas
os campos de identidade e as datas. A ordenação por criação e ID,
a contagem e a verificação final de versão continuam valendo.

CSV e XLSX usam a mesma projeção. Exportações com campos dinâmicos,
Meta, pipeline, etiquetas ou outras colunas mantêm o caminho completo
com as restrições do P01. A API anterior continua respondendo pelo
caminho completo caso receba o parâmetro novo.

O teste de serialização compara os bytes com conteúdo sintético e
verifica acentos, datas, versão e ausência de metadados no caminho
reduzido. Antes de publicar, compare p95, bytes e CPU por filtro e volume
com os logs de etapa do P04. O digest continua percorrendo o conjunto
filtrado em cada página. A decisão sobre usar um job e Storage exige
medir o custo residual e a taxa de conflitos sob edição concorrente.
