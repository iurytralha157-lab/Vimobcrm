"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { B, B_SM, Field, IN, ROW, Section, TextField, grid } from "@/components/shared/settings-ui/settings-ui";
import {
  ExternalButton,
  ICONS,
  LabeledRow,
  PortalDialogShell,
  PortalState,
  PortalSubDialog,
  StatRow,
  StepRow,
  copyText,
  formatPortalDate,
  maskToken,
  portalSectionDomId,
} from "@/components/features/integrations/portal-dialog/portal-dialog-ui";
import {
  PortalLeadDestination,
  leadDestinationFrom,
  leadDestinationInput,
  type LeadDestination,
} from "@/components/features/integrations/portal-dialog/PortalLeadDestination";
import {
  useActivateChavesNaMaoIntegration,
  useChavesNaMaoIntegration,
  useChavesNaMaoPublications,
  useSaveChavesNaMaoIntegration,
} from "@/hooks/integrations/chaves-na-mao";
import { getChavesNaMaoFeedURL, getChavesNaMaoLeadWebhookURL, isChavesNaMaoHomologationRequired } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/api/vimob-error";
import { cn } from "@/lib/utils";
import type { ChavesNaMaoIntegration } from "@/lib/validation";
import { ChavesNaMaoIntegrationSettings } from "./ChavesNaMaoIntegrationSettings";

const PREFIX = "cnm";
const PANEL_URL = "https://painel.chavesnamao.com.br";
const SUPPORT_EMAIL = "atendimento@chavesnamao.com.br";
const EMAIL_SUBJECT = "Ativação da integração de leads por webhook";
const FEED_SETTING_KEYS = ["contact_name", "contact_email", "contact_phone", "detail_base_url"] as const;

const TABS = [
  { id: "passos", label: "Passo a passo" },
  { id: "conta", label: "Conta no portal" },
  { id: "destino", label: "Destino dos leads" },
  { id: "email", label: "E-mail de ativação" },
  { id: "xml", label: "Imóveis no XML" },
] as const;

type Draft = {
  company: string;
  document: string;
  email: string;
  token: string;
  destination: LeadDestination;
};

type Errors = Partial<Record<"company" | "document" | "email" | "token" | "destination", string>>;

function settingText(settings: Record<string, unknown> | null | undefined, key: string) {
  const value = settings?.[key];
  return typeof value === "string" ? value : "";
}

function draftFrom(integration?: ChavesNaMaoIntegration | null): Draft {
  const settings = integration?.settings as Record<string, unknown> | undefined;
  return {
    company: settingText(settings, "account_company_name"),
    document: settingText(settings, "account_document"),
    email: settingText(settings, "lead_account_email"),
    token: "",
    destination: leadDestinationFrom(integration),
  };
}

