# Feedback do lead: áudio, imagem e menção

## Objetivo

O campo de feedback do card do lead (aba Atividades) registra o que foi
conversado. Além do texto, um feedback pode levar:

- **Áudio gravado** na hora, pelo microfone.
- **Imagens**, escolhidas no computador ou coladas no campo.
- **Menções** a colegas, com `@`. Quem é mencionado recebe uma notificação no
  CRM que abre o lead.

Tudo aparece no histórico do lead, dentro do próprio feedback.

## Como funciona na tela

- Três botões ao lado dos tipos (Anotação, Ligação, Mensagem): mencionar,
  anexar imagem e gravar áudio.
- **Áudio**: o botão do microfone grava. No computador, quando o navegador tem
  ditado (Chrome, Edge e Safari), o que a pessoa fala também é escrito no
  campo enquanto grava. Ao parar, o áudio vira um anexo do feedback e pode ser
  ouvido ou tirado antes de registrar. A gravação para sozinha em 5 minutos.
- **Transcrição sem IA**: o texto vem do ditado do próprio navegador
  (`SpeechRecognition`), não de um serviço do CRM nem da chave da OpenAI. Só
  funciona ao vivo, enquanto a pessoa fala; um áudio já gravado não é
  transcrito. No celular o áudio é gravado sem ditado (o teclado do celular já
  dita, e dois ouvintes no mesmo microfone não convivem bem lá). Onde o
  navegador não grava, o botão do microfone não aparece.
- **Imagem**: JPG, PNG, WebP ou GIF, até 25 MB cada.
- **Menção**: digitar `@` (ou usar o botão) lista só quem pode abrir aquele
  lead. A pessoa escolhida entra no texto como `@Nome`; se o nome for apagado,
  a menção deixa de valer.
- Até 6 anexos e 10 menções por feedback. Um áudio ou uma imagem sozinhos, sem
  texto, já são um feedback.
- Os anexos ficam só no navegador até "Registrar feedback". Ao registrar, eles
  são enviados e o feedback é gravado apontando para eles. Se o envio falhar, o
  texto e os anexos continuam no campo para tentar de novo.

## Regras

- Os anexos são **documentos do lead**: mesmo envio, mesmo armazenamento e
  mesma aba Arquivos. O feedback só aponta para eles (`attachmentIds`).
- Só pode ser mencionado quem está ativo na conta e **enxerga o lead** com as
  permissões que tem naquele momento (dono, administrador, quem vê todos os
  leads, o responsável, o líder da equipe do responsável). A regra é conferida
  de novo ao registrar: se a pessoa perdeu o acesso, o feedback é recusado com
  o nome dela e nada é gravado.
- Não dá para mencionar a si mesmo.
- A notificação é dentro do CRM (tipo `lead_mention`, categoria Leads), com o
  título "<quem escreveu> mencionou você", um trecho do feedback e o link do
  lead. Ela também pede push (`metadata.dispatch.push.required`), entregue a
  quem tem o aplicativo ou o navegador registrado; não vai por WhatsApp. Se a
  tabela de notificações recusar o aviso, o feedback continua gravado.
- Repetir o mesmo comando (resposta perdida) não duplica o feedback nem o
  aviso. O mesmo comando com outros anexos ou menções é recusado como
  conflito.
- Feedback só com anexos recebe um texto gerado ("Áudio gravado", "Imagem
  anexada", "2 arquivos anexados"), marcado como `content_generated`. O
  histórico mostra os anexos no lugar desse texto.
- Um áudio gravado continua sendo áudio no cadastro de documentos: o envio
  reconhece WebM, MP4 e Ogg declarados como áudio (lidos só pelos bytes, esses
  formatos parecem vídeo).

## No histórico

- O feedback mostra o texto com a menção destacada e os anexos logo abaixo.
- Cada anexo é aberto sob clique ("Ver", "Ouvir"): o endereço do arquivo é
  pedido naquele momento e conferido contra o lead, como nos documentos.
- O registro "Documento anexado: <arquivo>" que o envio grava não aparece de
  novo quando o arquivo já está dentro de um feedback da mesma lista.

## Peças

- API: `POST /v1/leads/{id}/feedback` aceita `attachmentIds` e `mentions`
  (opcionais); `GET /v1/leads/{id}/mention-candidates` lista quem pode ser
  mencionado. Código em `apps/api/internal/leads/lead_feedback.go` e
  `lead_feedback_extras.go`; o envio em `attachments_upload.go`.
- Sem migration: os dados novos ficam no `metadata` da atividade do feedback
  (`attachments`, `mentions`, `content_generated`) e em `public.notifications`.
- Tela: `components/features/leads/lead-detail/LeadFeedbackComposer.tsx`
  (campo), `LeadFeedbackHistoryExtras.tsx` e `LeadHistoryTimeline.tsx`
  (histórico), `LeadDetailDialog.tsx` (registrar). Regras em
  `lib/lead-feedback-extras.ts`; ditado em `hooks/use-speech-dictation.ts`.

## Como conferir

- `go test ./apps/api/internal/leads/ -run 'TestLeadFeedback|TestRecordedVoice|TestMentionWarning'`
- `lib/lead-feedback-extras.test.ts`, `hooks/leads/lead-feedback.runtime.test.mjs`
  e `components/features/leads/lead-detail/feedback-composer.runtime.test.mjs`.
- Em 15/12/2026 o fluxo foi exercitado com a API compilada sobre o schema
  completo em um PostgreSQL local e um armazenamento de arquivos simulado: 31
  verificações (candidatos, envio de imagem e de áudio, feedback com anexos e
  menções, notificações, repetição do comando, recusas, áudio sozinho, perda de
  acesso entre escolher e registrar).

## Limites conhecidos

- Não foi testado com microfone, ditado e armazenamento de verdade: nos testes
  esses três são simulados.
- Gravar e ditar ao mesmo tempo no computador depende do navegador; se o
  ditado falhar, a tela avisa e o áudio é anexado mesmo assim.
- Não há formatação de texto (negrito, listas) no campo.
- A lista de quem pode ser mencionado considera até 300 pessoas da conta.
- O push da menção foi conferido só até a fila de entrega (uma entrega por
  aparelho registrado). A chegada no celular não foi conferida.
- O histórico esconde o registro "Documento anexado" olhando a lista que está
  carregada na tela: se o feedback e o registro caírem em páginas diferentes
  do histórico, o arquivo aparece nos dois lugares.
