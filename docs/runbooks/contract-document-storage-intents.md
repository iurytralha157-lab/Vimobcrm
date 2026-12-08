# Intenções de anexos de contratos do Financeiro

Cada upload registra uma intenção de Storage antes de enviar os bytes.
O novo caminho do objeto usa identificador aleatório e extensão. O nome
original permanece na referência autorizada do contrato. A confirmação
da intenção de upload e a referência do anexo são gravadas na mesma
transação. Se o resultado do commit for incerto, o objeto permanece
disponível para verificação.

Na exclusão, a remoção da referência e o registro da intenção ocorrem
na mesma transação. Só depois o Go remove o objeto. Uma falha confirmada
mantém a compensação existente, que restaura a referência quando o
objeto continua disponível. Uma falha ambígua conserva a intenção.

Ao excluir um contrato rascunho, o Go registra uma intenção de exclusão
por caminho de anexo válido na mesma transação que remove o contrato.
Caminhos repetidos geram uma única intenção. A prévia passa a identificar
os objetos desse contrato depois da carência de 15 minutos. O Storage
conserva os objetos até a reconciliação autorizada.

O bucket privado `contract-documents` é operado pelo Financeiro via Go,
usando a credencial de serviço do Storage. Leitura pela interface passa
pela verificação de permissão do Financeiro e pela emissão de URL assinada
de 60 segundos. A migração remove as políticas antigas de leitura,
inclusão e exclusão direta pelo papel autenticado.

A Data API continua aplicando a política de leitura por organização
em `public.contracts`. A gravação passa pela API Go do Financeiro.
A migração revoga escrita direta na tabela e nas suas colunas para
`anon` e `authenticated`. As rotinas de referência e comissão
continuam como gatilhos do banco pertencentes ao papel `postgres`.

A função privada `preview_contract_document_storage_intents(org, limit)`
lista intenções vencidas e não confirmadas da organização. A saída usa
ID da intenção, hash do caminho, operação e classificação. Uma
referência válida exige preservação. Metadados Storage sem referência
exigem confirmação adicional da existência física e da ausência de
upload corrente. A prévia apenas consulta o catálogo e pode ser
repetida com segurança.

Publique a migração `20261201152659` antes do produtor Go. Confira
a tabela e permissões de SELECT, INSERT e UPDATE do papel da API no
preflight P06. Verifique também o SELECT em `storage.objects` para o
papel de prévia. Em homologação, use um rascunho sintético para conferir
upload, URL assinada, exclusão pelo Financeiro, bloqueio de acesso direto
ao bucket e prévia das intenções após excluir o rascunho. Confira a leitura
autorizada por organização e o bloqueio de escrita direta na Data API.
Crie e ative um contrato sintético pelo Go para conferir as referências e
comissões no mesmo fluxo. A execução automatizada de exclusão depende de
prévia, prova de ausência de referência e autorização operacional específica.
