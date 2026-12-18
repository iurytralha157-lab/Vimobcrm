"use client";

/** Create or edit one webhook (incoming or outgoing). Opens over the webhooks pop-up. */

import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Field, ROW, SS, Section, Seg, SelectField, TextField, Toggle, grid } from "@/components/shared/settings-ui/settings-ui";
import { SearchableFilterSelect } from "@/components/shared/SearchableFilterSelect";
import { TagSelector } from "@/components/ui/tag-selector";
import { IntegrationDialogShell } from "@/components/features/integrations/integration-dialog/IntegrationDialogShell";
import { INTEGRATION_ICONS } from "@/components/features/integrations/integration-dialog/integration-icons";
import { ICONS } from "@/components/features/integrations/portal-dialog/portal-dialog-ui";
import {
  IntakeDestinationSection,
  intakeDestinationError,
  intakeDestinationFrom,
  intakeDestinationPayload,
  sameIntakeDestination,
  type IntakeDestination,
} from "@/components/features/integrations/integration-dialog/IntakeDestinationSection";
import { useCreateWebhook, useUpdateWebhook, type WebhookIntegration } from "@/hooks/use-webhooks";
import { useProperties } from "@/hooks/use-properties";
import { webhookBacklogPolicySchema, type WebhookBacklogPolicy } from "@/lib/validation/webhooks";
import { MAPPABLE_FIELDS, OUTGOING_EVENTS, type MappableField, type OutgoingEvent } from "./webhook-docs";

export const BACKLOG_POLICY_OPTIONS: ReadonlyArray<readonly [WebhookBacklogPolicy, string]> = [
  ["hold", "Guardar para eu revisar"],
  ["cancel", "Cancelar, sem reenviar"],
  ["drain", "Esperar terminar de enviar"],
];

type WebhookType = "incoming" | "outgoing";

type Draft = {
  type: WebhookType;
  name: string;
  tagIds: string[];
  propertyId: string;
  destination: IntakeDestination;
  mapping: Record<MappableField, string>;
  url: string;
  events: OutgoingEvent[];
  backlog: WebhookBacklogPolicy;
};

type Errors = Partial<Record<"name" | "url" | "events" | "mapping" | "destination", string>>;

const EMPTY_MAPPING = Object.fromEntries(MAPPABLE_FIELDS.map((field) => [field.key, ""])) as Record<MappableField, string>;

function draftFrom(webhook: WebhookIntegration | null, type: WebhookType): Draft {
  const mapping = { ...EMPTY_MAPPING };
  for (const field of MAPPABLE_FIELDS) mapping[field.key] = webhook?.field_mapping?.[field.key] ?? "";
  return {
    type: webhook?.type ?? type,
    name: webhook?.name ?? "",
    tagIds: webhook?.target_tag_ids ?? [],
    propertyId: webhook?.field_mapping?.interest_property_id ?? webhook?.target_property_id ?? "",
    destination: intakeDestinationFrom({
      pipelineId: webhook?.target_pipeline_id,
      stageId: webhook?.target_stage_id,
      userId: webhook?.target_user_id,
    }),
    mapping,
    url: webhook?.webhook_url ?? "",
    events: webhook
      ? (webhook.trigger_events ?? []).filter((event): event is OutgoingEvent => OUTGOING_EVENTS.some((item) => item.value === event))
      : ["lead.created", "lead.reentered"],
    backlog: "hold",
  };
}

function fieldMappingFrom(draft: Draft) {
  const mapping: Record<string, string> = {};
  for (const field of MAPPABLE_FIELDS) {
    const value = draft.mapping[field.key].trim();
    if (value) mapping[field.key] = value;
  }
  if (draft.propertyId) mapping.interest_property_id = draft.propertyId;
  return mapping;
}

