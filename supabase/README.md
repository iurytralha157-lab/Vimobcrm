# Fluxo de banco de dados do Supabase

Este projeto usa migrations imperativas e incrementais. O projeto remoto de
produção é `iemalzlfnbouobyjwlwi` (`Vimob`).

## Contrato de diretórios

- `migrations/`: mudanças de schema e de dados duráveis que precisam ser
  executadas em todos os ambientes. Crie arquivos somente com
  `supabase migration new <nome>`.
- `legacy-migrations/`: cadeia anterior à baseline de 2026-07-22. É um arquivo
  histórico e nunca deve ser executado automaticamente.
- `reconciliation/`: manifestos, evidências e roteiro protegido do reparo do
  ledger remoto.
- `tests/`: testes de contrato em pgTAP e SQL. Arquivos de teste nunca fazem
  parte do histórico de migrations.
- `cutovers/`: operações de produção pontuais e protegidas. São aplicadas
  somente por meio de um roteiro de implantação, nunca por um `db push` comum.
- `drafts/`: trabalho ainda em revisão. Um rascunho deve ser promovido para uma
  migration recém-gerada ou removido; nunca deve ser executado diretamente.
- `functions/`: Edge Functions do Supabase e suas configurações.

## Regras

1. Nunca edite, renomeie, unifique ou remova uma migration que já faça parte do
   histórico canônico de algum ambiente, exceto dentro de uma reconciliação
   formal com backup, baseline validada e reparo documentado do ledger.
2. Nunca execute `db push` enquanto `supabase migration list --linked`
   apresentar uma divergência sem explicação.
3. Prefira `db push` para migrations revisadas. Se uma alteração de schema for
   executada por outra ferramenta, reconcilie imediatamente sua versão; não
   deixe a mesma migration registrada com um segundo timestamp.
4. Visualize o trabalho remoto com `supabase db push --dry-run`.
5. Valide a cadeia completa com `supabase db reset` e os testes SQL antes de
   enviar mudanças para produção.
6. Mantenha instaladores específicos de clientes e correções avulsas de dados
   fora de `migrations/`. Preserve o roteiro somente enquanto a operação
   estiver ativa e remova-o depois de verificar o resultado.

## Gate local de integridade

`migrations.source-lock.json` registra o SHA-256 normalizado de cada migration
ativa. O gate não consulta nem altera banco algum; ele detecta migration vazia,
nome ou timestamp inválido, descrição repetida, arquivo removido, migration
nova ainda não revisada e alteração retroativa no conteúdo.

Execute antes de abrir um PR:

```sh
node scripts/supabase/verify-migrations.mjs
node scripts/supabase/verify-edge-functions.mjs
```

Depois de criar uma migration exclusivamente com
`supabase migration new <nome>`, revise o SQL e atualize deliberadamente o
lock no mesmo PR:

```sh
node scripts/supabase/verify-migrations.mjs --write
```

Uma alteração no lock torna a mudança visível na revisão, mas não prova que o
ledger local ou remoto esteja reconciliado. `migration list`, reset descartável,
pgTAP e o roteiro de produção continuam obrigatórios.

O [preflight de compatibilidade](../docs/runbooks/release-compatibility.md)
coleta catálogo e ledger em transação de leitura e registra seus resultados
separadamente. Uma divergência mantém a promoção bloqueada e deve ser
investigada pelo fluxo de reconciliação.

Para uma instalação local nova, a cadeia literal contém precondições de dados
e cutovers históricos que não existem em banco vazio. A baseline formal local
em [`reconciliation/local-bootstrap/README.md`](reconciliation/local-bootstrap/README.md)
preserva o histórico e seus hashes, verifica equivalência de schema/permissões
e usa ledger próprio: `baseline-equivalent` é distinto de `forward-executed`.
Valide suas fontes com `node scripts/supabase/verify-local-schema-baseline.mjs`
antes do restore local. Essa alternativa não repara o ledger remoto e não
declara execução literal das migrations históricas.

Para o analytics do site, siga também o roteiro de rollout migration-first em
[`docs/runbooks/site-analytics-release.md`](../docs/runbooks/site-analytics-release.md).

## Bloqueio de segurança atual

Ainda não execute `supabase db push`. A baseline foi validada, mas o ledger de
produção ainda contém as 444 versões antigas. Consulte
`AUDITORIA_SQL_2026-07-22.md`, `reconciliation/README.md` e
`migration-history-aliases.json`.

Documentação relevante do Supabase:

- https://supabase.com/docs/guides/deployment/database-migrations
- https://supabase.com/docs/reference/cli/supabase-migration-list
- https://supabase.com/docs/reference/cli/supabase-migration-repair
