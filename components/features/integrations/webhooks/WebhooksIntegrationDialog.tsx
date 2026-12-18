"use client";

/**
 * Webhooks pop-up (wide). Receive leads from any system, warn other systems when a lead enters,
 * and the full reference: accepted fields, headers and every answer the API gives.
 */

import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { B, B_P, B_SM, Badge, FL, ROW, SS, Section, SelectField, Toggle, grid } from "@/components/shared/settings-ui/settings-ui";
import {
  CodeBlock,
  IntegrationDialogShell,
  StatusCode,
  integrationSectionDomId,
} from "@/components/features/integrations/integration-dialog/IntegrationDialogShell";
import { INTEGRATION_ICONS } from "@/components/features/integrations/integration-dialog/integration-icons";
import { publicApiBaseURL } from "@/components/features/integrations/integration-dialog/public-api-url";
import { ICONS, LabeledRow, PortalState, StepRow, copyText } from "@/components/features/integrations/portal-dialog/portal-dialog-ui";
import {
  useDeleteWebhook,
  useRegenerateToken,
  useToggleWebhook,
  useWebhooks,
  type WebhookIntegration,
} from "@/hooks/use-webhooks";
import { getIntegrationQueryErrorMessage } from "@/lib/api/integration-query";
import { cn } from "@/lib/utils";
import type { WebhookBacklogPolicy } from "@/lib/validation/webhooks";
import { BACKLOG_POLICY_OPTIONS, WebhookFormDialog } from "./WebhookFormDialog";
import {
  CONTROL_FIELDS,
  INCOMING_RESPONSES,
  LEAD_FIELDS,
  ORIGIN_FIELDS,
  OUTGOING_EVENTS,
  OUTGOING_HEADERS,
  OUTGOING_PAYLOAD_EXAMPLE,
  REQUEST_HEADERS,
  SIGNATURE_EXAMPLE,
  STAGE_CHANGED_PAYLOAD_EXAMPLE,
  incomingCurlExample,
  type WebhookFieldDoc,
} from "./webhook-docs";

const PREFIX = "wh";

const TABS = [
  { id: "passos", label: "Passo a passo" },
  { id: "entrada", label: "Receber leads" },
  { id: "saida", label: "Avisar outro sistema" },
  { id: "campos", label: "Campos aceitos" },
  { id: "respostas", label: "Respostas" },
] as const;

type Confirmation = { webhook: WebhookIntegration } & (
  | { action: "delete" }
  | { action: "regenerate"; policy?: WebhookBacklogPolicy }
  | { action: "toggle"; active: boolean; policy: WebhookBacklogPolicy }
);

function maskSecret(value: string) {
  if (!value) return "";
  return `${value.slice(0, 6)}••••••••${value.slice(-4)}`;
}

function relative(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : formatDistanceToNow(date, { addSuffix: true, locale: ptBR });
}

