"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { B_SM, Section, TextField, grid } from "@/components/shared/settings-ui/settings-ui";
import {
  ExternalButton,
  ICONS,
  LabeledRow,
  PortalDialogShell,
  PortalState,
  PortalSubDialog,
  StatRow,
  StepRow,
  formatPortalDate,
  maskToken,
  portalSectionDomId,
  WarningRow,
} from "@/components/features/integrations/portal-dialog/portal-dialog-ui";
import {
  PortalLeadDestination,
  leadDestinationFrom,
  leadDestinationInput,
  type LeadDestination,
} from "@/components/features/integrations/portal-dialog/PortalLeadDestination";
import { GrupoOLXIntegrationSettings } from "@/components/features/integrations/GrupoOLXIntegrationSettings";
import {
  getGrupoOLXPublicURLs,
  useActivateGrupoOLXIntegration,
  useGrupoOLXIntegration,
  useGrupoOLXPublications,
  useSaveGrupoOLXIntegration,
  type GrupoOLXIntegration,
} from "@/hooks/use-grupo-olx-integration";

const PREFIX = "cp";
const CANAL_PRO_URL = "https://canalpro.grupozap.com";
const CRM_NAME = "Vimob CRM";

const TABS = [
  { id: "passos", label: "Passo a passo" },
  { id: "contato", label: "Dados do anunciante" },
  { id: "destino", label: "Destino dos leads" },
  { id: "urls", label: "Endereços para o Canal Pro" },
  { id: "xml", label: "Imóveis" },
] as const;

type Draft = {
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  detailBaseURL: string;
  destination: LeadDestination;
};

type Errors = Partial<Record<"contactName" | "contactEmail" | "detailBaseURL" | "destination", string>>;

function settingText(settings: Record<string, unknown> | null | undefined, key: string) {
  const value = settings?.[key];
  return typeof value === "string" ? value : "";
}

function draftFrom(integration?: GrupoOLXIntegration | null): Draft {
  const settings = integration?.settings as Record<string, unknown> | undefined;
  return {
    contactName: settingText(settings, "contact_name"),
    contactEmail: settingText(settings, "contact_email"),
    contactPhone: settingText(settings, "contact_phone"),
    detailBaseURL: settingText(settings, "detail_base_url"),
    destination: leadDestinationFrom(integration),
  };
}

function statusBadge(integration?: GrupoOLXIntegration | null) {
  if (integration?.lead_webhook_available === false) return { tone: "o" as const, text: "Leads aguardando liberação do Grupo OLX" };
  if (integration?.status === "connected") return { tone: "ok" as const, text: "Recebendo leads" };
  if (integration?.is_active) return { tone: "o" as const, text: "Aguardando o Canal Pro" };
  if (integration?.status === "paused") return { tone: "g" as const, text: "Pausado" };
  return { tone: "o" as const, text: "Falta configurar" };
}

