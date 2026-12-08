# Retomada de itens do webhook Meta

O aceite HTTP confirma que o recibo assinado entrou na inbox. O worker
registra o resultado de cada lead ou mensagem em
`public.meta_webhook_events.payload.vimob_item_outcomes`. A posição do
item na lista de leads ou mensagens é a chave estável durante a retomada.
O recibo original continua em `raw_payload`. O checkpoint contém estado,
motivo, tentativas e próxima data quando aplicável, além de identificadores
internos necessários à retomada.

| Estado | Comportamento |
| --- | --- |
| `processed` ou `duplicate` | Concluído. A retomada usa o checkpoint e deixa os efeitos já gravados. |
| `discarded` | Descarte intencional, como lead reconhecido como dado de teste. |
| `waiting_route` | Falta rota ativa para a página e o formulário. O worker espera até a próxima tentativa. |
| `waiting_config` | A configuração precisa de revisão. O worker usa a mesma janela de rota. |
| `retry` | Falha temporária de processamento ou obtenção dos detalhes. |
| `permanent_failure` | Falha definitiva do item. O worker encerra as tentativas. |
| `quarantined` | Rota ambígua, mudança de organização ou orçamento de tentativas esgotado. O motivo permanece para análise. |

Rota e configuração têm até 29 tentativas, com espera de 30 segundos
até seis horas. Falhas temporárias têm até cinco tentativas com espera de
dois a oito minutos. O limite de retomada é de sete dias a partir do
recebimento. Um item permanente pode coexistir com outro recuperável no
mesmo recibo. O próximo agendamento usa a primeira data entre os itens
pendentes. Terminado o lote, o estado do recibo ainda sinaliza falhas.

O worker grava a primeira organização validada antes do primeiro efeito.
O item que volta a ser processado deve resolver para a mesma organização.
A escrita no recibo usa o lease da tentativa. Se o banco concluir o
efeito antes de uma interrupção na gravação do checkpoint, a deduplicação
do lead ou da mensagem protege a retomada. A persistência do sinal
Realtime depois do commit é tratada no P12.

## Visibilidade e reconciliação

O painel do tenant só inclui um recibo quando todos os itens têm associação
validada com a mesma organização. Ele informa contagens, último motivo
classificado e data do recibo deferido mais antigo. Lotes mistos e itens
sem rota validada exigem a trilha operacional restrita ao banco, com
consulta por contagem e idade.

1. Conferir o estado do recibo, a primeira recepção e os estados por item.
   Usar contagens agregadas para a triagem e conservar o checkpoint.
2. Validar a rota atual e a associação histórica da página e do formulário.
   Conferir os efeitos por chave de idempotência na organização validada.
3. Se a rota ativa estava ausente, acompanhar primeiro a tentativa agendada.
   Se houver quarentena, mudança de organização ou janela expirada,
   escalar para reconciliação revisada com a plataforma.
4. Aplicar a retenção vigente do recibo. Os checkpoints seguem o mesmo
   ciclo do recibo. Revisar exceções de retenção antes que o expurgo
   elimine a evidência necessária.

## Publicação

Confirmar as colunas `payload` e `raw_payload`, os grants privados e a
retirada das Edge legadas antes de habilitar a versão candidata. O novo
worker reutiliza o campo JSONB existente. Drenar os workers anteriores
antes do canário para que eles preservem os checkpoints do candidato.
Executar em homologação com uma integração de teste e dados sintéticos.
Em reversão, pausar novos reprocessamentos e preservar recibos e
checkpoints para conciliação.
