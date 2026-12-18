"use client";

/**
 * Narrow pop-up for the Google integrations that only need one identifier on the public site
 * (Google Analytics, Google Tag Manager, Google Search Console). Settings standard, Modelo 2.
 */

import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { B_SM, Field, IN, ROW, SS, Section, useConfirm } from "@/components/shared/settings-ui/settings-ui";
import { IntegrationDialogShell, integrationSectionDomId } from "@/components/features/integrations/integration-dialog/IntegrationDialogShell";
import { ExternalButton, ICONS, LabeledRow, PortalState, StepRow } from "@/components/features/integrations/portal-dialog/portal-dialog-ui";
import { cn } from "@/lib/utils";

type Props = Readonly<{
  open: boolean;
  onClose: () => void;
  tourId: string;
  idPrefix: string;
  icon: ReactNode;
  title: string;
  description: string;
  label: string;
  placeholder: string;
  help: string;
  instructions: readonly string[];
  documentationUrl: string;
  currentValue?: string | null;
  isConfigured?: boolean;
  isLoading: boolean;
  isError: boolean;
  isPending: boolean;
  onRetry: () => void;
  onSave: (value: string | null) => Promise<void>;
  siteUrl?: string | null;
  siteActive?: boolean;
}>;

function saveErrorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "issues" in error) {
    const issues = (error as { issues?: Array<{ message?: string }> }).issues;
    if (issues?.[0]?.message) return issues[0].message;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

export function GoogleSiteIntegrationDialog({
  open,
  onClose,
  tourId,
  idPrefix,
  icon,
  title,
  description,
  label,
  placeholder,
  help,
  instructions,
  documentationUrl,
  currentValue,
  isConfigured,
  isLoading,
  isError,
  isPending,
  onRetry,
  onSave,
  siteUrl,
  siteActive,
}: Props) {
  const saved = currentValue ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();
  const value = draft ?? saved;
  const dirty = value.trim() !== saved.trim();
  const configured = isConfigured ?? Boolean(currentValue);
  const legacy = Boolean(currentValue) && !configured;

  const close = () => {
    setDraft(null);
    setError(null);
    onClose();
  };

  const save = async () => {
    if (isPending) return;
    const next = value.trim();
    if (!next) {
      setError(`Informe o ${label.toLowerCase()} antes de salvar.`);
      return;
    }
    setError(null);
    try {
      await onSave(next);
      setDraft(null);
      toast.success(`${title} salvo.`);
    } catch (saveError) {
      const message = saveErrorMessage(saveError, "Não foi possível salvar a integração.");
      setError(message);
      toast.error(message);
    }
  };

  const remove = () => {
    confirm.ask({
      title: `Remover ${title}?`,
      text: "O código sai do site público na próxima atualização. Você pode configurar de novo depois.",
      action: "Remover",
      run: () => {
        void (async () => {
          try {
            await onSave(null);
            setDraft(null);
            setError(null);
            toast.success(`${title} removido do site.`);
          } catch (removeError) {
            toast.error(saveErrorMessage(removeError, "Não foi possível remover a integração."));
          }
        })();
      },
    });
  };

  const badge = isLoading || isError
    ? null
    : configured
      ? { tone: "ok" as const, text: "Configurado" }
      : legacy
        ? { tone: "o" as const, text: "Precisa atualizar" }
        : { tone: "g" as const, text: "Não configurado" };

  return (
    <IntegrationDialogShell
      open={open}
      onClose={close}
      tourId={tourId}
      idPrefix={idPrefix}
      icon={icon}
      title={title}
      subtitle={description}
      size="narrow"
      badge={badge}
      dirty={dirty}
      saving={isPending}
      onSave={isLoading || isError ? undefined : () => void save()}
      saveLabel="Salvar configuração"
    >
      {isLoading ? <PortalState icon={icon} title="Carregando a configuração…" text="Só um instante." /> : null}
      {!isLoading && isError ? (
        <PortalState
          icon={icon}
          title="Não foi possível abrir a configuração"
          text="Verifique a conexão e tente de novo. Nada foi alterado."
          action={<button type="button" className={B_SM} onClick={onRetry}>Tentar de novo</button>}
        />
      ) : null}
      {!isLoading && !isError ? (
        <>
          <div id={integrationSectionDomId(idPrefix, "config")} className="scroll-mt-2">
            <Section
              icon={ICONS.key}
              title="Configuração"
              sub="Vale para todas as páginas do site público da imobiliária."
              actions={currentValue ? <button type="button" className={B_SM} disabled={isPending} onClick={remove}>Remover</button> : null}
            >
              {legacy ? (
                <div className={cn(ROW, "bg-[#fff1ec] dark:bg-[#ff4529]/15")}>
                  <div className="min-w-0 flex-1">
                    <div className="text-[#b3330f] dark:text-[#ff8a73]">O valor salvo é de um formato antigo</div>
                    <p className={SS}>Troque pelo identificador atual, como mostra o passo a passo.</p>
                  </div>
                </div>
              ) : null}
              <Field label={label} required help={help}>
                {(id) => (
                  <>
                    <input
                      id={id}
                      className={IN}
                      autoComplete="off"
                      spellCheck={false}
                      value={value}
                      placeholder={placeholder}
                      disabled={isPending}
                      aria-invalid={error ? true : undefined}
                      onChange={(event) => { setDraft(event.target.value); setError(null); }}
                    />
                    {error ? <span className="text-[11px] text-destructive" role="alert">{error}</span> : null}
                  </>
                )}
              </Field>
              {siteUrl ? (
                <LabeledRow label="Site">
                  <a className="text-[#b3330f] no-underline hover:underline dark:text-[#ff8a73]" href={siteUrl} target="_blank" rel="noopener noreferrer">{siteUrl}</a>
                  {siteActive === false ? <span className={cn(SS, "ml-2 inline")}>(site pausado)</span> : null}
                </LabeledRow>
              ) : (
                <div className={cn(ROW, "bg-[#fff1ec] dark:bg-[#ff4529]/15")}>
                  <div className="min-w-0 flex-1">
                    <div className="text-[#b3330f] dark:text-[#ff8a73]">O site ainda não tem endereço público</div>
                    <p className={SS}>Configure um subdomínio ou domínio em Configurações › Site antes de concluir no Google.</p>
                  </div>
                </div>
              )}
            </Section>
          </div>

          <div id={integrationSectionDomId(idPrefix, "passos")} className="scroll-mt-2">
            <Section
              icon={ICONS.steps}
              title="Passo a passo no Google"
              sub="Faça na ordem. Leva poucos minutos."
              actions={<ExternalButton href={documentationUrl}>Ajuda do Google</ExternalButton>}
            >
              <div className="flex flex-col gap-[6px]">
                {instructions.map((instruction, index) => (
                  <StepRow key={instruction} n={index + 1} title={instruction} sub="" />
                ))}
              </div>
            </Section>
          </div>
        </>
      ) : null}
      {confirm.dialog}
    </IntegrationDialogShell>
  );
}
