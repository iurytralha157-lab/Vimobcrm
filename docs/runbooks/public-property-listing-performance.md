# Desempenho da listagem pública de imóveis

O total e a página usam o mesmo snapshot do PostgreSQL e a mesma
seleção de elegibilidade. O conjunto ordenado usa apenas ID, data de
criação e destaque. A API materializa o JSON público somente para os
itens paginados. A ordenação permanece destaque, data de criação e
ID, todos decrescentes. Uma página vazia mantém o total do filtro.

O snapshot publicado governa os campos públicos. Enquanto o imóvel
estiver elegível para a compatibilidade legada, a leitura pode usar
os campos públicos da linha. Um registro explícito de despublicação
impede a queda para a flag legada. A organização também participa do
join que monta os objetos da página. A consulta de filtros materializa
cinco valores públicos por imóvel e exclui o restante da linha.

No ensaio local de 1/12/2026, 32 mil imóveis em duas organizações
exercitaram primeira página, cidade, offset 7.000, página vazia e
despublicação. `EXPLAIN (ANALYZE, BUFFERS)` registrou 139.134 buffers
somando a contagem e página iniciais anteriores e 69.771 na consulta
unificada. Os 1.541 blocos temporários lidos na página profunda saíram
da execução medida. O ensaio comparou os objetos, o total e a ordem.

Antes de promover, repita a medição com os filtros do canário, meça
p95 e uso do pool na API, e confira a despublicação através da rota
pública e de eventuais caches no ambiente. O candidato usa os índices
atuais e mantém o contrato de paginação por offset.
