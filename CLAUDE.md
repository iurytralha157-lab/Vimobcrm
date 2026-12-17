@AGENTS.md

## Padrão de páginas e formulários

Regras fechadas pelo dono do produto. O código das telas-modelo é a fonte da
verdade: em dúvida, copie o que elas fazem.

### Telas-modelo

1. **Página de edição/configuração**, em Configurações › Site:
   - `components/features/site/editor/site-editor-ui.tsx` (as peças ficam em `components/shared/settings-ui/settings-ui.tsx`, para outras telas usarem): classes e peças
     (`SEC`, `SI`, `ST`, `SS`, `FL`, `IN`, `SELECT`, `TEXTAREA`, `ROW`, `B`,
     `B_P`, `B_W`, `B_SM`, `B_I`, `Section`, `Field`, `TextField`,
     `SelectField`, `AreaField`, `Toggle`, `ToggleRow`, `Seg`, `Badge`,
     `useConfirm`, `UploadDrop`).
   - `components/features/site/editor/SiteEditorScreen.tsx`: página, cabeçalho
     (ícone, título e botão "Salvar alterações" com o aviso "Alterações não
     salvas"), menu lateral de seções e fluxo de salvar.
   - `components/features/site/editor/SiteEditorSections.tsx` e
     `SiteEditorLists.tsx`: conteúdo das seções e das listas.
2. **Formulário em pop-up**, no novo lead:
   - `components/features/leads/CreateLeadDialog.tsx`: cabeçalho, navegação por
     partes e rodapé.
   - `components/features/leads/lead-form/LeadFormSection.tsx` e
     `Lead*Fields.tsx`: seção recolhível e medidas forçadas nos controles
     (`LEAD_FORM_CONTROLS`, `LEAD_FORM_OPTIONS`).
3. **Exemplo já feito neste padrão**, no cadastro de imóvel:
   `components/features/properties/property-form/PropertyFormPage.tsx`. Use
   `AppLayout` com `disableMainScroll`, uma barra própria (título e salvar) e um
   bloco separado com o menu lateral e o conteúdo, cada um com rolagem interna.

### Medidas

| Elemento | Fonte |
| --- | --- |
| Título de página e de pop-up | 14px |
| Título de seção | 13px |
| Texto de campo, de linha e de opção | 12px |
| Rótulo | 11px |
| Botão pequeno e chip | 11px |
| Subtítulo e ajuda | 10px |

- **Alturas:**
  - campo, seletor e botão padrão: 34px;
  - botão pequeno e chip: 28px;
  - linha: no mínimo 42px.
- **Arredondamento:**
  - 6px em campos, botões e linhas;
  - 8px em seções e na página.
- **Espaçamento:**
  - 10px entre campos;
  - 14px entre seções.

### Cores e aparência

- O laranja Vimob é `#ff4529`.
- Os blocos de ícone e os botões de ação usam laranja a 50%
  (`rgba(255,69,41,.5)`), **sempre com fonte branca, nunca preta**. Ao passar o
  mouse, ficam em laranja 100% e a fonte continua branca.
- Seções em cinza `#f4f5f6`; campos e linhas em branco.
- Use pouco preto. Sem borda e sem sombra. Fontes finas (`font-light`; use
  `font-normal` só em títulos).

### Consistência

- Dentro de um bloco, todos os campos têm a mesma altura e a mesma fonte.
- A lista de opções nunca tem fonte maior que a do campo. Listas que abrem fora
  da seção levam 12px explicitamente, como faz `LEAD_FORM_OPTIONS`.

### Estrutura da página

- A barra de ferramentas da página fica num bloco próprio, separado do bloco de
  conteúdo.
- O conteúdo vai até o fim da página, com rolagem interna.
- Em tela que já existe, mantenha a estrutura e só refine para este padrão. Não
  redesenhe do zero.

### Comportamento

- Todo botão ou controle que aparece na tela funciona. Nada fica travado nem
  serve de enfeite: ou ele salva de verdade, ou não aparece.
- O que é obrigatório para publicar no site é obrigatório antes de salvar.

### Celular (abaixo de 768px)

- Campos com 44px de altura.
- Campos de digitar com fonte de 16px, para o iOS não dar zoom no foco.

### Fronteiras entre módulos

- Um módulo não importa peças de outro: o CI barra isso em "domain import
  boundaries". Copie as constantes para dentro do módulo, como faz
  `PropertyFormPage.tsx`.

### Fluxo de trabalho

- Trabalhe sempre na branch `main`.
- Commit e push só com o OK do dono. Nunca faça deploy.
- Depois de mudar qualquer arquivo de tela ou de teste, regenere os
  inventários:
  - `node scripts/audits/inventory-crm-surfaces.mjs --write`
  - `node scripts/audits/inventory-home-design-debt.mjs --write`
  Rode um de cada vez, nessa ordem: o segundo usa o resultado do primeiro.
- Antes de todo commit que vai para o GitHub, rode
  `node scripts/qa/prepush-check.mjs`. Ele executa no computador as mesmas
  etapas do job "Static release gates" (lidas do próprio workflow) e para na
  primeira falha, mostrando o que quebrou. Só faça o commit quando terminar com
  "Tudo certo". O `git push` também roda essa verificação sozinho (gancho
  `pre-push`); não use `VIMOB_SKIP_PREPUSH=1` sem o dono pedir.
- Mudou uma tela? Procure os testes que leem o código dela como texto
  (`grep -rl "<NomeDoArquivo>" lib scripts components --include=*.test.*`) e
  ajuste-os na mesma rodada.

### Comunicação

- O dono é leigo em código. Responda curto e em português, dizendo o que mudou
  e o que ele precisa fazer.
