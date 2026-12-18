"use client";

import { GoogleSiteIntegrationDialog } from "@/components/features/integrations/google-site/GoogleSiteIntegrationDialog";
import { INTEGRATION_ICONS } from "@/components/features/integrations/integration-dialog/integration-icons";
import {
  useGoogleTagManagerIntegration,
  useSaveGoogleTagManagerIntegration,
} from "@/hooks/integrations/google-tag-manager";
import { googleTagManagerContainerIdSchema } from "@/lib/validation";

export function GoogleTagManagerIntegrationSettings({ open, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const integration = useGoogleTagManagerIntegration();
  const save = useSaveGoogleTagManagerIntegration();

  return (
    <GoogleSiteIntegrationDialog
      open={open}
      onClose={onClose}
      tourId="google-tag-manager-integration-dialog"
      idPrefix="gtm"
      icon={INTEGRATION_ICONS.tag}
      title="Google Tag Manager"
      description="Instala o contêiner do Tag Manager no site público (só depois do aceite de cookies)."
      label="ID do contêiner Web"
      placeholder={"GTM-XXXXXXXX"}
      help="Começa com GTM-. Fica no topo do painel do Tag Manager."
      documentationUrl="https://support.google.com/tagmanager/answer/14847097?hl=pt-BR"
      instructions={[
        "No Google Tag Manager, crie ou abra um contêiner do tipo Web.",
        "Copie apenas o ID iniciado por GTM- e salve-o aqui.",
        "Se o GA4 for configurado dentro do GTM, remova o ID direto do Google Analytics no Vimob para não medir pageviews e eventos duas vezes.",
        "Configure e publique as tags no workspace do Google; salvar no Vimob não publica alterações dentro do GTM.",
        "Abra o site no Tag Assistant e aceite os cookies antes de testar; o contêiner não deve carregar antes do consentimento.",
      ]}
      currentValue={integration.data?.value}
      isConfigured={integration.data?.configured}
      isError={integration.isError}
      isLoading={integration.isLoading}
      isPending={save.isPending}
      onRetry={() => void integration.refetch()}
      onSave={async (value) => {
        const normalized = value === null ? null : googleTagManagerContainerIdSchema.parse(value);
        await save.mutateAsync(normalized);
      }}
      siteActive={integration.data?.siteActive}
      siteUrl={integration.data?.publicUrl}
    />
  );
}