export function CanalProIntegrationDialog({ open, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const integrationQuery = useGrupoOLXIntegration({ enabled: open });
  const integration = integrationQuery.data;
  const persisted = useMemo(() => draftFrom(integration), [integration]);
  const [draft, setDraft] = useState<Draft>(persisted);
  const [saved, setSaved] = useState<Draft>(persisted);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const publicationsQuery = useGrupoOLXPublications({ enabled: open });
  const saveIntegration = useSaveGrupoOLXIntegration();
  const activateIntegration = useActivateGrupoOLXIntegration();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Mantém o formulário alinhado ao último estado salvo no servidor.
    setDraft(persisted);
    setSaved(persisted);
  }, [persisted]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const urls = getGrupoOLXPublicURLs(integration);
  const secretMissing = integration?.lead_webhook_available === false;
  const publications = publicationsQuery.data;
  const xmlCount = publications
    ? publications.filter((publication) => publication.canonical_managed
      ? publication.canonical_desired_state === "published" && publication.canonical_published_version != null
      : publication.is_enabled !== false).length
    : null;

  const update = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = { ...current };
      Object.keys(patch).forEach((key) => delete next[key as keyof Errors]);
      return next;
    });
  };

  const validate = (): Errors => {
    const next: Errors = {};
    if (!draft.contactName.trim()) next.contactName = "Informe o nome do contato.";
    const email = draft.contactEmail.trim();
    if (!email) next.contactEmail = "Informe o e-mail do contato.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.contactEmail = "Informe um e-mail válido.";
    const detail = draft.detailBaseURL.trim();
    if (detail && !/^https:\/\/[^\s/]+/i.test(detail)) next.detailBaseURL = "O endereço precisa começar com https://";
    if (draft.destination.mode === "fixo" && !draft.destination.assignedUserId) next.destination = "Escolha o corretor que recebe os leads.";
    return next;
  };

  const handleSave = async () => {
    if (saving) return;
    const nextErrors = validate();
    setErrors(nextErrors);
    const firstError = Object.keys(nextErrors)[0];
    if (firstError) {
      toast.error(Object.values(nextErrors)[0]);
      document.getElementById(portalSectionDomId(PREFIX, firstError === "destination" ? "destino" : "contato"))?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setSaving(true);
    try {
      const result = await saveIntegration.mutateAsync({
        ...leadDestinationInput(draft.destination),
        settings: {
          contact_name: draft.contactName.trim(),
          contact_email: draft.contactEmail.trim(),
          contact_phone: draft.contactPhone.trim(),
          detail_base_url: draft.detailBaseURL.trim(),
        },
      });
      // The addresses only exist once the integration is on; it can be turned on only after Grupo OLX sends the SECRET_KEY.
      const current = (result ?? integration) as GrupoOLXIntegration | null | undefined;
      if (!current?.is_active && current?.status !== "paused" && current?.lead_webhook_available !== false) {
        await activateIntegration.mutateAsync();
      }
    } catch {
      // The mutation already shows the reason.
    } finally {
      setSaving(false);
    }
  };

  const loading = integrationQuery.isLoading;
  const failed = !loading && integrationQuery.isError;
  const ready = !loading && !failed;

  return (
    <>
      <PortalDialogShell
        open={open}
        onClose={onClose}
        tourId="grupo-olx-integration-dialog"
        idPrefix={PREFIX}
        icon={ICONS.house}
        title="Canal Pro (ZAP, VivaReal e OLX)"
        subtitle="Publica os imóveis no ZAP, VivaReal e OLX e recebe os leads direto no funil."
        badge={ready ? statusBadge(integration) : null}
        tabs={ready ? TABS : undefined}
        dirty={ready && dirty}
        saving={saving}
        onSave={ready ? () => void handleSave() : undefined}
      >
        {loading ? <PortalState icon={ICONS.house} title="Carregando a integração…" text="Só um instante." /> : null}
        {failed ? (
          <PortalState icon={ICONS.house} title="Não foi possível abrir a integração" text="Tente de novo em alguns instantes."
            action={<button type="button" className={B_SM} onClick={() => void integrationQuery.refetch()}>Tentar de novo</button>} />
        ) : null}
        {ready ? (
          <>
            <div id={portalSectionDomId(PREFIX, "passos")} className="scroll-mt-2">
              <Section icon={ICONS.steps} title="Passo a passo" sub="Aqui não precisa mandar e-mail: você mesmo cola os endereços no Canal Pro.">
                <div className="flex flex-col gap-[6px]">
                  <StepRow n={1} title="Preencha os dados do anunciante e o destino dos leads" sub="Nas seções logo abaixo. Depois clique em “Salvar integração”." />
                  <StepRow n={2} title="Cadastre o XML de imóveis no Canal Pro"
                    sub="Canal Pro › Configurações › Integração de anúncios › escolha a integração por feed › cole o endereço “XML de imóveis”."
                    action={<ExternalButton href={CANAL_PRO_URL}>Abrir Canal Pro</ExternalButton>} />
                  <StepRow n={3} title="Ligue o recebimento de leads"
                    sub="Canal Pro › Configurações › Integrações › aba Leads › “Receber leads no CRM” › Configurar. Em Nome do CRM escreva Vimob CRM e cole o endereço “Leads”." />
                  <StepRow n={4} title="Cole o endereço de relatórios" sub="Na mesma tela de Integração de anúncios, no campo de relatórios. Ele mostra aqui se algum imóvel foi recusado." />
                  <StepRow n={5} title="Confira" sub="Em até 24 horas o portal lê o XML. Quando chegar o primeiro lead, ele aparece no funil e o selo fica verde." />
                </div>
              </Section>
            </div>

            <div id={portalSectionDomId(PREFIX, "contato")} className="scroll-mt-2">
              <Section icon={ICONS.person} title="Dados do anunciante" sub="Vão no cabeçalho do XML que o portal lê.">
                <div style={grid(240)}>
                  <TextField label="Nome do contato" required value={draft.contactName} maxLength={200} error={errors.contactName} onChange={(contactName) => update({ contactName })} />
                  <TextField label="E-mail do contato" required type="email" inputMode="email" value={draft.contactEmail} maxLength={320} error={errors.contactEmail} onChange={(contactEmail) => update({ contactEmail })} />
                  <TextField label="Telefone do contato" inputMode="tel" value={draft.contactPhone} maxLength={80} onChange={(contactPhone) => update({ contactPhone })} />
                  <TextField label="Endereço do imóvel no seu site" type="url" inputMode="url" value={draft.detailBaseURL} maxLength={2048}
                    placeholder="https://suaimobiliaria.com.br/imoveis" help="Opcional. Começa com https://" error={errors.detailBaseURL}
                    onChange={(detailBaseURL) => update({ detailBaseURL })} />
                </div>
              </Section>
            </div>

            <PortalLeadDestination
              domId={portalSectionDomId(PREFIX, "destino")}
              sub="Onde cada lead do ZAP, VivaReal e OLX entra e quem recebe."
              value={draft.destination}
              onChange={(destination) => { update({ destination }); setErrors((current) => ({ ...current, destination: undefined })); }}
            />
            {errors.destination ? <span className="-mt-2 text-[11px] text-destructive" role="alert">{errors.destination}</span> : null}

            <div id={portalSectionDomId(PREFIX, "urls")} className="scroll-mt-2">
              <Section icon={ICONS.link} title="Endereços para o Canal Pro" sub="Copie e cole sem mudar nenhuma letra. Aparecem depois de salvar.">
                <LabeledRow label="Nome do CRM" labelWidth={110} copy={{ value: CRM_NAME, label: "Nome do CRM" }}>{CRM_NAME}</LabeledRow>
                {urls ? (
                  <>
                    <LabeledRow label="XML de imóveis" labelWidth={110} mono copy={{ value: urls.feedURL, label: "Endereço do XML" }}>{maskToken(urls.feedURL, integration?.feed_token)}</LabeledRow>
                    <LabeledRow label="Leads" labelWidth={110} mono copy={{ value: urls.leadWebhookURL, label: "Endereço de leads" }}>{maskToken(urls.leadWebhookURL, integration?.webhook_token)}</LabeledRow>
                    <LabeledRow label="Relatórios" labelWidth={110} mono copy={{ value: urls.importReportURL, label: "Endereço de relatórios" }}>{maskToken(urls.importReportURL, integration?.webhook_token)}</LabeledRow>
                  </>
                ) : (
                  <LabeledRow label="Endereços" labelWidth={110}>Aparecem depois de salvar e ligar a integração.</LabeledRow>
                )}
                {secretMissing ? (
                  <WarningRow
                    title="Recebimento de leads aguardando o Grupo OLX"
                    sub="O Vimob pediu ao Grupo OLX a senha de integração. Enquanto ela não chega, o Canal Pro não pode ser ligado e os endereços não aparecem. Os dados que você salvar aqui ficam guardados."
                  />
                ) : null}
              </Section>
            </div>

            <div id={portalSectionDomId(PREFIX, "xml")} className="scroll-mt-2">
              <Section
                icon={ICONS.homeSmall}
                title="Imóveis"
                sub="Quais imóveis vão para o portal. Liberar ou tirar do XML é feito na Ficha 360 do imóvel."
                actions={<button type="button" className={B_SM} onClick={() => setPropertiesOpen(true)}>Ver imóveis</button>}
              >
                <div style={grid(240)}>
                  <StatRow label="XML lido pelo portal" value={formatPortalDate(integration?.last_feed_accessed_at)} />
                  <StatRow label="Último lead recebido" value={formatPortalDate(integration?.last_lead_received_at)} />
                  <StatRow label="Último relatório" value={formatPortalDate(integration?.last_import_report_at)} />
                  <StatRow label="Imóveis no XML" value={xmlCount ?? "—"} />
                </div>
              </Section>
            </div>
          </>
        ) : null}
      </PortalDialogShell>

      <PortalSubDialog
        open={propertiesOpen}
        onClose={() => setPropertiesOpen(false)}
        title="Imóveis do Canal Pro"
        subtitle="Referência e tipo de destaque de cada imóvel, relatórios do portal, pausar e renovar endereços."
      >
        <GrupoOLXIntegrationSettings />
      </PortalSubDialog>
    </>
  );
}
