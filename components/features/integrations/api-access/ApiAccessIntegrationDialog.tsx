"use client";

/**
 * API pop-up (wide). Keys with permissions, and the full guide of the public API v1:
 * authentication, leads (create, read, funnel column), properties and the answers.
 */

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { B, B_P, B_SM, Badge, FL, ROW, SS, Section, TextField, Toggle, grid, useConfirm } from "@/components/shared/settings-ui/settings-ui";
import {
  CodeBlock,
  IntegrationDialogShell,
  StatusCode,
  integrationSectionDomId,
} from "@/components/features/integrations/integration-dialog/IntegrationDialogShell";
import { INTEGRATION_ICONS } from "@/components/features/integrations/integration-dialog/integration-icons";
import {
  EMPTY_INTAKE_DESTINATION,
  IntakeDestinationSection,
  intakeDestinationError,
  intakeDestinationFrom,
  intakeDestinationPayload,
  sameIntakeDestination,
  type IntakeDestination,
} from "@/components/features/integrations/integration-dialog/IntakeDestinationSection";
import { usePipelines } from "@/hooks/use-stages";
import { useUsers } from "@/hooks/use-users";
import { publicApiBaseURL } from "@/components/features/integrations/integration-dialog/public-api-url";
import { ICONS, LabeledRow, PortalState, StepRow, WarningRow, copyText } from "@/components/features/integrations/portal-dialog/portal-dialog-ui";
import { useAuth } from "@/contexts/AuthContext";
import { settingsAPI, type OrganizationApiKey } from "@/lib/api/settings";
import { getIntegrationQueryErrorMessage, shouldRetryIntegrationQuery } from "@/lib/api/integration-query";
import { getPublicErrorMessage } from "@/lib/api/vimob-error";
import { cn } from "@/lib/utils";
import type { ApiKeyScope } from "@/lib/validation";
import {
  API_RESPONSES,
  API_SCOPES,
  CREATE_LEAD_RESPONSE,
  ERROR_EXAMPLE,
  LEAD_CREATE_FIELDS,
  LEAD_ENDPOINTS,
  LEAD_LIST_PARAMS,
  LEAD_RESPONSE,
  PROPERTY_ENDPOINTS,
  PROPERTY_FIELDS,
  createLeadExample,
  createPropertyExample,
  deactivatePropertyExample,
  listLeadsExample,
  pipelinesExample,
  scopeTitle,
  type EndpointDoc,
  type FieldDoc,
} from "./api-docs";

const PREFIX = "api";

const TABS = [
  { id: "passos", label: "Passo a passo" },
  { id: "chaves", label: "Chaves" },
  { id: "leads", label: "Leads" },
  { id: "imoveis", label: "Imóveis" },
  { id: "avisos", label: "Avisos" },
  { id: "respostas", label: "Respostas" },
] as const;

const formatDate = (value: string | null) => (value ? new Date(value).toLocaleDateString("pt-BR") : null);

function MethodChip({ method }: Readonly<{ method: EndpointDoc["method"] }>) {
  return (
    <span
      className={cn(
        "inline-flex h-5 w-[46px] shrink-0 items-center justify-center rounded-[6px] font-mono text-[10px] font-normal",
        method === "GET" && "bg-[#e8f6ee] text-[#166c3b] dark:bg-emerald-500/15 dark:text-emerald-300",
        method === "POST" && "bg-[#fff1ec] text-[#b3330f] dark:bg-[#ff4529]/15 dark:text-[#ff8a73]",
        method === "PATCH" && "bg-[rgba(15,23,42,.06)] text-[#5c5c5c] dark:bg-white/[.08] dark:text-[var(--app-text-secondary)]",
      )}
    >
      {method}
    </span>
  );
}

