"use client";

import { GoogleSiteIntegrationDialog } from "@/components/features/integrations/google-site/GoogleSiteIntegrationDialog";
import { INTEGRATION_ICONS } from "@/components/features/integrations/integration-dialog/integration-icons";
import {
  useGoogleSearchConsoleIntegration,
  useSaveGoogleSearchConsoleIntegration,
} from "@/hooks/integrations/google-search-console";
import { googleSearchConsoleVerificationTokenSchema } from "@/lib/validation";

export function GoogleSearchConsoleIntegrationSettings({ open, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const integration = useGoogleSearchConsoleIntegration();
  const save = useSaveGoogleSearchConsoleIntegration();

  return (
    <GoogleSiteIntegrationDialog
      open={open}
      onClose={onClose}
      tourId="google-search-console-integration-dialog"
      idPrefix="gsc"
      icon={INTEGRATION_ICONS.search}
      title="Google Search Console"
      description="Prova ao Google que o site é seu, para acompanhar buscas e indexação."
      label="Token ou meta tag de verificação"
      placeholder={'Token ou <meta name="google-site-verification" ...>'}
      help="Cole só o código ou a meta tag inteira; o Vimob entende os dois."
      documentationUrl="https://support.google.com/webmasters/answer/9008080?hl=pt-BR"
      instructions={[
        "No Search Console, adicione uma propriedade do tipo Prefixo do URL para o domínio publicado.",
        "Escolha Tag HTML e cole aqui o token ou a meta tag completa fornecida pelo Google.",
        "Salve, aguarde o site público atualizar e clique em Verificar no Search Console.",
      ]}
      currentValue={integration.data?.value}
      isConfigured={integration.data?.configured}
      isError={integration.isError}
      isLoading={integration.isLoading}
      isPending={save.isPending}
      onRetry={() => void integration.refetch()}
      onSave={async (value) => {
        const normalized = value === null ? null : googleSearchConsoleVerificationTokenSchema.parse(value);
        await save.mutateAsync(normalized);
      }}
      siteActive={integration.data?.siteActive}
      siteUrl={integration.data?.publicUrl}
    />
  );
}