export function WebhookFormDialog({
  open,
  onClose,
  webhook,
  initialType,
}: Readonly<{ open: boolean; onClose: () => void; webhook: WebhookIntegration | null; initialType: WebhookType }>) {
  const initial = useMemo(() => draftFrom(webhook, initialType), [webhook, initialType]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const createWebhook = useCreateWebhook();
  const updateWebhook = useUpdateWebhook();
  const { data: properties = [], isLoading: propertiesLoading } = useProperties();
  const saving = createWebhook.isPending || updateWebhook.isPending;
  const editing = Boolean(webhook);
  const incoming = draft.type === "incoming";
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  const propertyOptions = useMemo(
    () => properties.map((property) => ({
      value: property.id,
      label: [property.code, property.title].filter(Boolean).join(" · ") || property.id,
      keywords: [property.code, property.title].filter((value): value is string => Boolean(value)),
    })),
    [properties],
  );

  const update = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors({});
  };

  const validate = (): Errors => {
    const next: Errors = {};
    const name = draft.name.trim();
    if (!name) next.name = "Dê um nome para reconhecer o webhook.";
    else if (name.length > 180) next.name = "Use até 180 letras.";
    if (!incoming) {
      const url = draft.url.trim();
      if (!url) next.url = "Informe o endereço que vai receber os avisos.";
      else if (!/^https:\/\/[^\s]+\.[^\s]+/.test(url)) next.url = "O endereço precisa começar com https://";
      if (draft.events.length === 0) next.events = "Escolha pelo menos um aviso.";
    } else {
      if (Object.values(draft.mapping).some((value) => value.trim().length > 120)) {
        next.mapping = "Cada nome de campo pode ter até 120 letras.";
      }
      const destinationError = intakeDestinationError(draft.destination);
      if (destinationError) next.destination = destinationError;
    }
    return next;
  };

  const save = async () => {
    if (saving) return;
    const nextErrors = validate();
    setErrors(nextErrors);
    const first = Object.values(nextErrors)[0];
    if (first) {
      toast.error(first);
      return;
    }
    const destination = intakeDestinationPayload(draft.destination);
    // Only send the broker when it changed, so the rest keeps saving before the 18/12 database update.
    const destinationChanged = !sameIntakeDestination(draft.destination, initial.destination);
    try {
      if (!webhook) {
        await createWebhook.mutateAsync(incoming
          ? {
            name: draft.name.trim(),
            type: "incoming",
            target_tag_ids: draft.tagIds.length > 0 ? draft.tagIds : undefined,
            field_mapping: fieldMappingFrom(draft),
            target_pipeline_id: destination.pipelineId || undefined,
            target_stage_id: destination.stageId || undefined,
            target_user_id: destination.userId || undefined,
          }
          : { name: draft.name.trim(), type: "outgoing", webhook_url: draft.url.trim(), trigger_events: draft.events });
      } else {
        await updateWebhook.mutateAsync(incoming
          ? {
            id: webhook.id,
            name: draft.name.trim(),
            target_tag_ids: draft.tagIds,
            field_mapping: fieldMappingFrom(draft),
            ...(destinationChanged
              ? {
                target_pipeline_id: destination.pipelineId,
                target_stage_id: destination.stageId,
                ...(destination.userId !== initial.destination.userId || draft.destination.mode !== initial.destination.mode
                  ? { target_user_id: destination.userId }
                  : {}),
              }
              : {}),
          }
          : { id: webhook.id, name: draft.name.trim(), webhook_url: draft.url.trim(), trigger_events: draft.events, backlog_policy: draft.backlog });
      }
      onClose();
    } catch {
      // The mutation already shows the reason; keep the form open to fix it.
    }
  };

  const toggleEvent = (event: OutgoingEvent) => {
    update({ events: draft.events.includes(event) ? draft.events.filter((item) => item !== event) : [...draft.events, event] });
  };

  return (
    <IntegrationDialogShell
      open={open}
      onClose={onClose}
      tourId="webhook-form-dialog"
      idPrefix="whf"
      icon={incoming ? INTEGRATION_ICONS.inbox : INTEGRATION_ICONS.send}
      title={editing ? `Editar ${webhook?.name ?? "webhook"}` : incoming ? "Novo webhook de entrada" : "Novo aviso para outro sistema"}
      subtitle={incoming ? "Recebe leads de um site, formulário ou ferramenta (Zapier, Make, RD…)." : "Avisa outro sistema na hora em que um lead entra no Vimob."}
      dirty={dirty}
      saving={saving}
      onSave={() => void save()}
      saveLabel={editing ? "Salvar alterações" : "Criar webhook"}
    >
      <Section icon={ICONS.key} title="Básico" sub="O nome aparece só aqui dentro do Vimob.">
        {!editing ? (
          <Seg<WebhookType>
            label="Tipo de webhook"
            value={draft.type}
            options={[["incoming", "Receber leads"], ["outgoing", "Avisar outro sistema"]]}
            onChange={(type) => update({ type })}
          />
        ) : null}
        <TextField
          label="Nome"
          required
          value={draft.name}
          maxLength={180}
          placeholder={incoming ? "Ex.: Formulário do site" : "Ex.: Aviso para o ERP"}
          error={errors.name}
          onChange={(name) => update({ name })}
        />
      </Section>

      {incoming ? (
        <>
          <IntakeDestinationSection
            value={draft.destination}
            disabled={saving}
            onChange={(destination) => update({ destination })}
          />
          {errors.destination ? <span className="text-[11px] text-destructive" role="alert">{errors.destination}</span> : null}

          <Section icon={ICONS.funnel} title="O que acontece com o lead" sub="Etiquetas e imóvel que entram em todo lead deste webhook.">
            <div style={grid(240)}>
              <Field label="Tags automáticas" help="Entram em todo lead que chegar por este webhook.">
                {() => (
                  <TagSelector
                    selectedTagIds={draft.tagIds}
                    onSelectTag={(tagId) => { if (!draft.tagIds.includes(tagId)) update({ tagIds: [...draft.tagIds, tagId] }); }}
                    onRemoveTag={(tagId) => update({ tagIds: draft.tagIds.filter((id) => id !== tagId) })}
                    placeholder="Adicionar tags…"
                    triggerClassName="h-[34px] w-full justify-start rounded-[6px] border-0 bg-white px-[11px] !text-[12px] font-light dark:bg-white/[.06]"
                    contentClassName="[&_button]:!text-[12px] [&_input]:!text-[12px] [&_p]:!text-[12px]"
                  />
                )}
              </Field>
              <Field label="Imóvel de interesse padrão" help="Usado quando o envio não traz property_id nem property_code.">
                {() => (
                  <SearchableFilterSelect
                    ariaLabel="Imóvel de interesse padrão"
                    allLabel="Nenhum imóvel"
                    value={draft.propertyId || null}
                    options={propertyOptions}
                    onChange={(propertyId) => update({ propertyId: propertyId ?? "" })}
                    loading={propertiesLoading}
                    className="h-[34px] w-full rounded-[6px] border-0 bg-white px-[11px] !text-[12px] font-light dark:bg-white/[.06]"
                    popupClassName="z-[165]"
                    modal
                  />
                )}
              </Field>
            </div>
          </Section>

          <Section
            icon={INTEGRATION_ICONS.list}
            title="Nomes dos campos no seu sistema"
            sub="Só preencha se o seu sistema manda com outro nome. Ex.: o site manda “celular” em vez de “phone”."
          >
            <div style={grid(220)}>
              {MAPPABLE_FIELDS.map((field) => (
                <TextField
                  key={field.key}
                  label={field.label}
                  value={draft.mapping[field.key]}
                  maxLength={120}
                  placeholder={field.key}
                  onChange={(value) => update({ mapping: { ...draft.mapping, [field.key]: value } })}
                />
              ))}
            </div>
            {errors.mapping ? <span className="text-[11px] text-destructive" role="alert">{errors.mapping}</span> : null}
            <p className={SS}>Os nomes padrão (e os apelidos da lista de campos aceitos) continuam funcionando.</p>
          </Section>
        </>
      ) : (
        <>
          <Section icon={ICONS.link} title="Para onde vai o aviso" sub="Endereço do outro sistema. Precisa ser https.">
            <TextField
              label="Endereço (URL)"
              required
              type="url"
              inputMode="url"
              value={draft.url}
              maxLength={2048}
              placeholder="https://seu-sistema.com.br/webhooks/vimob"
              error={errors.url}
              onChange={(url) => update({ url })}
            />
          </Section>
          <Section icon={INTEGRATION_ICONS.send} title="Quais avisos mandar" sub="Marque quantos quiser.">
            <div className="flex flex-col gap-[6px]">
              {OUTGOING_EVENTS.map((event) => (
                <div key={event.value} className={ROW}>
                  <div className="min-w-0 flex-1">
                    <div>{event.label} <code className="ml-1 text-[10px] text-[#666] dark:text-[var(--app-text-secondary)]">{event.value}</code></div>
                    <p className={SS}>{event.description}</p>
                  </div>
                  <Toggle on={draft.events.includes(event.value)} label={event.label} onClick={() => toggleEvent(event.value)} />
                </div>
              ))}
            </div>
            {errors.events ? <span className="text-[11px] text-destructive" role="alert">{errors.events}</span> : null}
          </Section>
          {editing ? (
            <Section icon={INTEGRATION_ICONS.shield} title="Avisos que ainda estão na fila" sub="Se você mudar o endereço ou os avisos, o que fazer com o que ainda não foi entregue.">
              <SelectField<WebhookBacklogPolicy>
                label="Avisos pendentes"
                value={draft.backlog}
                options={BACKLOG_POLICY_OPTIONS}
                onChange={(value) => {
                  const parsed = webhookBacklogPolicySchema.safeParse(value);
                  if (parsed.success) update({ backlog: parsed.data });
                }}
              />
              {(webhook?.held_deliveries ?? 0) > 0 ? <p className={SS}>{webhook?.held_deliveries} avisos guardados para revisão.</p> : null}
            </Section>
          ) : null}
        </>
      )}
    </IntegrationDialogShell>
  );
}