function EndpointList({ endpoints }: Readonly<{ endpoints: readonly EndpointDoc[] }>) {
  return (
    <div className="flex flex-col gap-[6px]">
      {endpoints.map((endpoint) => (
        <div key={`${endpoint.method} ${endpoint.path}`} className={cn(ROW, "items-start")}>
          <MethodChip method={endpoint.method} />
          <div className="min-w-0 flex-1">
            <code className="text-[11px]">{endpoint.path}</code>
            <p className={SS}>{endpoint.description}</p>
          </div>
          <Badge tone="g" dot={false} className="max-sm:hidden">{scopeTitle(endpoint.scope)}</Badge>
        </div>
      ))}
    </div>
  );
}

function FieldList({ fields }: Readonly<{ fields: readonly FieldDoc[] }>) {
  return (
    <div className="flex flex-col gap-[6px]">
      {fields.map((field) => (
        <div key={field.field} className={cn(ROW, "items-start")}>
          <code className="w-[220px] shrink-0 text-[11px] [overflow-wrap:anywhere] max-sm:w-[120px]">
            {field.field}
            {field.required ? <span className="text-[#d6331a]"> *</span> : null}
          </code>
          <span className="min-w-0 flex-1">{field.description}</span>
        </div>
      ))}
    </div>
  );
}

function keyDestination(key: OrganizationApiKey): IntakeDestination {
  return intakeDestinationFrom({
    pipelineId: key.destination?.pipeline_id,
    stageId: key.destination?.stage_id,
    userId: key.destination?.user_id,
  });
}

function destinationRequest(destination: IntakeDestination) {
  const payload = intakeDestinationPayload(destination);
  return { pipeline_id: payload.pipelineId, stage_id: payload.stageId, user_id: payload.userId };
}

/** Inline editor of one key's destination (funnel, column, who receives). */
function KeyDestinationEditor({
  apiKey,
  organizationId,
  onDone,
}: Readonly<{ apiKey: OrganizationApiKey; organizationId: string | null | undefined; onDone: () => void }>) {
  const queryClient = useQueryClient();
  const initial = keyDestination(apiKey);
  const [destination, setDestination] = useState<IntakeDestination>(initial);
  const save = useMutation({
    mutationFn: () => settingsAPI.setApiKeyDestination(apiKey.id, destinationRequest(destination), organizationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["api-keys", organizationId] });
      toast.success("Destino da chave salvo.");
      onDone();
    },
    onError: (error: Error) => toast.error(getPublicErrorMessage(error, "Não foi possível salvar o destino da chave.")),
  });
  const submit = () => {
    const error = intakeDestinationError(destination);
    if (error) {
      toast.error(error);
      return;
    }
    save.mutate();
  };
  return (
    <div className="flex w-full flex-col gap-[6px]">
      <IntakeDestinationSection
        value={destination}
        disabled={save.isPending}
        onChange={setDestination}
        sub="Vale para os leads criados com esta chave"
      />
      <div className="flex justify-end gap-2">
        <button type="button" className={B_SM} disabled={save.isPending} onClick={onDone}>Cancelar</button>
        <button
          type="button"
          className={cn(B_P, "h-7 text-[11px]", sameIntakeDestination(destination, initial) && "bg-[rgba(255,69,41,.5)] dark:bg-[rgba(255,69,41,.5)]")}
          disabled={save.isPending}
          onClick={submit}
        >
          {save.isPending ? "Salvando…" : "Salvar destino"}
        </button>
      </div>
    </div>
  );
}

function Example({ title, code }: Readonly<{ title: string; code: string }>) {
  return (
    <div className="flex min-w-0 flex-col gap-[6px]">
      <p className={FL}>{title}</p>
      <CodeBlock code={code} label={title} onCopy={(value, label) => void copyText(value, label)} />
    </div>
  );
}

