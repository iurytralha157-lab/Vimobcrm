"use client";

import { GoogleSiteIntegrationDialog } from "@/components/features/integrations/google-site/GoogleSiteIntegrationDialog";
import { INTEGRATION_ICONS } from "@/components/features/integrations/integration-dialog/integration-icons";
import {
  useGoogleAnalyticsIntegration,
  useSaveGoogleAnalyticsIntegration,
} from "@/hooks/integrations/google-analytics";
import { googleAnalyticsMeasurementIdSchema } from "@/lib/validation";

export function GoogleAnalyticsIntegrationSettings({ open, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const integration = useGoogleAnalyticsIntegration();
  const save = useSaveGoogleAnalyticsIntegration();

  return (
    <GoogleSiteIntegrationDialog
      open={open}
      onClose={onClose}
      tourId="google-analytics-integration-dialog"
      idPrefix="ga"
      icon={INTEGRATION_ICONS.chart}
      title="Google Analytics"
      description="Mede as visitas do site público da imobiliária (só depois do aceite de cookies)."
      label="ID de medição do GA4"
      placeholder={"G-XXXXXXXXXX"}
      help="Começa com G-. Fica em Administrador › Fluxos de dados › Web."
      documentationUrl="https://support.google.com/analytics/answer/14183469?hl=pt-BR"
      instructions={[
        "No Google Analytics, abra Administrador > Fluxos de dados e selecione o fluxo da Web.",
        "Copie o ID de medição iniciado por G- e salve-o aqui.",
        "Se houver um identificador legado iniciado por UA-, substitua-o pelo ID atual do fluxo GA4.",
        "Escolha um único caminho: ID do GA4 direto no Vimob ou tag do GA4 dentro do GTM. Não use os dois para evitar pageviews e eventos duplicados.",
        "Acesse o site publicado, aceite os cookies e confirme a visita no relatório Em tempo real.",
      ]}
      currentValue={integration.data?.value}
      isConfigured={integration.data?.configured}
      isError={integration.isError}
      isLoading={integration.isLoading}
      isPending={save.isPending}
      onRetry={() => void integration.refetch()}
      onSave={async (value) => {
        const normalized = value === null ? null : googleAnalyticsMeasurementIdSchema.parse(value);
        await save.mutateAsync(normalized);
      }}
      siteActive={integration.data?.siteActive}
      siteUrl={integration.data?.publicUrl}
    />
  );
}
