# Limites e contexto enviado ao provedor

O provedor recebe a mensagem explícita do operador, as instruções do agente,
os estados comerciais reconhecidos do lead e até cinco imóveis que a
autorização interna permitiu selecionar. Os imóveis são representados por
código comercial, tipo, modalidade, município, bairro e preço sanitizados.
Projetam-se esses campos na fronteira de saída. Identificadores internos,
nome, telefone, e-mail, renda, notas, atividades e metadados do CRM ficam
fora dessa chamada.

A requisição JSON tem teto de 32 KiB. A API Responses recebe
`max_output_tokens=1024` e `store=false`. O Go lê até 1 MiB da resposta
e limita o texto apresentado a 4.096 caracteres. O modo simulado continua
disponível sem chave de provedor. [Referência Responses](https://developers.openai.com/api/reference/resources/responses/methods/create)

O evento `ai.provider_usage` registra somente os contadores de tokens
informados pelo provedor sob a organização autenticada. A leitura desses
contadores serve à medição. A reserva mensal exige confirmar a semântica
comercial de limite desativado, zero e valor positivo, a identidade de uma
intenção repetida e a regra de reconciliação para timeouts ambíguos. O
contrato de retenção da conta do provedor também exige confirmação
separada antes de declarar o comportamento em homologação.