export function ApiAccessIntegrationDialog({
  open,
  onClose,
  onOpenWebhooks,
}: Readonly<{ open: boolean; onClose: () => void; onOpenWebhooks: () => void }>) {
  const { activeOrganization } = useAuth();
  const organizationId = activeOrganization.organizationId;
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const base = `${publicApiBaseURL()}/v1/public/api`;
  const [keyName, setKeyName] = useState("");
  const [scopes, setScopes] = useState<ApiKeyScope[]>(["leads:write"]);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [newDestination, setNewDestination] = useState<IntakeDestination>(EMPTY_INTAKE_DESTINATION);
  const [editingDestination, setEditingDestination] = useState<string | null>(null);
  const { data: pipelines = [] } = usePipelines();
  const { data: users = [] } = useUsers();
  const destinationSummary = (key: OrganizationApiKey) => {
    const destination = keyDestination(key);
    const pipeline = pipelines.find((item) => item.id === destination.pipelineId)?.name ?? (destination.pipelineId ? "Funil escolhido" : "Funil padrão");
    const column = destination.stageId ? " › coluna escolhida" : "";
    const receiver = destination.userId ? users.find((user) => user.id === destination.userId)?.name ?? "Corretor fixo" : "filas de distribuição";
    return `Leads: ${pipeline}${column} · ${receiver}`;
  };

  const keysQuery = useQuery<OrganizationApiKey[]>({
    queryKey: ["api-keys", organizationId],
    queryFn: () => settingsAPI.listApiKeys(organizationId),
    enabled: open && !!organizationId,
    refetchOnMount: "always",
    retry: shouldRetryIntegrationQuery,
  });
  const keys = keysQuery.data ?? [];
  const activeKeys = keys.filter((key) => key.is_active).length;

  const generateKey = useMutation<string, Error>({
    mutationFn: async () => {
      if (!organizationId) throw new Error("Organização não encontrada");
      const result = await settingsAPI.createApiKey(
        { name: keyName.trim() || "Chave padrão", scopes },
        organizationId,
      );
      if (!result.apiKey) throw new Error("Resposta inválida da geração de chave");
      if (scopes.includes("leads:write") && !sameIntakeDestination(newDestination, EMPTY_INTAKE_DESTINATION)) {
        try {
          await settingsAPI.setApiKeyDestination(result.key.id, destinationRequest(newDestination), organizationId);
        } catch (error) {
          toast.error(getPublicErrorMessage(error, "A chave foi gerada, mas o destino dos leads não foi salvo. Use “Destino” na lista para tentar de novo."));
        }
      }
      return result.apiKey;
    },
    onSuccess: (apiKey) => {
      setNewKey(apiKey);
      setKeyName("");
      setNewDestination(EMPTY_INTAKE_DESTINATION);
      queryClient.invalidateQueries({ queryKey: ["api-keys", organizationId] });
      toast.success("Chave gerada. Copie agora: ela não aparece de novo.");
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível gerar a chave.")),
  });

  const deleteKey = useMutation({
    mutationFn: async (id: string) => {
      await settingsAPI.deleteApiKey(id, organizationId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["api-keys", organizationId] });
      toast.success("Chave removida.");
    },
    onError: (error: Error) => toast.error(getPublicErrorMessage(error, "Não foi possível remover a chave.")),
  });

  const toggleScope = (scope: ApiKeyScope) => {
    setScopes((current) => (current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope]));
  };

  const generate = () => {
    if (scopes.length === 0) {
      toast.error("Marque pelo menos uma permissão para a chave.");
      return;
    }
    const destinationError = scopes.includes("leads:write") ? intakeDestinationError(newDestination) : null;
    if (destinationError) {
      toast.error(destinationError);
      return;
    }
    generateKey.mutate();
  };

  const removeKey = (key: OrganizationApiKey) => {
    confirm.ask({
      title: `Remover a chave ${key.name}?`,
      text: "A chave para de funcionar na hora. Os sistemas que usam esta chave deixam de conseguir acessar o Vimob.",
      action: "Remover chave",
      run: () => deleteKey.mutate(key.id),
    });
  };

  const errorMessage = getIntegrationQueryErrorMessage(keysQuery.error, {
    moduleUnavailable: "A API ainda não está liberada para esta conta. Ligue o módulo antes de gerar chaves.",
    permissionDenied: "Seu perfil não pode ver nem gerar chaves de API.",
    loadFailed: "Não foi possível carregar as chaves. Verifique a conexão e tente de novo.",
  });

  return (
    <IntegrationDialogShell
      open={open}
      onClose={onClose}
      tourId="api-integration-dialog"
      idPrefix={PREFIX}
      icon={INTEGRATION_ICONS.code}
      title="API do Vimob"
      subtitle="Ligue o seu site, ERP ou outro sistema ao Vimob: leads, funil e imóveis."
      size="wide"
      badge={keysQuery.isSuccess ? (activeKeys ? { tone: "ok", text: `${activeKeys} ${activeKeys === 1 ? "chave ativa" : "chaves ativas"}` } : { tone: "g", text: "Nenhuma chave" }) : null}
      tabs={TABS}
    >
      <div id={integrationSectionDomId(PREFIX, "passos")} className="scroll-mt-2">
        <Section icon={ICONS.steps} title="Passo a passo" sub="O que a pessoa que vai programar a integração precisa fazer.">
          <div className="flex flex-col gap-[6px]">
            <StepRow n={1} title="Gere uma chave e marque o que ela pode fazer" sub="Na seção “Chaves”, logo abaixo. Escolha também o funil, a coluna e quem recebe os leads (filas ou um corretor fixo). Uma chave por sistema facilita trocar ou remover depois." />
            <StepRow n={2} title="Copie a chave na hora" sub="Ela aparece uma vez só. Guarde num lugar seguro e nunca coloque no código do site (frontend)." />
            <StepRow n={3} title="Mande a chave em todo pedido" sub={`Cabeçalho Authorization: Bearer SUA_CHAVE. Todos os endereços começam com ${base}.`} />
            <StepRow n={4} title="Faça um teste" sub="Comece pelo pedido de funis (GET /pipelines) ou crie um lead de teste. Os exemplos abaixo já vêm prontos para copiar." />
            <StepRow n={5} title="Quer ser avisado quando entra um lead?" sub="Isso é feito pelos avisos dos Webhooks: o Vimob chama o seu sistema na hora."
              action={<button type="button" className={B_SM} onClick={onOpenWebhooks}>Abrir Webhooks</button>} />
          </div>
          <LabeledRow label="Base" mono copy={{ value: base, label: "Endereço da API" }}>{base}</LabeledRow>
          <WarningRow title="A chave é uma senha" sub="Quem tiver a chave consegue fazer tudo o que ela permite. Se vazar, remova e gere outra." />
        </Section>
      </div>

      <div id={integrationSectionDomId(PREFIX, "chaves")} className="scroll-mt-2">
        <Section icon={ICONS.key} title="Chaves" sub="Cada chave tem as próprias permissões. Imóveis usam as permissões de quem gerou a chave.">
          {keysQuery.isLoading ? <PortalState icon={ICONS.key} title="Carregando as chaves…" text="Só um instante." /> : null}
          {keysQuery.isError ? (
            <PortalState
              icon={ICONS.key}
              title="Chaves indisponíveis"
              text={errorMessage}
              action={<button type="button" className={B} disabled={keysQuery.isFetching} onClick={() => void keysQuery.refetch()}>Tentar de novo</button>}
            />
          ) : null}
          {keysQuery.isSuccess ? (
            <>
              <div className="flex flex-col gap-[10px] rounded-[6px] bg-white p-[11px] dark:bg-white/[.06]">
                <p className="m-0 text-[12px]">Gerar chave nova</p>
                <TextField label="Apelido da chave" value={keyName} maxLength={80} placeholder="Ex.: Site institucional" onChange={setKeyName} />
                <div style={grid(260, 6)}>
                  {API_SCOPES.map((item) => (
                    <div key={item.scope} className="flex min-h-[42px] items-center gap-[10px] rounded-[6px] bg-[#f4f5f6] px-[11px] py-2 dark:bg-white/[.04]">
                      <div className="min-w-0 flex-1">
                        <div>{item.title}</div>
                        <p className={SS}>{item.description}</p>
                      </div>
                      <Toggle on={scopes.includes(item.scope)} label={item.title} onClick={() => toggleScope(item.scope)} />
                    </div>
                  ))}
                </div>
                {scopes.includes("leads:write") ? (
                  <IntakeDestinationSection
                    value={newDestination}
                    disabled={generateKey.isPending}
                    onChange={setNewDestination}
                    sub="Para onde vão os leads criados com esta chave"
                  />
                ) : null}
                <button type="button" className={cn(B_P, "self-end")} disabled={generateKey.isPending} onClick={generate}>
                  {generateKey.isPending ? "Gerando…" : "Gerar chave"}
                </button>
              </div>

              {newKey ? (
                <div className="flex flex-col gap-[6px] rounded-[6px] bg-[#fff1ec] p-[6px] dark:bg-[#ff4529]/15">
                  <div className="px-[5px] pt-[4px]">
                    <div className="text-[#b3330f] dark:text-[#ff8a73]">Sua chave nova: copie agora</div>
                    <p className={SS}>É a única vez que ela aparece inteira. Depois fica só o começo, para você reconhecer.</p>
                  </div>
                  <LabeledRow label="Chave" mono copy={{ value: newKey, label: "Chave de API" }}>{newKey}</LabeledRow>
                  <button type="button" className={cn(B_SM, "self-end")} onClick={() => setNewKey(null)}>Já guardei, esconder</button>
                </div>
              ) : null}

              {keys.length === 0 ? (
                <div className={ROW}><div className="min-w-0 flex-1"><div>Nenhuma chave gerada</div><p className={SS}>Gere a primeira acima.</p></div></div>
              ) : keys.map((key) => (
                <div key={key.id} className={cn(ROW, "flex-wrap")}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate">{key.name}</span>
                      <code className="text-[10px] text-[#666] dark:text-[var(--app-text-secondary)]">{key.key_prefix || key.id.slice(0, 8)}…</code>
                      {!key.is_active ? <Badge tone="g">Inativa</Badge> : null}
                    </div>
                    <p className={SS}>
                      Criada em {formatDate(key.created_at)}
                      {key.last_used_at ? ` · último uso em ${formatDate(key.last_used_at)}` : " · ainda não usada"}
                    </p>
                    {(key.scopes?.length ? key.scopes : ["leads:write"]).includes("leads:write") ? <p className={SS}>{destinationSummary(key)}</p> : null}
                  </div>
                  <div className="flex flex-wrap gap-[4px]">
                    {(key.scopes?.length ? key.scopes : ["leads:write"]).map((scope) => <Badge key={scope} tone="g" dot={false}>{scopeTitle(scope)}</Badge>)}
                  </div>
                  {(key.scopes?.length ? key.scopes : ["leads:write"]).includes("leads:write") ? (
                    <button type="button" className={B_SM} aria-expanded={editingDestination === key.id}
                      onClick={() => setEditingDestination(editingDestination === key.id ? null : key.id)}>
                      Destino
                    </button>
                  ) : null}
                  <button type="button" className={cn(B_SM, "text-destructive")} disabled={deleteKey.isPending} onClick={() => removeKey(key)}>Remover</button>
                  {editingDestination === key.id ? (
                    <KeyDestinationEditor apiKey={key} organizationId={organizationId} onDone={() => setEditingDestination(null)} />
                  ) : null}
                </div>
              ))}
            </>
          ) : null}
        </Section>
      </div>

      <div id={integrationSectionDomId(PREFIX, "leads")} className="scroll-mt-2">
        <Section icon={INTEGRATION_ICONS.inbox} title="Leads e funil" sub="Criar leads, consultar e saber em qual coluna do funil cada um está.">
          <EndpointList endpoints={LEAD_ENDPOINTS} />
          <div style={grid(360)}>
            <Example title="Criar um lead" code={createLeadExample(base)} />
            <Example title="Resposta (201)" code={CREATE_LEAD_RESPONSE} />
          </div>
          <p className={FL}>Campos para criar lead</p>
          <FieldList fields={LEAD_CREATE_FIELDS} />
          <p className={SS}>Mande sempre uma Idempotency-Key única por lead (8 a 128 letras): se repetir o pedido, o Vimob devolve o mesmo lead em vez de duplicar.</p>
          <p className={cn(FL, "mt-1")}>Filtros da lista de leads</p>
          <FieldList fields={LEAD_LIST_PARAMS} />
          <div style={grid(360)}>
            <Example title="Listar leads alterados desde 1º/12" code={listLeadsExample(base)} />
            <Example title="Funis e colunas" code={pipelinesExample(base)} />
          </div>
          <Example title="Resposta da lista (funil, coluna e corretor de cada lead)" code={LEAD_RESPONSE} />
        </Section>
      </div>

      <div id={integrationSectionDomId(PREFIX, "imoveis")} className="scroll-mt-2">
        <Section icon={ICONS.house} title="Imóveis" sub="Listar, criar, editar, desativar e reativar. Valem as mesmas regras de quando alguém cadastra pelo Vimob.">
          <EndpointList endpoints={PROPERTY_ENDPOINTS} />
          <p className={FL}>Campos principais do imóvel</p>
          <FieldList fields={PROPERTY_FIELDS} />
          <p className={SS}>A resposta traz todos os campos do imóvel, com os mesmos nomes do cadastro do Vimob. Para alterar, mande só o que mudou.</p>
          <div style={grid(360)}>
            <Example title="Criar um imóvel" code={createPropertyExample(base)} />
            <Example title="Desativar um imóvel" code={deactivatePropertyExample(base)} />
          </div>
        </Section>
      </div>

      <div id={integrationSectionDomId(PREFIX, "avisos")} className="scroll-mt-2">
        <Section
          icon={INTEGRATION_ICONS.send}
          title="Avisos automáticos para o seu sistema"
          sub="Em vez de perguntar toda hora, o seu sistema pode ser avisado na hora."
          actions={<button type="button" className={B_SM} onClick={onOpenWebhooks}>Configurar avisos</button>}
        >
          <div className="flex flex-col gap-[6px]">
            <div className={ROW}><div className="min-w-0 flex-1"><div>Lead criado</div><p className={SS}>Um lead novo entrou no Vimob, por qualquer canal.</p></div><code className="text-[10px]">lead.created</code></div>
            <div className={ROW}><div className="min-w-0 flex-1"><div>Lead voltou</div><p className={SS}>Quem já era lead entrou de novo.</p></div><code className="text-[10px]">lead.reentered</code></div>
            <div className={ROW}><div className="min-w-0 flex-1"><div>Lead mudou de coluna</div><p className={SS}>O lead foi para outra etapa do funil.</p></div><code className="text-[10px]">lead.stage_changed</code></div>
          </div>
          <p className={SS}>Os avisos são configurados em Webhooks › Avisar outro sistema, com o endereço do seu sistema. Cada aviso vai assinado para você conferir que veio do Vimob.</p>
        </Section>
      </div>

      <div id={integrationSectionDomId(PREFIX, "respostas")} className="scroll-mt-2">
        <Section icon={INTEGRATION_ICONS.reply} title="Respostas" sub="Todo erro vem no mesmo formato, com um código fixo para o seu sistema tratar.">
          <div className="flex flex-col gap-[6px]">
            {API_RESPONSES.map((response) => (
              <div key={`${response.status}-${response.code ?? ""}`} className={cn(ROW, "items-start")}>
                <StatusCode code={response.status} />
                <div className="min-w-0 flex-1">
                  <div>{response.description}</div>
                  {response.code ? <code className="text-[10px] text-[#666] dark:text-[var(--app-text-secondary)]">{response.code}</code> : null}
                </div>
              </div>
            ))}
          </div>
          <Example title="Formato do erro" code={ERROR_EXAMPLE} />
        </Section>
      </div>
      {confirm.dialog}
    </IntegrationDialogShell>
  );
}