function sameDraft(a: Draft, b: Draft) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function validDocument(value: string) {
  return /^[0-9./ -]+$/.test(value) && [11, 14].includes(value.replace(/\D/g, "").length);
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function activationEmailBody(draft: Pick<Draft, "company" | "document" | "email">, leadURL: string | null) {
  return [
    "Olá, equipe Chaves na Mão,",
    "",
    "Peço a ativação da integração de leads por webhook da nossa conta.",
    "",
    `Empresa: ${draft.company.trim() || "[NOME DA EMPRESA]"}`,
    `CPF ou CNPJ: ${draft.document.trim() || "[CPF OU CNPJ]"}`,
    `E-mail cadastrado: ${draft.email.trim() || "[E-MAIL DA CONTA]"}`,
    `URL do webhook: ${leadURL || "[salve a integração para gerar a URL]"}`,
    "",
    "O CRM é o Vimob. Podem enviar um lead de teste.",
    "",
    "Obrigado!",
  ].join("\n");
}

export function ChavesNaMaoIntegrationDialog({ open, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const integrationQuery = useChavesNaMaoIntegration({ enabled: open });
  const homologationRequired = isChavesNaMaoHomologationRequired(integrationQuery.error);
  const homologationOpen = integrationQuery.isSuccess && !integrationQuery.isError;
  const integration = integrationQuery.data;
  const persisted = useMemo(() => draftFrom(integration), [integration]);
  const [draft, setDraft] = useState<Draft>(persisted);
  const [saved, setSaved] = useState<Draft>(persisted);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const publicationsQuery = useChavesNaMaoPublications({ enabled: open && homologationOpen });
  const saveIntegration = useSaveChavesNaMaoIntegration(homologationOpen);
  const activateIntegration = useActivateChavesNaMaoIntegration(homologationOpen);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Mantém o formulário alinhado ao último estado salvo no servidor.
    setDraft(persisted);
    setSaved(persisted);
  }, [persisted]);

  const dirty = !sameDraft(draft, saved);
  const leadURL = getChavesNaMaoLeadWebhookURL(integration);
  const feedURL = getChavesNaMaoFeedURL(integration);
  const tokenConfigured = integration?.lead_token_configured === true;
  const ready = Boolean(integration?.is_active && tokenConfigured && saved.email);
  const emailBody = activationEmailBody(draft, leadURL);
  const xmlCount = publicationsQuery.data
    ? publicationsQuery.data.filter((publication) => publication.is_enabled && (publication.status === "exported" || publication.status === "valid")).length
    : null;
  const gmailURL = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(SUPPORT_EMAIL)}&su=${encodeURIComponent(EMAIL_SUBJECT)}&body=${encodeURIComponent(emailBody)}`;

  const update = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = { ...current };
      Object.keys(patch).forEach((key) => delete next[key as keyof Errors]);
      if (patch.destination) delete next.destination;
      return next;
    });
  };

  const validate = (): Errors => {
    const next: Errors = {};
    if (!draft.company.trim()) next.company = "Informe o nome da empresa.";
    if (!draft.document.trim()) next.document = "Informe o CPF ou CNPJ.";
    else if (!validDocument(draft.document.trim())) next.document = "CPF tem 11 números e CNPJ tem 14.";
    if (!draft.email.trim()) next.email = "Informe o e-mail da conta no portal.";
    else if (!validEmail(draft.email.trim())) next.email = "Informe um e-mail válido.";
    const token = draft.token.trim();
    if (!token && !tokenConfigured) next.token = "Cole o token do painel do Chaves na Mão.";
    else if (/[\s:]/.test(token)) next.token = "O token não pode ter espaços nem dois-pontos.";
    if (draft.destination.mode === "fixo" && !draft.destination.assignedUserId) next.destination = "Escolha o corretor que recebe os leads.";
    return next;
  };

  const handleSave = async () => {
    if (!homologationOpen || saving) return;
    const nextErrors = validate();
    setErrors(nextErrors);
    const firstError = Object.keys(nextErrors)[0];
    if (firstError) {
      toast.error(Object.values(nextErrors)[0]);
      const section = firstError === "destination" ? "destino" : "conta";
      document.getElementById(portalSectionDomId(PREFIX, section))?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const settings: Record<string, string> = {};
    FEED_SETTING_KEYS.forEach((key) => {
      const value = settingText(integration?.settings as Record<string, unknown> | undefined, key);
      if (value) settings[key] = value;
    });
    settings.account_company_name = draft.company.trim();
    settings.account_document = draft.document.trim();
    const token = draft.token.trim();
    setSaving(true);
    try {
      const result = await saveIntegration.mutateAsync({
        leadAccountEmail: draft.email.trim(),
        ...(token ? { leadToken: token } : {}),
        ...leadDestinationInput(draft.destination),
        settings,
      });
      setDraft((current) => ({ ...current, token: "" }));
      // Leads are only accepted while the integration is active.
      if (!result?.is_active && (token || result?.lead_token_configured)) await activateIntegration.mutateAsync();
    } catch {
      // The mutation already shows the reason.
    } finally {
      setSaving(false);
    }
  };

  const emailActions = (
    <>
      <button type="button" className={B_SM} onClick={() => void copyText(emailBody, "Texto do e-mail")}>Copiar texto</button>
      <a className={cn(B_SM, "bg-[#ff4529] text-white dark:bg-[#ff4529]")} href={gmailURL} target="_blank" rel="noreferrer">Abrir no Gmail</a>
    </>
  );

  const loading = integrationQuery.isLoading;
  const blocked = !loading && !homologationOpen;

  return (
    <>
      <PortalDialogShell
        open={open}
        onClose={onClose}
        tourId="chaves-na-mao-integration-dialog"
        idPrefix={PREFIX}
        icon={ICONS.key}
        title="Chaves na Mão"
        subtitle="Publica os imóveis por XML e recebe os leads do portal direto no funil."
        badge={homologationOpen ? (ready ? { tone: "ok", text: "Pronto para receber leads" } : { tone: "o", text: "Falta configurar" }) : null}
        tabs={homologationOpen ? TABS : undefined}
        dirty={homologationOpen && dirty}
        saving={saving}
        onSave={homologationOpen ? () => void handleSave() : undefined}
      >
        {loading ? <PortalState icon={ICONS.key} title="Carregando a integração…" text="Só um instante." /> : null}
        {blocked ? (
          <PortalState
            icon={ICONS.key}
            title={homologationRequired ? "Integração ainda não liberada" : "Não foi possível abrir a integração"}
            text={homologationRequired
              ? "O Chaves na Mão ainda não foi ligado no servidor do Vimob. Fale com o suporte do Vimob para liberar."
              : getPublicErrorMessage(integrationQuery.error, "Tente de novo em alguns instantes.")}
            action={homologationRequired ? undefined : <button type="button" className={B} onClick={() => void integrationQuery.refetch()}>Tentar de novo</button>}
          />
        ) : null}
        {homologationOpen ? (
          <>
            <div id={portalSectionDomId(PREFIX, "passos")} className="scroll-mt-2">
              <Section icon={ICONS.steps} title="Passo a passo" sub="Leva uns 5 minutos. Faça na ordem.">
                <div className="flex flex-col gap-[6px]">
                  <StepRow n={1} title="Pegue o token no painel do Chaves na Mão"
                    sub="Entre na conta do portal › Meus Dados › role até o fim › Dados Adicionais › copie o “Token Integração de leads”."
                    action={<ExternalButton href={PANEL_URL}>Abrir painel</ExternalButton>} />
                  <StepRow n={2} title="Preencha os dados da conta aqui embaixo" sub="Nome da empresa, CPF ou CNPJ, e-mail da conta no portal e o token." />
                  <StepRow n={3} title="Escolha para onde vão os leads" sub="Funil, etapa e roleta (ou um corretor fixo)." />
                  <StepRow n={4} title="Salve e mande o e-mail de ativação" sub="O texto fica pronto na seção “E-mail de ativação”. Mande a partir do e-mail da conta no portal." />
                  <StepRow n={5} title="Espere o lead de teste" sub="O Chaves na Mão ativa e manda um lead de teste. Ele aparece no funil e o selo fica verde." />
                </div>
              </Section>
            </div>

            <div id={portalSectionDomId(PREFIX, "conta")} className="scroll-mt-2">
              <Section icon={ICONS.building} title="Conta no Chaves na Mão" sub="Os dados precisam ser iguais aos do cadastro no portal.">
                <div style={grid(240)}>
                  <TextField label="Nome da empresa" required value={draft.company} maxLength={160} error={errors.company} onChange={(company) => update({ company })} />
                  <TextField label="CPF ou CNPJ" required value={draft.document} maxLength={20} inputMode="numeric" error={errors.document} onChange={(document) => update({ document })} />
                  <TextField label="E-mail da conta no portal" required type="email" inputMode="email" value={draft.email} maxLength={320} error={errors.email}
                    help="O portal assina cada lead com este e-mail." onChange={(email) => update({ email })} />
                  <Field label="Token Integração de leads" required help="Fica guardado em segredo. Ninguém consegue ver depois de salvo.">
                    {(id) => (
                      <>
                        <input id={id} className={IN} type="password" autoComplete="new-password" spellCheck={false} maxLength={512}
                          value={draft.token} aria-invalid={errors.token ? true : undefined}
                          placeholder={tokenConfigured ? "Token salvo. Cole outro para trocar." : "Cole aqui o token do portal"}
                          onChange={(event) => update({ token: event.target.value })} />
                        {errors.token ? <span className="text-[11px] text-destructive" role="alert">{errors.token}</span> : null}
                      </>
                    )}
                  </Field>
                </div>
              </Section>
            </div>

            <PortalLeadDestination
              domId={portalSectionDomId(PREFIX, "destino")}
              sub="Onde cada lead novo do portal entra e quem recebe."
              value={draft.destination}
              onChange={(destination) => update({ destination })}
            />
            {errors.destination ? <span className="-mt-2 text-[11px] text-destructive" role="alert">{errors.destination}</span> : null}

            <div id={portalSectionDomId(PREFIX, "email")} className="scroll-mt-2">
              <Section
                icon={ICONS.mail}
                title="E-mail de ativação"
                sub={`Mande do e-mail ${draft.email.trim() || "da conta no portal"}. O texto já sai com os dados acima.`}
                actions={<div className="flex shrink-0 gap-[6px] max-md:hidden">{emailActions}</div>}
              >
                <div className="flex gap-[6px] md:hidden [&>*]:flex-1">{emailActions}</div>
                <LabeledRow label="Para" copy={{ value: SUPPORT_EMAIL, label: "E-mail do portal" }}>{SUPPORT_EMAIL}</LabeledRow>
                <LabeledRow label="Assunto">{EMAIL_SUBJECT}</LabeledRow>
                <div className={cn(ROW, "min-w-0 items-start whitespace-pre-line px-[11px] py-[10px] leading-[1.5] [overflow-wrap:anywhere]")}>{emailBody}</div>
                {leadURL ? (
                  <LabeledRow label="URL" mono copy={{ value: leadURL, label: "URL de leads" }}>{maskToken(leadURL, integration?.webhook_token)}</LabeledRow>
                ) : (
                  <LabeledRow label="URL">Aparece depois de salvar a integração.</LabeledRow>
                )}
              </Section>
            </div>

            <div id={portalSectionDomId(PREFIX, "xml")} className="scroll-mt-2">
              <Section
                icon={ICONS.homeSmall}
                title="Imóveis no XML"
                sub="Quais imóveis vão para o portal. A referência de cada um liga o lead ao imóvel."
                actions={<button type="button" className={B_SM} onClick={() => setPropertiesOpen(true)}>Escolher imóveis</button>}
              >
                <div className={ROW}>
                  <div className="min-w-0 flex-1"><div>Imóveis no XML</div><p className="m-0 text-[10px] text-[#666] dark:text-[var(--app-text-secondary)]">Disponíveis no feed agora</p></div>
                  <span className="text-[15px]">{xmlCount ?? "—"}</span>
                </div>
                {feedURL ? (
                  <LabeledRow label="URL" mono copy={{ value: feedURL, label: "URL do XML" }}>{maskToken(feedURL, integration?.feed_token)}</LabeledRow>
                ) : (
                  <LabeledRow label="URL">Aparece depois de salvar a integração.</LabeledRow>
                )}
                <div style={grid(240)}>
                  <StatRow label="Último acesso do portal ao XML" value={formatPortalDate(integration?.last_feed_accessed_at)} />
                  <StatRow label="Último lead recebido" value={formatPortalDate(integration?.last_lead_received_at)} />
                </div>
              </Section>
            </div>
          </>
        ) : null}
      </PortalDialogShell>

      <PortalSubDialog
        open={propertiesOpen}
        onClose={() => setPropertiesOpen(false)}
        title="Imóveis no XML do Chaves na Mão"
        subtitle="Escolha os imóveis, a referência de cada um e o destaque. Aqui também ficam o contato do XML e a URL privada."
      >
        <ChavesNaMaoIntegrationSettings />
      </PortalSubDialog>
    </>
  );
}