function FieldTable({ fields }: Readonly<{ fields: readonly WebhookFieldDoc[] }>) {
  return (
    <div className="flex flex-col gap-[6px]">
      {fields.map((field) => (
        <div key={field.field} className={cn(ROW, "items-start")}>
          <div className="w-[150px] shrink-0 max-sm:w-[110px]">
            <code className="text-[11px]">{field.field}</code>
            {field.required ? <span className="text-[#d6331a]"> *</span> : null}
          </div>
          <div className="min-w-0 flex-1">
            <div>{field.description}</div>
            {field.aliases?.length ? <p className={SS}>Também aceita: {field.aliases.join(", ")}</p> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

function SecretRow({ label, value, onRegenerate, regenerateLabel }: Readonly<{ label: string; value: string; onRegenerate: () => void; regenerateLabel: string }>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={ROW}>
      <span className={cn(FL, "w-[56px] shrink-0")}>{label}</span>
      <code className="min-w-0 flex-1 truncate text-[11px]">{visible ? value : maskSecret(value)}</code>
      <button type="button" className={B_SM} onClick={() => setVisible((current) => !current)}>{visible ? "Esconder" : "Mostrar"}</button>
      <button type="button" className={B_SM} onClick={() => void copyText(value, label)}>Copiar</button>
      <button type="button" className={B_SM} onClick={onRegenerate}>{regenerateLabel}</button>
    </div>
  );
}

function WebhookCard({
  webhook,
  url,
  expanded,
  onExpand,
  onEdit,
  onConfirm,
  togglePending,
}: Readonly<{
  webhook: WebhookIntegration;
  url: string;
  expanded: boolean;
  onExpand: () => void;
  onEdit: () => void;
  onConfirm: (confirmation: Confirmation) => void;
  togglePending: boolean;
}>) {
  const incoming = webhook.type === "incoming";
  const last = relative(incoming ? webhook.last_lead_at : webhook.last_triggered_at);
  const summary = incoming
    ? `${webhook.leads_received || 0} leads recebidos${last ? ` · último ${last}` : ""}`
    : `${webhook.trigger_events.length} ${webhook.trigger_events.length === 1 ? "aviso" : "avisos"}${last ? ` · último envio ${last}` : ""}`;
  const tags = webhook.target_tag_ids?.length ?? 0;
  const hasProperty = Boolean(webhook.field_mapping?.interest_property_id || webhook.target_property_id);
  const renamed = Object.keys(webhook.field_mapping ?? {}).filter((key) => key !== "interest_property_id").length;

  return (
    <div className="flex flex-col gap-[6px] rounded-[6px] bg-white p-[6px] dark:bg-white/[.06]">
      <div className="flex min-h-[42px] items-center gap-[10px] px-[5px]">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate">{webhook.name}</span>
            <Badge tone={webhook.is_active ? "ok" : "g"}>{webhook.is_active ? "Ligado" : "Pausado"}</Badge>
            {(webhook.held_deliveries ?? 0) > 0 ? <Badge tone="o">{webhook.held_deliveries} guardados</Badge> : null}
          </div>
          <p className={SS}>{summary}</p>
        </div>
        <Toggle
          on={webhook.is_active}
          label={webhook.is_active ? `Pausar ${webhook.name}` : `Ligar ${webhook.name}`}
          disabled={togglePending}
          onClick={() => onConfirm(incoming
            ? { action: "toggle", webhook, active: !webhook.is_active, policy: "hold" }
            : { action: "toggle", webhook, active: !webhook.is_active, policy: "hold" })}
        />
        <button type="button" className={B_SM} aria-expanded={expanded} onClick={onExpand}>{expanded ? "Fechar" : "Detalhes"}</button>
        <button type="button" className={B_SM} onClick={onEdit}>Editar</button>
        <button type="button" className={cn(B_SM, "text-destructive")} aria-label={`Excluir ${webhook.name}`} onClick={() => onConfirm({ action: "delete", webhook })}>Excluir</button>
      </div>

      {expanded ? (
        <div className="flex flex-col gap-[6px] rounded-[6px] bg-[#f4f5f6] p-[6px] dark:bg-white/[.04]">
          {incoming ? (
            <>
              <LabeledRow label="URL" mono copy={{ value: url, label: "URL do webhook" }}>{url}</LabeledRow>
              <SecretRow label="Token" value={webhook.api_token} regenerateLabel="Gerar novo" onRegenerate={() => onConfirm({ action: "regenerate", webhook })} />
              <div style={grid(200, 6)}>
                <LabeledRow label="Tags" labelWidth={56}>{tags ? `${tags} ${tags === 1 ? "tag" : "tags"}` : "Nenhuma"}</LabeledRow>
                <LabeledRow label="Imóvel" labelWidth={56}>{hasProperty ? "Imóvel padrão definido" : "Nenhum"}</LabeledRow>
                <LabeledRow label="Campos" labelWidth={56}>{renamed ? `${renamed} com outro nome` : "Nomes padrão"}</LabeledRow>
                <LabeledRow label="Funil" labelWidth={56}>
                  {webhook.pipeline ? `${webhook.pipeline.name}${webhook.stage ? ` › ${webhook.stage.name}` : ""}` : "Funil padrão"}
                </LabeledRow>
                <LabeledRow label="Recebe" labelWidth={56}>{webhook.target_user ? webhook.target_user.name : "Filas de distribuição"}</LabeledRow>
              </div>
              <CodeBlock code={incomingCurlExample(url, webhook.api_token)} label="Exemplo de envio" onCopy={(value, label) => void copyText(value, label)} />
            </>
          ) : (
            <>
              <LabeledRow label="Destino" mono copy={{ value: webhook.webhook_url || "", label: "Endereço de destino" }}>{webhook.webhook_url}</LabeledRow>
              <LabeledRow label="Avisos">
                {webhook.trigger_events.map((event) => OUTGOING_EVENTS.find((item) => item.value === event)?.label ?? event).join(", ")}
              </LabeledRow>
              <SecretRow
                label="Segredo"
                value={webhook.api_token}
                regenerateLabel="Gerar novo"
                onRegenerate={() => onConfirm({ action: "regenerate", webhook, policy: "hold" })}
              />
              <p className={cn(SS, "px-[5px]")}>Use o segredo para conferir a assinatura de cada aviso (veja o exemplo na seção “Avisar outro sistema”).</p>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function WebhooksIntegrationDialog({ open, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const webhooksQuery = useWebhooks({ enabled: open });
  const webhooks = webhooksQuery.data ?? [];
  const toggleWebhook = useToggleWebhook();
  const deleteWebhook = useDeleteWebhook();
  const regenerateToken = useRegenerateToken();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [form, setForm] = useState<{ webhook: WebhookIntegration | null; type: "incoming" | "outgoing"; key: number } | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const url = `${publicApiBaseURL()}/v1/public/webhooks/generic`;
  const incoming = webhooks.filter((webhook) => webhook.type === "incoming");
  const outgoing = webhooks.filter((webhook) => webhook.type === "outgoing");
  const activeCount = webhooks.filter((webhook) => webhook.is_active).length;
  const pending = deleteWebhook.isPending || regenerateToken.isPending || toggleWebhook.isPending;

  const openForm = (webhook: WebhookIntegration | null, type: "incoming" | "outgoing") =>
    setForm({ webhook, type, key: Date.now() });

  const askConfirmation = (next: Confirmation) => {
    // Pausing or turning on an incoming webhook has no queue to decide about: do it now.
    if (next.action === "toggle" && next.webhook.type === "incoming") {
      toggleWebhook.mutate({ id: next.webhook.id, is_active: next.active });
      return;
    }
    setConfirmation(next);
  };

  const runConfirmation = async () => {
    if (!confirmation) return;
    try {
      if (confirmation.action === "delete") await deleteWebhook.mutateAsync(confirmation.webhook.id);
      else if (confirmation.action === "toggle") {
        await toggleWebhook.mutateAsync({ id: confirmation.webhook.id, is_active: confirmation.active, backlog_policy: confirmation.policy });
      } else {
        await regenerateToken.mutateAsync(confirmation.policy ? { id: confirmation.webhook.id, backlog_policy: confirmation.policy } : confirmation.webhook.id);
      }
      setConfirmation(null);
    } catch {
      // The mutation shows the reason; keep the question open to try again.
    }
  };

  const confirmText = (() => {
    if (!confirmation) return { title: "", text: "", action: "" };
    const name = confirmation.webhook.name;
    if (confirmation.action === "delete") {
      return { title: `Excluir ${name}?`, text: confirmation.webhook.type === "incoming" ? "O endereço para de receber leads na hora. Os leads que já entraram continuam no Vimob." : "O outro sistema para de receber os avisos na hora.", action: "Excluir" };
    }
    if (confirmation.action === "toggle") {
      return confirmation.active
        ? { title: `Ligar ${name}?`, text: "Os avisos voltam a ser enviados. Escolha o que fazer com os que ficaram parados.", action: "Ligar" }
        : { title: `Pausar ${name}?`, text: "Nenhum aviso novo será enviado enquanto estiver pausado. Escolha o que fazer com os que estão na fila.", action: "Pausar" };
    }
    return confirmation.webhook.type === "incoming"
      ? { title: "Gerar um token novo?", text: `O token atual de “${name}” para de funcionar na hora. Troque no seu site ou ferramenta logo em seguida.`, action: "Gerar token novo" }
      : { title: "Gerar um segredo novo?", text: `Troque o segredo no sistema que recebe os avisos de “${name}”, senão a assinatura não vai bater.`, action: "Gerar segredo novo" };
  })();

  const errorMessage = getIntegrationQueryErrorMessage(webhooksQuery.error, {
    moduleUnavailable: "O módulo de webhooks ainda não está liberado para esta conta.",
    permissionDenied: "Seu perfil não pode ver nem mudar os webhooks.",
    loadFailed: "Não foi possível carregar os webhooks. Verifique a conexão e tente de novo.",
  });

  return (
    <>
      <IntegrationDialogShell
        open={open}
        onClose={onClose}
        tourId="webhooks-integration-dialog"
        idPrefix={PREFIX}
        icon={INTEGRATION_ICONS.webhook}
        title="Webhooks"
        subtitle="Recebe leads de qualquer sistema e avisa outros sistemas quando um lead entra."
        size="wide"
        badge={webhooksQuery.isSuccess ? (activeCount ? { tone: "ok", text: `${activeCount} ${activeCount === 1 ? "ligado" : "ligados"}` } : { tone: "g", text: "Nenhum ligado" }) : null}
        tabs={webhooksQuery.isSuccess ? TABS : undefined}
      >
        {webhooksQuery.isLoading ? <PortalState icon={INTEGRATION_ICONS.webhook} title="Carregando os webhooks…" text="Só um instante." /> : null}
        {webhooksQuery.isError ? (
          <PortalState
            icon={INTEGRATION_ICONS.webhook}
            title="Webhooks indisponíveis"
            text={errorMessage}
            action={<button type="button" className={B} disabled={webhooksQuery.isFetching} onClick={() => void webhooksQuery.refetch()}>Tentar de novo</button>}
          />
        ) : null}
        {webhooksQuery.isSuccess ? (
          <>
            <div id={integrationSectionDomId(PREFIX, "passos")} className="scroll-mt-2">
              <Section icon={ICONS.steps} title="Passo a passo" sub="Para ligar um site, formulário ou ferramenta (Zapier, Make, RD Station…) ao Vimob.">
                <div className="flex flex-col gap-[6px]">
                  <StepRow n={1} title="Crie um webhook de entrada" sub="Dê um nome (ex.: Formulário do site). Se quiser, escolha tags e um imóvel padrão."
                    action={<button type="button" className={B_SM} onClick={() => openForm(null, "incoming")}>Criar</button>} />
                  <StepRow n={2} title="Copie a URL e o token" sub="Abra “Detalhes” no webhook criado. O token é a senha: não divulgue." />
                  <StepRow n={3} title="Configure o envio no seu sistema" sub="Método POST, corpo em JSON, token no cabeçalho Authorization. Veja os campos aceitos mais abaixo." />
                  <StepRow n={4} title="Faça um envio de teste" sub="O lead aparece no funil, entra na fila de distribuição e o contador do webhook sobe." />
                </div>
              </Section>
            </div>

            <div id={integrationSectionDomId(PREFIX, "entrada")} className="scroll-mt-2">
              <Section
                icon={INTEGRATION_ICONS.inbox}
                title="Receber leads"
                sub="Cada webhook tem o seu token. Use um por origem para saber de onde veio cada lead."
                actions={<button type="button" className={B_SM} onClick={() => openForm(null, "incoming")}>+ Novo webhook</button>}
              >
                {incoming.length === 0 ? (
                  <div className={ROW}>
                    <div className="min-w-0 flex-1"><div>Nenhum webhook de entrada ainda</div><p className={SS}>Crie o primeiro para começar a receber leads.</p></div>
                  </div>
                ) : incoming.map((webhook) => (
                  <WebhookCard
                    key={webhook.id}
                    webhook={webhook}
                    url={url}
                    expanded={expanded === webhook.id}
                    onExpand={() => setExpanded((current) => (current === webhook.id ? null : webhook.id))}
                    onEdit={() => openForm(webhook, "incoming")}
                    onConfirm={askConfirmation}
                    togglePending={toggleWebhook.isPending}
                  />
                ))}
              </Section>
            </div>

            <div id={integrationSectionDomId(PREFIX, "saida")} className="scroll-mt-2">
              <Section
                icon={INTEGRATION_ICONS.send}
                title="Avisar outro sistema"
                sub="Quando um lead entra, volta ou muda de coluna, o Vimob manda os dados na hora para o endereço que você escolher."
                actions={<button type="button" className={B_SM} onClick={() => openForm(null, "outgoing")}>+ Novo aviso</button>}
              >
                {outgoing.length === 0 ? (
                  <div className={ROW}>
                    <div className="min-w-0 flex-1"><div>Nenhum aviso configurado</div><p className={SS}>Ex.: mandar cada lead novo para o seu ERP, planilha ou outro CRM.</p></div>
                  </div>
                ) : outgoing.map((webhook) => (
                  <WebhookCard
                    key={webhook.id}
                    webhook={webhook}
                    url={url}
                    expanded={expanded === webhook.id}
                    onExpand={() => setExpanded((current) => (current === webhook.id ? null : webhook.id))}
                    onEdit={() => openForm(webhook, "outgoing")}
                    onConfirm={askConfirmation}
                    togglePending={toggleWebhook.isPending}
                  />
                ))}
                <div style={grid(320)}>
                  <div className="flex min-w-0 flex-col gap-[6px]">
                    <p className={FL}>O que chega no outro sistema: lead criado ou voltou (POST em JSON)</p>
                    <CodeBlock code={OUTGOING_PAYLOAD_EXAMPLE} label="Exemplo de aviso" onCopy={(value, label) => void copyText(value, label)} />
                    <p className={FL}>Lead mudou de coluna</p>
                    <CodeBlock code={STAGE_CHANGED_PAYLOAD_EXAMPLE} label="Exemplo de mudança de coluna" onCopy={(value, label) => void copyText(value, label)} />
                  </div>
                  <div className="flex min-w-0 flex-col gap-[6px]">
                    <p className={FL}>Cabeçalhos de cada aviso</p>
                    {OUTGOING_HEADERS.map((header) => (
                      <div key={header.name} className={cn(ROW, "items-start")}>
                        <code className="w-[130px] shrink-0 text-[11px]">{header.name}</code>
                        <span className="min-w-0 flex-1">{header.description}</span>
                      </div>
                    ))}
                    <p className={SS}>Responda com qualquer código 2xx. Se der erro ou demorar, o Vimob tenta de novo algumas vezes.</p>
                  </div>
                </div>
                <CodeBlock code={SIGNATURE_EXAMPLE} label="Exemplo de assinatura" onCopy={(value, label) => void copyText(value, label)} />
              </Section>
            </div>

            <div id={integrationSectionDomId(PREFIX, "campos")} className="scroll-mt-2">
              <Section icon={INTEGRATION_ICONS.list} title="Campos aceitos" sub="Mande só os que tiver. Só o nome é obrigatório. Qualquer outro campo vira resposta do formulário no lead.">
                <p className={FL}>Endereço e cabeçalhos</p>
                <LabeledRow label="URL" mono copy={{ value: url, label: "URL do webhook" }}>POST {url}</LabeledRow>
                {REQUEST_HEADERS.map((header) => (
                  <div key={header.name} className={cn(ROW, "items-start")}>
                    <code className="w-[230px] shrink-0 text-[11px] max-sm:w-[130px]">{header.name}{header.required ? <span className="text-[#d6331a]"> *</span> : null}</code>
                    <span className="min-w-0 flex-1">{header.description}</span>
                  </div>
                ))}
                <p className={cn(FL, "mt-1")}>Dados do lead</p>
                <FieldTable fields={LEAD_FIELDS} />
                <p className={cn(FL, "mt-1")}>Origem e campanha</p>
                <FieldTable fields={ORIGIN_FIELDS} />
                <p className={cn(FL, "mt-1")}>Controle</p>
                <FieldTable fields={CONTROL_FIELDS} />
                <p className={SS}><span className="text-[#d6331a]">*</span> obrigatório. Se o seu sistema usa outros nomes (ex.: “celular”), troque em Editar › Nomes dos campos.</p>
              </Section>
            </div>

            <div id={integrationSectionDomId(PREFIX, "respostas")} className="scroll-mt-2">
              <Section icon={INTEGRATION_ICONS.reply} title="Respostas" sub="O que o Vimob devolve para cada envio. Os erros vêm sempre no mesmo formato.">
                <div className="flex flex-col gap-[6px]">
                  {INCOMING_RESPONSES.map((response) => (
                    <div key={response.status} className={cn(ROW, "items-start")}>
                      <StatusCode code={response.status} />
                      <div className="min-w-0 flex-1">
                        <div>{response.title}{response.code ? <code className="ml-2 text-[10px] text-[#666] dark:text-[var(--app-text-secondary)]">{response.code}</code> : null}</div>
                        <p className={SS}>{response.description}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <div style={grid(320)}>
                  <div className="flex min-w-0 flex-col gap-[6px]">
                    <p className={FL}>Exemplo de sucesso (200)</p>
                    <CodeBlock code={INCOMING_RESPONSES[0].example ?? ""} label="Resposta de sucesso" onCopy={(value, label) => void copyText(value, label)} />
                  </div>
                  <div className="flex min-w-0 flex-col gap-[6px]">
                    <p className={FL}>Exemplo de erro (400)</p>
                    <CodeBlock code={INCOMING_RESPONSES[1].example ?? ""} label="Resposta de erro" onCopy={(value, label) => void copyText(value, label)} />
                  </div>
                </div>
              </Section>
            </div>
          </>
        ) : null}
      </IntegrationDialogShell>

      {form ? (
        <WebhookFormDialog key={form.key} open onClose={() => setForm(null)} webhook={form.webhook} initialType={form.type} />
      ) : null}

      <AlertDialog open={confirmation !== null} onOpenChange={(next) => { if (!next && !pending) setConfirmation(null); }}>
        <AlertDialogContent className="w-[calc(100vw-24px)] max-w-[440px] gap-3 rounded-[8px] border-0 p-5 text-[12px] font-light">
          <AlertDialogHeader className="space-y-1.5 text-left">
            <AlertDialogTitle className="text-[14px] font-normal">{confirmText.title}</AlertDialogTitle>
            <AlertDialogDescription className="text-[12px] font-light leading-[18px]">{confirmText.text}</AlertDialogDescription>
          </AlertDialogHeader>
          {confirmation && confirmation.action !== "delete" && confirmation.policy ? (
            <SelectField<WebhookBacklogPolicy>
              label="Avisos na fila"
              value={confirmation.policy}
              options={BACKLOG_POLICY_OPTIONS}
              disabled={pending}
              onChange={(policy) => setConfirmation({ ...confirmation, policy })}
            />
          ) : null}
          <AlertDialogFooter className="gap-2 sm:space-x-0">
            <AlertDialogCancel disabled={pending} className={cn(B, "border-0 shadow-none")}>Cancelar</AlertDialogCancel>
            <button
              type="button"
              disabled={pending}
              onClick={() => void runConfirmation()}
              className={confirmation?.action === "delete" ? cn(B, "bg-destructive text-white dark:bg-destructive") : B_P}
            >
              {pending ? "Aguarde…" : confirmText.action}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
