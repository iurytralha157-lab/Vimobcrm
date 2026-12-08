# Operação dos workers Asaas

A API Go executa a reconciliação de snapshots, aciona a Edge
`asaas-card-recurrence-worker` e enfileira avisos de cobrança. Todos usam
`ASAAS_RECONCILIATION_INTERVAL`, cujo padrão é 5 minutos. A flag
`ASAAS_BILLING_SPLIT_WORKERS_ENABLED` tem padrão `false`. Nesse modo, a API
mede as três trilhas na ordem anterior. Com a flag ativa, cada trilha
aguarda seu próprio intervalo após terminar. A Edge mantém as quatro
filas internas com claim durável, seleção até cinco jobs por chamada,
chaves de idempotência e recuperação pelos registros do provedor. O
aviso usa a deduplicação existente de destinatário e pagamento no banco.

A reconciliação usa no máximo cinco executores e só busca a próxima
onda depois de concluírem. `ASAAS_RECONCILIATION_BATCH` limita o total por
ciclo e aceita 1 a 100. Cada onda recebe um identificador aleatório.
Com `ASAAS_REQUEST_TIMEOUT` de 10 segundos, cada item tem 35 segundos
para as três chamadas e a confirmação local. O maior timeout aceito é
60 segundos e mantém a janela por item abaixo do lease de 10 minutos.
A API confere tempo restante, tentativa, posse, organização ativa e
vínculo Asaas antes de usar o provedor. A confirmação local verifica
novamente a posse com o relógio do banco dentro da transação que aplica
o snapshot. Uma tentativa antiga fica impedida de confirmar, falhar ou
limpar um claim sucessor. Há confirmação de saída da trilha na
drenagem da API. Cancelar o HTTP de acionamento deixa os claims próprios
da Edge disponíveis para sua recuperação durável.

## Leitura dos sinais

`/healthz` expõe contadores agregados por réplica em `billingReconciliation`.
Cada trilha tem `LastSuccessAt`, `ScheduleDelayMS` e `LastDurationMS`.
A amostra começa vazia quando a réplica inicia. A trilha tem sucesso
quando seu ciclo conclui, inclusive com zero itens. Uma resposta da
Edge que informa falhas mantém o último sucesso anterior e incrementa
`CardRecurrenceFailed`. O campo `LastClaimWaitMS` registra o maior atraso
dos itens reclamados na última reconciliação. O contador `LeaseLost`
registra perdas detectadas de autoridade.

Os logs `billing worker cycle completed` e `billing worker cycle failed`
informam trilha, número de itens, duração, demora para iniciar o ciclo
e classe de erro. A reconciliação acrescenta idade máxima dos itens
reclamados e contagem de perdas. Os logs não incluem conteúdo de
pagamento, identificador de cliente ou dados do provedor. Compare
o atraso e o último sucesso de cada trilha por réplica. A demora de
agendamento mede a espera do loop. A idade do claim mede a espera da
reconciliação devida no banco. Um último sucesso acima da soma do
intervalo e do orçamento da trilha exige investigação. Com valores
padrão, esse limite é de 12 minutos para o acionamento Edge e 6 minutos
para os avisos.
Na reconciliação observe a idade dos claims e a duração das ondas
em conjunto com o volume configurado.

## Ativação e reversão

1. Publicar código observável com `ASAAS_BILLING_SPLIT_WORKERS_ENABLED=false`
   somente em release autorizado. Validar o readback por réplica. O login
   da API precisa das permissões já usadas nas tabelas de cobrança e de
   EXECUTE em `private.lock_asaas_billing_resources(text,text)` e
   `private.apply_asaas_billing_snapshot_with_payment(uuid,text,text,text,text,text,numeric,date,date,timestamptz,text)`.
   Use `routine grant` com `api EXECUTE` nas duas entradas do contrato de
   release e confira o login efetivo e os artefatos Edge.
2. Em laboratório ou homologação isolada, usar chaves, banco e provedor
   sintéticos. Manter um acionamento Edge em espera e confirmar ciclos de
   aviso e reconciliação dentro do intervalo. Usar duas réplicas, mais de
   cinco jobs e um claim vencido. Medir o atraso antes e depois da flag.
3. Em reversão, drenar as réplicas da trilha separada e retornar a flag a
   `false`. Preservar jobs, leases, efeitos já aplicados e o histórico. Se
   houver cobrança de resultado incerto, usar o processo de reconciliação
   autorizado antes de qualquer ação financeira adicional.

## Validação local

`TestBillingWorkerLanesPostgres` exige banco descartável de loopback com
schema vazio `vimob_p21_fixture` e sem schema `private`. Rode
`go test ./apps/api/internal/billing -run '^TestBillingWorkerLanesPostgres$'`
com a URL local em `VIMOB_BILLING_WORKER_TEST_DATABASE_URL`. O teste usa a
consulta real de avisos, um stub de sequência de cobrança, dois
executores Go e o SQL de claim e confirmação com o RPC de pagamento
simulado. Ele verifica que 11 snapshots são aplicados uma vez, que
concorrência não reserva a cauda antes de ter slot, que o aviso é único,
e que a expiração protege o próximo dono. O teste não emite cobrança.
