import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, formatDistanceToNowStrict } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  AtSign,
  Check,
  ChevronDown,
  ExternalLink,
  FileText,
  Flag,
  Loader2,
  Megaphone,
  MoreVertical,
  Plug,
  Plus,
  RefreshCw,
  Route,
  Search,
  Settings,
  Trash2,
  Unplug,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { normalizeSearchText } from "@/lib/search-text";
import { useAuth } from "@/contexts/AuthContext";
import { VimobAPIError } from "@/lib/api/vimob-client";
import { isMetaOAuthFlowUnavailableError, metaConnectErrorMessage } from "@/lib/meta-connect-error";
import { canUseMetaOAuthFlow } from "@/lib/meta-oauth-flow";
import { integrationsAPI } from "@/lib/api";
import { useOrganizationModules } from "@/hooks/use-organization-modules";
import { useRoundRobins } from "@/hooks/use-round-robins";
import { useOrganizationUsers } from "@/hooks/use-users";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import {
  MetaAdAccount,
  MetaIntegration,
  MetaPage,
  useMetaAdAccounts,
  useMetaConnectPage,
  useMetaDisconnectPage,
  useMetaGetAuthUrl,
  useMetaIntegrations,
  useMetaOAuthFlowResult,
  useMetaUpdateAdAccounts,
} from "@/hooks/use-meta-integration";
import {
  MetaForm,
  MetaFormConfig,
  useAllMetaFormConfigs,
  useDeleteFormConfig,
  useFetchPageForms,
  useToggleFormConfig,
} from "@/hooks/use-meta-forms";
import { MetaFormConfigDialog, type MetaFormQuestionLookup } from "./MetaFormConfigDialog";
import { MetaConversionFeedbackPanel } from "./MetaConversionFeedbackPanel";
import { getMetaWebhookFailureGuidance } from "./meta-webhook-health";
import {
  MetaAvatarStack,
  META_DIALOG_CLOSE_CLASS,
  MetaIconChip,
  MetaPersonAvatar,
  MetaSegmented,
  MetaStatTile,
  MetaStatusDot,
} from "./meta-ui";

interface OAuthPayload {
  pages?: MetaPage[];
  ad_accounts?: MetaAdAccount[];
  flow_id?: string;
  adAccountId?: string | null;
  ad_account_id?: string | null;
  facebook_user_id?: string | null;
  facebook_user_name?: string | null;
}

interface OAuthStatus {
  status?: string;
  flowId?: string | null;
  error?: string | null;
  nonce?: number;
}

interface OAuthWindowMessage {
  type?: string;
  data?: OAuthPayload | null;
  status?: string;
  flowId?: string | null;
  error?: string | null;
  nonce?: number;
}

interface AccountGroup {
  key: string;
  name: string;
  facebookUserId?: string | null;
  facebookUserName?: string | null;
  flowId?: string;
  adAccountId?: string;
  adAccounts?: MetaAdAccount[];
  integrations: MetaIntegration[];
  pages: MetaPage[];
  isNew?: boolean;
}

const getPagePicture = (page?: MetaPage | null) => page?.picture?.data?.url || "";
const searchableText = (value: unknown) => normalizeSearchText(String(value ?? ""));
const getIntegrationAccountKey = (integration: MetaIntegration) =>
  integration.facebook_user_id ||
  integration.facebook_user_name ||
  integration.page_id ||
  integration.id;

function getAccountPageSummary(account: AccountGroup) {
  const names = Array.from(
    new Set(
      (account.isNew
        ? account.pages.map((page) => page.name)
        : account.integrations.map((integration) => integration.page_name))
        .map((name) => name?.trim())
        .filter((name): name is string => Boolean(name)),
    ),
  );

  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  return `${names[0]} +${names.length - 1}`;
}

function getNameInitials(value?: string | null) {
  const parts = String(value ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (parts.length === 0) return "?";
  return `${parts[0]?.[0] ?? ""}${parts.length > 1 ? parts.at(-1)?.[0] ?? "" : ""}`.toUpperCase();
}
const getIntegrationAdAccountIds = (integration?: MetaIntegration | null) => {
  const ids = Array.isArray(integration?.selected_ad_accounts)
    ? integration.selected_ad_accounts.flatMap((value) => {
        if (typeof value === "string") return value.trim() ? [value.trim()] : [];
        if (!value || typeof value !== "object" || !("id" in value)) return [];
        const id = String(value.id ?? "").trim();
        return id ? [id] : [];
      })
    : [];
  const fallbackId = integration?.ad_account_id?.trim();
  return Array.from(new Set(fallbackId ? [...ids, fallbackId] : ids));
};
const META_OAUTH_CHANNEL = "vimob-meta-oauth";
const META_OAUTH_STORAGE_KEY = "vimob:meta-oauth";

function publishMetaOAuthReturn(message: OAuthWindowMessage) {
  const payload = { ...message, nonce: message.nonce ?? Date.now() };

  if (window.opener && !window.opener.closed) {
    window.opener.postMessage(payload, window.location.origin);
  }

  try {
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel(META_OAUTH_CHANNEL);
      channel.postMessage(payload);
      channel.close();
    }
  } catch {
    // BroadcastChannel can be unavailable in restricted browser modes.
  }

  try {
    window.localStorage.setItem(META_OAUTH_STORAGE_KEY, JSON.stringify(payload));
    window.localStorage.removeItem(META_OAUTH_STORAGE_KEY);
  } catch {
    // Storage can be unavailable in restricted browser modes.
  }
}

function metaErrorMessage(error: unknown, fallback: string) {
  if (error instanceof VimobAPIError && error.status === 403) {
    return "Sem permissao para gerenciar integracoes Meta nesta organizacao.";
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

const normalizeOAuthPayload = (payload?: OAuthPayload | null): OAuthPayload | null => {
  if (!payload) return null;
  const flowId = payload.flow_id?.trim();
  if (!flowId) return null;
  const adAccounts = (payload.ad_accounts || [])
    .filter((account) => Boolean(account.id?.trim()))
    .map((account) => ({
      id: account.id.trim(),
      account_id: account.account_id,
      name: account.name,
      account_status: account.account_status,
      currency: account.currency,
      timezone_name: account.timezone_name,
    }));

  return {
    flow_id: flowId,
    pages: (payload.pages || []).map((page) => ({
      id: page.id,
      name: page.name,
      picture: page.picture,
      instagram_business_account: page.instagram_business_account,
      facebook_user_id: page.facebook_user_id,
      facebook_user_name: page.facebook_user_name,
    })),
    ad_accounts: adAccounts,
    adAccountId: payload.adAccountId || payload.ad_account_id || adAccounts[0]?.id,
    facebook_user_id: payload.facebook_user_id,
    facebook_user_name: payload.facebook_user_name,
  };
};

const retainPendingOAuthPages = (payload: OAuthPayload | null, connectedPageId: string) => {
  if (!payload) return null;
  const pages = (payload.pages ?? []).filter((page) => page.id !== connectedPageId);
  return pages.length > 0 ? { ...payload, pages } : null;
};

const buildConfigForm = (config: MetaFormConfig): MetaForm => ({
  id: config.form_id,
  name: config.form_name || config.form_id,
  status: config.is_active ? "ACTIVE" : "INACTIVE",
});

const mergeFormsWithConfigured = (
  metaForms: MetaForm[],
  configuredForms: MetaFormConfig[]
): MetaForm[] => {
  const byId = new Map<string, MetaForm>();

  for (const form of metaForms) {
    byId.set(form.id, form);
  }

  for (const config of configuredForms) {
    if (!byId.has(config.form_id)) {
      byId.set(config.form_id, buildConfigForm(config));
    }
  }

  return Array.from(byId.values());
};

export function MetaIntegrationSettings({
  oauthPayload,
  oauthStatus,
  listenForOAuthMessages = true,
}: {
  oauthPayload?: OAuthPayload | null;
  oauthStatus?: OAuthStatus | null;
  listenForOAuthMessages?: boolean;
}) {
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [accountSearch, setAccountSearch] = useState("");
  const [tableSearch, setTableSearch] = useState("");
  const [wizardFormSearch, setWizardFormSearch] = useState("");
  const [wizardPageSearch, setWizardPageSearch] = useState("");
  const [selectedAccountKey, setSelectedAccountKey] = useState("");
  const [managedAdAccountIds, setManagedAdAccountIds] = useState<string[]>([]);
  const [managedAdAccountIntegration, setManagedAdAccountIntegration] = useState<MetaIntegration | null>(null);
  const [pendingPage, setPendingPage] = useState<MetaPage | null>(null);
  const [selectedIntegration, setSelectedIntegration] = useState<MetaIntegration | null>(null);
  const [forms, setForms] = useState<MetaForm[]>([]);
  const [formsLoading, setFormsLoading] = useState(false);
  const [formsLoadError, setFormsLoadError] = useState<string | null>(null);
  const [pageConfirmationInProgress, setPageConfirmationInProgress] = useState(false);
  const [editing, setEditing] = useState<{
    form: MetaForm;
    config?: MetaFormConfig;
    integration: MetaIntegration;
    questionLookup?: MetaFormQuestionLookup;
  } | null>(null);
  const [newOAuth, setNewOAuth] = useState<OAuthPayload | null>(null);
  const [oauthFlowExpiresAt, setOAuthFlowExpiresAt] = useState<string | null>(null);
  const [oauthAuthorizationUnavailable, setOAuthAuthorizationUnavailable] = useState(false);
  const [oauthRecoveryFlowId, setOAuthRecoveryFlowId] = useState<string | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<AccountGroup | null>(null);
  const [configToDelete, setConfigToDelete] = useState<MetaFormConfig | null>(null);
  const [formToDeactivate, setFormToDeactivate] = useState<MetaFormConfig | null>(null);
  const handledOAuthStatusRef = useRef<string | number | null>(null);
  const handledOAuthMessageRef = useRef<string | number | null>(null);
  const formsRequestSequenceRef = useRef(0);
  const editorRequestSequenceRef = useRef(0);
  const pageConfirmationInProgressRef = useRef(false);

  const { activeOrganization } = useAuth();
  const organizationId = activeOrganization.organizationId;
  if (editing && editing.integration.organization_id !== organizationId) setEditing(null);
  useEffect(() => () => { editorRequestSequenceRef.current += 1; }, [organizationId]);
  const {
    data: integrations = [],
    isLoading: integrationsLoading,
    isError: integrationsLoadFailed,
    refetch: refetchIntegrations,
  } = useMetaIntegrations();
  const {
    data: configs = [],
    isLoading: configsLoading,
    isError: configsLoadFailed,
    refetch: refetchConfigs,
  } = useAllMetaFormConfigs();
  const getAuthUrl = useMetaGetAuthUrl();
  const getOAuthFlow = useMetaOAuthFlowResult();
  const connectPage = useMetaConnectPage();
  const disconnectPage = useMetaDisconnectPage();
  const fetchForms = useFetchPageForms();
  const toggleForm = useToggleFormConfig();
  const deleteForm = useDeleteFormConfig();
  const { hasModule, isLoading: modulesLoading } = useOrganizationModules();
  const { hasPermission, isLoading: permissionsLoading } = useUserPermissions();
  const hasMarketingModule = hasModule("campaigns");
  const canViewAdvancedMarketing =
    hasMarketingModule && hasPermission("dashboard_campaigns_view");
  const availableAdAccountsQuery = useMetaAdAccounts(managedAdAccountIntegration?.page_id, {
    enabled:
      !!managedAdAccountIntegration &&
      canViewAdvancedMarketing &&
      !!managedAdAccountIntegration?.page_id &&
      managedAdAccountIntegration?.is_connected !== false,
  });
  const updateAdAccounts = useMetaUpdateAdAccounts();

  const showOAuthAuthorizationUnavailable = useCallback(() => {
    setNewOAuth(null);
    setOAuthFlowExpiresAt(null);
    setOAuthAuthorizationUnavailable(true);
    setOAuthRecoveryFlowId(null);
    setSelectedAccountKey("");
    setPendingPage(null);
    setSelectedIntegration(null);
    setWizardOpen(true);
    setAccountModalOpen(false);
  }, []);

  const openOAuthWizard = useCallback((payload: OAuthPayload | null | undefined, expiresAt: string, message: string) => {
    const normalized = normalizeOAuthPayload(payload);
    if (!normalized?.pages?.length) return false;

    setNewOAuth(normalized);
    setOAuthFlowExpiresAt(expiresAt);
    setOAuthAuthorizationUnavailable(false);
    setOAuthRecoveryFlowId(null);
    setSelectedAccountKey("new-oauth");
    setPendingPage(null);
    setFormsLoadError(null);
    setAccountSearch("");
    setWizardPageSearch("");
    setWizardFormSearch("");
    setWizardOpen(true);
    setAccountModalOpen(false);
    toast.success(message);
    return true;
  }, []);

  const handleOAuthStatusResult = useCallback(async (status: OAuthStatus) => {
    if (status.status === "success") {
      if (status.flowId) {
        try {
          const flow = await getOAuthFlow.mutateAsync(status.flowId);
          if (canUseMetaOAuthFlow(flow, organizationId) &&
              openOAuthWizard(flow.payload, flow.expires_at ?? "", "Conta do Facebook autorizada. Escolha a página para concluir.")) {
            await refetchConfigs();
            return;
          }
        } catch (error) {
          console.error("Unable to load Meta OAuth flow result", error);
          if (error instanceof VimobAPIError && (error.status === 404 || error.status === 410)) {
            showOAuthAuthorizationUnavailable();
            toast.warning("Esta autorização da Meta não está mais disponível. Autorize a conta novamente.");
            return;
          }
          setNewOAuth(null);
          setOAuthFlowExpiresAt(null);
          setOAuthAuthorizationUnavailable(false);
          setOAuthRecoveryFlowId(status.flowId);
          setSelectedAccountKey("");
          setPendingPage(null);
          setWizardOpen(true);
          setAccountModalOpen(false);
          toast.error("Não foi possível verificar a autorização da Meta. Tente verificar novamente.");
          return;
        }
      }

      showOAuthAuthorizationUnavailable();
      await Promise.all([refetchIntegrations(), refetchConfigs()]);
      toast.warning("Esta autorização da Meta não pode mais conectar páginas. Autorize a conta novamente.");
      return;
    }

    if (status.error) {
      if (status.error === "meta_leads_retrieval_required" ||
          isMetaOAuthFlowUnavailableError(new Error(status.error))) {
        showOAuthAuthorizationUnavailable();
      }
      toast.error(`Erro ao reconectar Facebook: ${metaConnectErrorMessage(new Error(status.error))}`);
    }
  }, [getOAuthFlow, openOAuthWizard, organizationId, refetchConfigs, refetchIntegrations, showOAuthAuthorizationUnavailable]);

  useEffect(() => {
    if (!newOAuth || !oauthFlowExpiresAt || pageConfirmationInProgress) return;
    const remaining = Date.parse(oauthFlowExpiresAt) - Date.now();
    if (remaining <= 0) {
      queueMicrotask(showOAuthAuthorizationUnavailable);
      return;
    }
    const timer = window.setTimeout(showOAuthAuthorizationUnavailable, remaining);
    return () => window.clearTimeout(timer);
  }, [newOAuth, oauthFlowExpiresAt, pageConfirmationInProgress, showOAuthAuthorizationUnavailable]);

  useEffect(() => {
    if (oauthStatus !== undefined) return;

    const params = new URLSearchParams(window.location.search);
    const status = params.get("meta_oauth_status");
    const flowId = params.get("meta_oauth_flow_id");
    const error = params.get("meta_oauth_error");
    const legacyPayload = params.has("meta_oauth_data");
    const isOAuthPopupReturn = params.get("meta_oauth_popup") === "1";
    if (!status && !flowId && !error && !legacyPayload) return;

    const result: OAuthStatus = {
      status: legacyPayload && !flowId ? "error" : status || undefined,
      flowId,
      error: legacyPayload && !flowId
        ? "O retorno antigo da Meta foi bloqueado por segurança. Inicie a conexão novamente."
        : error,
      nonce: Date.now(),
    };

    params.delete("meta_oauth_data");
    params.delete("meta_oauth_status");
    params.delete("meta_oauth_flow_id");
    params.delete("meta_oauth_error");
    params.delete("meta_oauth_popup");
    window.history.replaceState({}, "", `${window.location.pathname}${params.toString() ? `?${params}` : ""}`);

    if ((window.opener && !window.opener.closed) || isOAuthPopupReturn) {
      publishMetaOAuthReturn({ type: "META_OAUTH_STATUS", ...result });
      window.close();
      return;
    }

    queueMicrotask(() => {
      void handleOAuthStatusResult(result);
    });
  }, [handleOAuthStatusResult, oauthStatus]);

  useEffect(() => {
    if (!oauthPayload?.flow_id) return;
    queueMicrotask(() => {
      void handleOAuthStatusResult({ status: "success", flowId: oauthPayload.flow_id });
    });
  }, [handleOAuthStatusResult, oauthPayload]);

  useEffect(() => {
    if (!oauthStatus) return;
    if (oauthStatus.status === "success" && !organizationId) return;
    const currentOAuthStatus = oauthStatus;
    const statusKey = oauthStatus.nonce ?? oauthStatus.flowId ?? oauthStatus.status ?? oauthStatus.error ?? "unknown";
    if (handledOAuthStatusRef.current === statusKey) return;
    handledOAuthStatusRef.current = statusKey;

    queueMicrotask(async () => {
      await handleOAuthStatusResult(currentOAuthStatus);
    });
  }, [handleOAuthStatusResult, oauthStatus, organizationId]);

  useEffect(() => {
    if (!listenForOAuthMessages || oauthPayload !== undefined) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const message = event.data as OAuthWindowMessage;
      if (!message?.type) return;
      const messageKey =
        message?.nonce ??
        `${message?.type ?? ""}:${message?.flowId ?? ""}:${message?.status ?? ""}:${message?.error ?? ""}:${message?.data?.facebook_user_id ?? ""}`;
      if (handledOAuthMessageRef.current === messageKey) return;
      handledOAuthMessageRef.current = messageKey;

      if (event.data?.type === "META_OAUTH_STATUS") {
        void handleOAuthStatusResult({
          status: event.data.status,
          flowId: event.data.flowId,
          error: event.data.error,
          nonce: event.data.nonce,
        });
        return;
      }

      if (!event.data || event.data.type !== "META_OAUTH_SUCCESS") return;
      if (event.data.data?.flow_id) {
        void handleOAuthStatusResult({ status: "success", flowId: event.data.data.flow_id });
        return;
      }
      toast.error("O retorno da Meta não possui um fluxo seguro válido. Inicie a conexão novamente.");
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== META_OAUTH_STORAGE_KEY || !event.newValue) return;
      try {
        handleMessage(new MessageEvent("message", {
          data: JSON.parse(event.newValue) as OAuthWindowMessage,
          origin: window.location.origin,
        }));
      } catch {
        // Ignore malformed cross-window events.
      }
    };

    window.addEventListener("message", handleMessage);
    window.addEventListener("storage", handleStorage);

    let channel: BroadcastChannel | null = null;
    try {
      if ("BroadcastChannel" in window) {
        channel = new BroadcastChannel(META_OAUTH_CHANNEL);
        channel.onmessage = (event) => {
          handleMessage(new MessageEvent("message", { data: event.data, origin: window.location.origin }));
        };
      }
    } catch {
      channel = null;
    }

    return () => {
      window.removeEventListener("message", handleMessage);
      window.removeEventListener("storage", handleStorage);
      channel?.close();
    };
  }, [handleOAuthStatusResult, listenForOAuthMessages, oauthPayload]);

  const accounts = useMemo<AccountGroup[]>(() => {
    const grouped = new Map<string, AccountGroup>();

    for (const integration of integrations) {
      const key = getIntegrationAccountKey(integration);
      const current = grouped.get(key) || {
        key,
        name: integration.facebook_user_name || integration.page_name || "Conta Facebook",
        facebookUserId: integration.facebook_user_id,
        facebookUserName: integration.facebook_user_name,
        integrations: [],
        pages: [],
      };
      current.integrations.push(integration);
      grouped.set(key, current);
    }

    if (newOAuth?.pages?.length) {
      grouped.set("new-oauth", {
        key: "new-oauth",
        name: newOAuth.facebook_user_name || "Nova conta Facebook",
        facebookUserId: newOAuth.facebook_user_id,
        facebookUserName: newOAuth.facebook_user_name,
        flowId: newOAuth.flow_id,
        adAccountId: newOAuth.adAccountId || newOAuth.ad_account_id || undefined,
        adAccounts: newOAuth.ad_accounts || [],
        integrations: [],
        pages: newOAuth.pages,
        isNew: true,
      });
    }

    return Array.from(grouped.values());
  }, [integrations, newOAuth]);

  const selectedAccount = accounts.find((account) => account.key === selectedAccountKey) || accounts[0];
  const pendingPageIntegration = pendingPage
    ? integrations.find((integration) => integration.page_id === pendingPage.id) ?? null
    : null;
  const configuredByFormId = useMemo(() => new Map(configs.map((config) => [config.form_id, config])), [configs]);
  const integrationById = useMemo(() => new Map(integrations.map((integration) => [integration.id, integration])), [integrations]);

  const getConfiguredFormsForIntegration = (integrationId?: string | null) =>
    integrationId ? configs.filter((config) => config.integration_id === integrationId) : [];

  const filteredAccounts = accounts.filter((account) => {
    const search = searchableText(accountSearch);
    if (!search) return true;
    return [
      account.name,
      account.facebookUserName,
      ...account.integrations.flatMap((integration) => [
        integration.page_name,
        integration.instagram_username,
      ]),
      ...account.pages.flatMap((page) => [
        page.name,
        page.instagram_business_account?.username,
      ]),
    ].some((value) => searchableText(value).includes(search));
  });

  const pageItems = selectedAccount
    ? selectedAccount.isNew
      ? selectedAccount.pages
      : selectedAccount.integrations
    : [];

  const filteredForms = forms.filter((form) => {
    const search = searchableText(wizardFormSearch.trim());
    if (!search) return true;
    return [form.name, form.id, form.status].some((value) => searchableText(value).includes(search));
  });

  const filteredPageItems = pageItems.filter((page) => {
    const search = searchableText(wizardPageSearch.trim());
    if (!search) return true;
    const isIntegrationPage = "page_id" in page;
    const name = isIntegrationPage ? page.page_name : page.name;
    const instagramUsername = isIntegrationPage
      ? page.instagram_username
      : page.instagram_business_account?.username;
    return [name, instagramUsername].some((value) =>
      searchableText(value).includes(search),
    );
  });

  const openOAuth = async () => {
    try {
      const returnUrl = new URL(window.location.href);
      returnUrl.searchParams.set("meta_oauth_popup", "1");
      const result = await getAuthUrl.mutateAsync({
        returnUrl: returnUrl.toString(),
        includeInstagram: true,
      });
      const popup = window.open(result.auth_url, "meta_oauth", "width=600,height=720");
      if (!popup) {
        const fallbackReturnUrl = new URL(window.location.href);
        fallbackReturnUrl.searchParams.delete("meta_oauth_popup");
        const fallbackResult = await getAuthUrl.mutateAsync({
          returnUrl: fallbackReturnUrl.toString(),
          includeInstagram: true,
        });
        window.location.href = fallbackResult.auth_url;
      }
    } catch (error) {
      toast.error(metaErrorMessage(error, "Nao foi possivel iniciar a conexao com a Meta."));
    }
  };

  const disconnectAccount = async (account: AccountGroup) => {
    try {
      for (const integration of account.integrations) {
        if (integration.page_id) await disconnectPage.mutateAsync(integration.page_id);
      }
      await refetchIntegrations();
      setDisconnectTarget(null);
    } catch {
      // The mutation already presents the API error; keep the confirmation open for retry.
    }
  };

  const deleteFormConfig = async () => {
    if (!configToDelete) return;
    try {
      await deleteForm.mutateAsync({
        formId: configToDelete.form_id,
        integrationId: configToDelete.integration_id,
      });
      if (editing?.config?.form_id === configToDelete.form_id) {
        editorRequestSequenceRef.current += 1;
        setEditing(null);
      }
      setConfigToDelete(null);
    } catch {
      // The mutation already presents the API error; keep the confirmation open for retry.
    }
  };

  const deactivateFormConfig = async () => {
    if (!formToDeactivate) return;
    try {
      await toggleForm.mutateAsync({
        formId: formToDeactivate.form_id,
        integrationId: formToDeactivate.integration_id,
        isActive: false,
      });
      setFormToDeactivate(null);
    } catch {
      // The mutation already presents the API error; keep the confirmation open for retry.
    }
  };

  const loadFormsForIntegration = async (integration: MetaIntegration) => {
    if (!integration.page_id) {
      toast.error("Página sem identificador válido para buscar formulários.");
      return false;
    }
    const requestSequence = ++formsRequestSequenceRef.current;
    setSelectedIntegration(integration);
    setFormsLoadError(null);
    setFormsLoading(true);
    try {
      const result = await fetchForms.mutateAsync({ pageId: integration.page_id });
      if (formsRequestSequenceRef.current !== requestSequence) return false;
      setForms(mergeFormsWithConfigured(result.forms || [], getConfiguredFormsForIntegration(integration.id)));
      return true;
    } catch (error) {
      if (formsRequestSequenceRef.current !== requestSequence) return false;
      setForms([]);
      setFormsLoadError(metaErrorMessage(error, "Não foi possível carregar os formulários desta página."));
      return false;
    } finally {
      if (formsRequestSequenceRef.current === requestSequence) {
        setFormsLoading(false);
      }
    }
  };

  const connectAndLoadPage = async (page: MetaPage) => {
    if (pageConfirmationInProgressRef.current) return;
    if (!selectedAccount?.flowId) {
      showOAuthAuthorizationUnavailable();
      toast.error("A autorização expirou. Autorize a conta Meta novamente.");
      return;
    }
    if (selectedAccount.flowId !== newOAuth?.flow_id ||
        !oauthFlowExpiresAt || Date.parse(oauthFlowExpiresAt) <= Date.now()) {
      showOAuthAuthorizationUnavailable();
      toast.error("A autorização expirou. Autorize a conta Meta novamente.");
      return;
    }

    pageConfirmationInProgressRef.current = true;
    setPageConfirmationInProgress(true);
    try {
      let connectError: unknown = null;
      try {
        await connectPage.mutateAsync({
          pageId: page.id,
          flowId: selectedAccount.flowId,
        });
      } catch (error) {
        connectError = error;
      }

      // A network failure or a failed flow finalization may happen after the
      // integration was saved. Readback distinguishes a missing Page from an
      // ambiguous update, but an existing row cannot prove credential rotation.
      const refreshed = await refetchIntegrations();
      const integration = refreshed.isSuccess
        ? (refreshed.data || []).find((item) => item.page_id === page.id && item.is_connected === true)
        : undefined;
      if (connectError) {
        if (isMetaOAuthFlowUnavailableError(connectError)) {
          showOAuthAuthorizationUnavailable();
          toast.error(`Erro ao conectar página: ${metaConnectErrorMessage(connectError)}`);
        } else if (integration) {
          toast.warning("A página consta conectada, mas não foi possível confirmar esta autorização. Verifique a conexão na lista antes de tentar novamente.");
        } else {
          toast.error(`Erro ao conectar página: ${metaConnectErrorMessage(connectError)}`);
        }
        return;
      }
      if (!integration) {
        toast.warning("A conexão foi enviada, mas não foi possível confirmar a página no CRM. Atualize a lista antes de tentar novamente.");
        return;
      }

      const pendingOAuth = retainPendingOAuthPages(newOAuth, page.id);
      setNewOAuth(pendingOAuth);
      if (!pendingOAuth) setOAuthFlowExpiresAt(null);
      setSelectedAccountKey(pendingOAuth ? "new-oauth" : getIntegrationAccountKey(integration));
      setPendingPage(null);
      if (await loadFormsForIntegration(integration)) {
        toast.success("Página conectada e formulários carregados.");
      } else {
        toast.warning("Página conectada. Não foi possível carregar os formulários agora; tente abrir a página novamente.");
      }
    } finally {
      pageConfirmationInProgressRef.current = false;
      setPageConfirmationInProgress(false);
    }
  };

  const handleSelectPage = async (page: MetaPage | MetaIntegration) => {
    formsRequestSequenceRef.current += 1;
    setForms([]);
    setFormsLoading(false);
    setFormsLoadError(null);
    setWizardFormSearch("");
    setPendingPage(null);

    if ("page_id" in page) {
      await loadFormsForIntegration(page);
      return;
    }

    if (selectedAccount?.isNew) {
      setSelectedIntegration(null);
      setPendingPage(page);
      return;
    }

    const existing = integrations.find((integration) => integration.page_id === page.id);
    if (existing) {
      await loadFormsForIntegration(existing);
      return;
    }

    setSelectedIntegration(null);
    setPendingPage(page);
  };

  const canManageDistribution = hasPermission("distribution_manage");
  const { data: roundRobinList = [] } = useRoundRobins({ enabled: canManageDistribution });
  const { data: organizationUsers = [] } = useOrganizationUsers();
  const webhookHealth = useQuery({
    queryKey: ["meta-webhook-health", organizationId],
    enabled: !!organizationId,
    refetchInterval: 60_000,
    queryFn: () => integrationsAPI.metaWebhookHealth(organizationId),
  });
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [pageFilter, setPageFilter] = useState("all");
  const [wizardFormFilter, setWizardFormFilter] = useState<"all" | "configured" | "new">("all");

  const roundRobinById = useMemo(() => new Map(roundRobinList.map((queue) => [queue.id, queue])), [roundRobinList]);
  const userById = useMemo(() => new Map(organizationUsers.map((user) => [user.id, user])), [organizationUsers]);

  const renderRecipient = (config: MetaFormConfig) => {
    if (config.round_robin_id) {
      const queue = roundRobinById.get(config.round_robin_id);
      const people = (queue?.members ?? [])
        .filter((member) => member.user && member.is_active !== false)
        .map((member) => ({ id: member.id, name: member.user?.name, avatar_url: member.user?.avatar_url }));
      return (
        <div className="flex min-w-0 items-center gap-2">
          {people.length > 0 ? <MetaAvatarStack people={people} /> : <Route className="h-4 w-4 shrink-0 text-[var(--app-text-tertiary)]" aria-hidden="true" />}
          <div className="min-w-0">
            <p className="truncate text-[12px] font-light">{queue?.name ?? "Fila de distribuição"}</p>
            <p className="text-[10px] font-light text-[var(--app-text-tertiary)]">fila de distribuição</p>
          </div>
        </div>
      );
    }
    if (config.assigned_user_id) {
      const user = userById.get(config.assigned_user_id);
      return (
        <div className="flex min-w-0 items-center gap-2">
          <MetaPersonAvatar name={user?.name} src={user?.avatar_url} />
          <div className="min-w-0">
            <p className="truncate text-[12px] font-light">{user?.name ?? "Usuário"}</p>
            <p className="text-[10px] font-light text-[var(--app-text-tertiary)]">direto, sem fila</p>
          </div>
        </div>
      );
    }
    return <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">Regra padrão da organização</p>;
  };

  const relativeTime = (value?: string | null) => {
    if (!value) return null;
    const time = Date.parse(value);
    if (Number.isNaN(time)) return null;
    return formatDistanceToNowStrict(new Date(time), { locale: ptBR, addSuffix: true });
  };

  // Captured once per mount: authorization windows are counted in days, so a
  // stable "now" keeps renders pure without changing what the badge says.
  const [mountedAt] = useState(() => Date.now());
  const integrationAlert = (integration: MetaIntegration): { tone: "ok" | "warn" | "bad"; label: string } => {
    if (integration.is_connected === false) return { tone: "bad", label: "Desconectada" };
    const expiresAt = integration.token_expires_at ? Date.parse(integration.token_expires_at) : Number.NaN;
    if (!Number.isNaN(expiresAt)) {
      const days = Math.ceil((expiresAt - mountedAt) / 86_400_000);
      if (days <= 0) return { tone: "bad", label: "Autorização vencida" };
      if (days <= 7) return { tone: "warn", label: `Vence em ${days} dia${days === 1 ? "" : "s"}` };
    }
    return { tone: "ok", label: "Em dia" };
  };
  const integrationsNeedingAttention = integrations.filter((integration) => integrationAlert(integration).tone !== "ok");

  const openAdAccountManager = (integration: MetaIntegration) => {
    if (managedAdAccountIntegration?.id === integration.id) {
      if (!updateAdAccounts.isPending) setManagedAdAccountIntegration(null);
      return;
    }
    setManagedAdAccountIntegration(integration);
    setManagedAdAccountIds(getIntegrationAdAccountIds(integration));
  };

  const saveManagedAdAccounts = async () => {
    if (!managedAdAccountIntegration?.page_id) return;
    try {
      await updateAdAccounts.mutateAsync({
        pageId: managedAdAccountIntegration.page_id,
        adAccountIds: managedAdAccountIds,
      });
      await refetchIntegrations();
      setManagedAdAccountIntegration(null);
    } catch {
      // The mutation keeps the panel open and already presents an actionable error.
    }
  };

  const searchedConfiguredForms = configs.filter((config) => {
    if (pageFilter !== "all" && config.integration_id !== pageFilter) return false;
    const search = searchableText(tableSearch);
    if (!search) return true;
    const integration = integrationById.get(config.integration_id);
    const queueName = config.round_robin_id ? roundRobinById.get(config.round_robin_id)?.name : null;
    const userName = config.assigned_user_id ? userById.get(config.assigned_user_id)?.name : null;
    return [
      config.form_name,
      config.form_id,
      integration?.facebook_user_name,
      integration?.page_name,
      integration?.instagram_username,
      config.created_by_name,
      queueName,
      userName,
    ]
      .filter(Boolean)
      .some((value) => searchableText(value).includes(search));
  });
  const statusCounts = {
    all: searchedConfiguredForms.length,
    active: searchedConfiguredForms.filter((config) => config.is_active).length,
    inactive: searchedConfiguredForms.filter((config) => !config.is_active).length,
  };
  const lastLeadTime = (config: MetaFormConfig) => {
    const time = config.last_lead_at ? Date.parse(config.last_lead_at) : Number.NaN;
    return Number.isNaN(time) ? 0 : time;
  };
  const openConfig = (form: MetaForm, config?: MetaFormConfig, integration?: MetaIntegration | null) => {
    const ownerIntegration = config ? integrationById.get(config.integration_id) : integration || selectedIntegration;
    if (!organizationId || ownerIntegration?.organization_id !== organizationId ||
        (config && (config.organization_id !== organizationId || config.form_id !== form.id))) {
      toast.error("Selecione uma página antes de configurar o formulário.");
      return;
    }
    const requestSequence = ++editorRequestSequenceRef.current;
    const pageId = config && !form.questions?.length && ownerIntegration.is_connected !== false
      ? ownerIntegration.page_id
      : null;
    setEditing({ form, config, integration: ownerIntegration, questionLookup: pageId ? { status: "loading" } : undefined });
    if (!pageId) return;

    const updateLookup = (questionLookup: MetaFormQuestionLookup) => {
      if (editorRequestSequenceRef.current !== requestSequence) return;
      setEditing((current) => current && current.form === form && current.integration.id === ownerIntegration.id
        ? { ...current, questionLookup }
        : current);
    };
    void fetchForms.mutateAsync({ pageId }).then(({ forms }) => {
      const questions = forms.find((candidate) => candidate.id === form.id)?.questions;
      updateLookup(questions?.length
        ? { status: "loaded", questions }
        : { status: "unavailable" });
    }).catch(() => updateLookup({ status: "unavailable" }));
  };

  const closeConfigDialog = (open: boolean) => {
    if (!open) {
      editorRequestSequenceRef.current += 1;
      refetchConfigs();
      setEditing(null);
    }
  };

  const filteredConfiguredForms = searchedConfiguredForms
    .filter((config) => statusFilter === "all" || (statusFilter === "active" ? config.is_active : !config.is_active))
    .sort((a, b) => lastLeadTime(b) - lastLeadTime(a) || Date.parse(b.created_at) - Date.parse(a.created_at));

  const connectedAccountCount = accounts.filter((account) => !account.isNew).length;
  const activeConfigCount = configs.filter((config) => config.is_active).length;
  const totalLeads = configs.reduce((sum, config) => sum + (config.leads_received ?? 0), 0);
  const latestLeadAt = configs.reduce<string | null>((latest, config) => {
    if (!config.last_lead_at) return latest;
    if (!latest || Date.parse(config.last_lead_at) > Date.parse(latest)) return config.last_lead_at;
    return latest;
  }, null);
  const healthFailed = webhookHealth.data && !webhookHealth.data.missing ? webhookHealth.data.counts.failed || 0 : 0;
  const healthGuidance = getMetaWebhookFailureGuidance(webhookHealth.data?.lastError);

  const wizardConfiguredForms = forms.filter((form) => configuredByFormId.has(form.id));
  const wizardFormCounts = {
    all: forms.length,
    configured: wizardConfiguredForms.length,
    new: forms.length - wizardConfiguredForms.length,
  };
  const wizardVisibleForms = filteredForms
    .filter((form) => wizardFormFilter === "all" || (wizardFormFilter === "configured") === configuredByFormId.has(form.id))
    .sort((a, b) => Number(configuredByFormId.has(b.id)) - Number(configuredByFormId.has(a.id)));
  const selectedIntegrationActiveCount = wizardConfiguredForms.filter((form) => configuredByFormId.get(form.id)?.is_active).length;
  const liveEditingConfig = editing?.config ? configuredByFormId.get(editing.config.form_id) ?? editing.config : undefined;

  const inputClass = "h-[34px] rounded-[6px] border-0 bg-[var(--app-surface-soft)] pl-9 text-[12px] font-light shadow-none focus-visible:ring-1 focus-visible:ring-primary/30";
  const softButtonClass = "h-[34px] gap-2 whitespace-nowrap rounded-[6px] bg-[var(--app-surface-soft)] px-3 text-[12px] font-light text-[var(--app-text-primary)] shadow-none hover:bg-[var(--app-surface-hover)]";
  const primaryButtonClass = "h-[34px] gap-2 whitespace-nowrap rounded-[6px] bg-primary px-3 text-[12px] font-normal text-primary-foreground shadow-none hover:bg-primary/90";
  // Fundo opaco da página com o mesmo cinza do bloco por cima: uma faixa só, sem um segundo tom, e as linhas não aparecem por baixo ao rolar.
  const headCellClass = "h-8 bg-background shadow-[inset_0_0_0_999px_var(--app-surface-soft)] text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]";

  return (
    <div className="crm-management-surface animate-in flex h-full min-h-0 flex-col gap-3 text-[var(--app-text-primary)]">
      {(integrationsLoadFailed || configsLoadFailed) && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>Não foi possível carregar a integração Meta. Nenhuma conexão foi alterada.</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void Promise.all([refetchIntegrations(), refetchConfigs()])}
            >
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid shrink-0 grid-cols-2 gap-2.5 lg:grid-cols-5">
        <MetaStatTile
          icon={Plug}
          label="Contas conectadas"
          value={integrationsLoading ? "—" : connectedAccountCount}
          hint={integrationsNeedingAttention.length > 0
            ? `${integrationsNeedingAttention.length} página${integrationsNeedingAttention.length === 1 ? "" : "s"} precisa${integrationsNeedingAttention.length === 1 ? "" : "m"} de atenção`
            : `${integrations.length} página${integrations.length === 1 ? "" : "s"} · autorização em dia`}
        />
        <MetaStatTile
          icon={FileText}
          label="Formulários ativos"
          value={configsLoading ? "—" : (
            <>
              {activeConfigCount}
              <span className="text-[11px] text-[var(--app-text-tertiary)]">de {configs.length}</span>
            </>
          )}
          hint={configs.length - activeConfigCount > 0
            ? `${configs.length - activeConfigCount} pausado${configs.length - activeConfigCount === 1 ? "" : "s"}`
            : "todos recebendo leads"}
        />
        <MetaStatTile
          icon={UserRound}
          label="Leads recebidos"
          value={configsLoading ? "—" : totalLeads.toLocaleString("pt-BR")}
          hint={latestLeadAt ? `último ${relativeTime(latestLeadAt)}` : "nenhum lead ainda"}
        />
        <MetaStatTile
          icon={Activity}
          label="Recebimento"
          tone={webhookHealth.isLoading ? "default" : healthFailed > 0 ? "warn" : "good"}
          value={webhookHealth.isLoading ? "Verificando" : healthFailed > 0 ? "Com falhas" : "Funcionando"}
          hint={healthFailed > 0
            ? <span title={healthGuidance ?? webhookHealth.data?.lastError ?? undefined}>{healthFailed} falha{healthFailed === 1 ? "" : "s"} nos últimos 7 dias</span>
            : latestLeadAt ? `último lead ${relativeTime(latestLeadAt)}` : "sem falhas nos últimos 7 dias"}
        />
        <div className="col-span-2 min-w-0 lg:col-span-1">
          <MetaConversionFeedbackPanel
            key={organizationId}
            integrations={integrations}
            moduleEnabled={hasMarketingModule}
            accessLoading={modulesLoading || permissionsLoading}
            integrationsLoading={integrationsLoading}
            integrationsLoadFailed={integrationsLoadFailed}
          />
        </div>
      </div>

      {/* One row: search and status on the left; page filter and the two actions on the right. */}
      <div className="flex shrink-0 flex-col gap-2 xl:flex-row xl:items-center">
        <div className="relative w-full min-w-0 xl:w-[280px] xl:flex-none">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--app-text-tertiary)]" />
          <Input
            value={tableSearch}
            onChange={(event) => setTableSearch(event.target.value)}
            placeholder="Buscar formulário, página ou corretor"
            aria-label="Buscar formulário configurado"
            className={inputClass}
          />
        </div>
        <MetaSegmented
          label="Filtrar por status"
          value={statusFilter}
          onChange={setStatusFilter}
          className="xl:w-[280px]"
          options={[
            { value: "all", label: "Todos", count: statusCounts.all },
            { value: "active", label: "Ativos", count: statusCounts.active },
            { value: "inactive", label: "Inativos", count: statusCounts.inactive },
          ]}
        />
        <div className="flex min-w-0 flex-wrap items-center gap-2 xl:ml-auto xl:flex-nowrap">
          <div className="relative w-full min-w-0 sm:w-[210px]">
            {/* The icon sits beside the text: inside the trigger the value wraps under it. */}
            <Flag className="pointer-events-none absolute left-3 top-1/2 z-[1] h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-text-tertiary)]" aria-hidden="true" />
            <Select value={pageFilter} onValueChange={setPageFilter}>
              <SelectTrigger
                aria-label="Filtrar por página"
                className="h-[34px] w-full rounded-[6px] border-0 bg-[var(--app-surface-soft)] pl-8 text-[12px] font-light shadow-none"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as páginas</SelectItem>
                {integrations.map((integration) => (
                  <SelectItem key={integration.id} value={integration.id}>
                    {integration.page_name || "Página conectada"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            variant="ghost"
            className={softButtonClass}
            disabled={integrationsLoadFailed}
            onClick={() => setAccountModalOpen(true)}
          >
            <Settings className="h-4 w-4" />
            Gerenciar contas
            {integrationsNeedingAttention.length > 0 && (
              <span className="h-2 w-2 rounded-full bg-amber-500" aria-label="Uma conta precisa de atenção" />
            )}
          </Button>
          <Button
            type="button"
            className={primaryButtonClass}
            disabled={integrationsLoadFailed}
            onClick={() => setWizardOpen(true)}
          >
            <Plus className="h-4 w-4" />
            Adicionar formulários
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-[8px] bg-[var(--app-surface-soft)] px-2 pb-2 [&>div]:h-full [&>div]:overflow-auto">
        <Table className="min-w-[1120px] table-fixed border-separate border-spacing-y-1 [&_td]:border-0 [&_td]:bg-[var(--app-surface-solid)] [&_td]:px-3 [&_td]:py-2.5 [&_td:first-child]:rounded-l-[6px] [&_td:last-child]:rounded-r-[6px] [&_th]:px-3 [&_tr:hover_td]:bg-[var(--app-surface-hover)] [&_tr]:border-0">
          <colgroup>
            <col className="w-[96px]" />
            <col />
            <col className="w-[220px]" />
            <col className="w-[200px]" />
            <col className="w-[96px]" />
            <col className="w-[120px]" />
            <col className="w-[76px]" />
            <col className="w-[110px]" />
            <col className="w-[52px]" />
          </colgroup>
          <TableHeader className="sticky top-0 z-10 [&_tr]:border-0">
            <TableRow className="hover:bg-transparent">
              <TableHead className={headCellClass}>Status</TableHead>
              <TableHead className={headCellClass}>Formulário</TableHead>
              <TableHead className={headCellClass}>Página</TableHead>
              <TableHead className={headCellClass}>Quem recebe</TableHead>
              <TableHead className={headCellClass}>Finalidade</TableHead>
              <TableHead className={headCellClass}>Leads</TableHead>
              <TableHead className={headCellClass}>Criado por</TableHead>
              <TableHead className={headCellClass}>Configurado em</TableHead>
              <TableHead className={cn(headCellClass, "text-right")}>
                <span className="sr-only">Ações</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {integrationsLoading || configsLoading ? (
              <TableRow><TableCell colSpan={9} className="h-28 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></TableCell></TableRow>
            ) : integrationsLoadFailed || configsLoadFailed ? (
              <TableRow>
                <TableCell colSpan={9} className="h-32 text-center text-[12px] font-light text-[var(--app-text-tertiary)]">
                  Dados temporariamente indisponíveis. Tente novamente acima.
                </TableCell>
              </TableRow>
            ) : filteredConfiguredForms.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="h-40 text-center text-[12px] font-light text-[var(--app-text-tertiary)]">
                  {configs.length === 0
                    ? "Nenhum formulário Meta configurado ainda. Use “Adicionar formulários” para começar."
                    : "Nenhum formulário corresponde a esta busca."}
                </TableCell>
              </TableRow>
            ) : (
              filteredConfiguredForms.map((config) => {
                const integration = integrationById.get(config.integration_id);
                const lastLead = relativeTime(config.last_lead_at);
                return (
                  <TableRow
                    key={config.id}
                    className={cn(
                      "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40",
                      !config.is_active && "text-[var(--app-text-tertiary)]",
                    )}
                    tabIndex={0}
                    onClick={() => openConfig(buildConfigForm(config), config, integration)}
                    onKeyDown={(event) => {
                      if (
                        event.target === event.currentTarget &&
                        (event.key === "Enter" || event.key === " ")
                      ) {
                        event.preventDefault();
                        openConfig(buildConfigForm(config), config, integration);
                      }
                    }}
                  >
                    <TableCell>
                      <MetaStatusDot active={config.is_active} />
                    </TableCell>
                    <TableCell>
                      <div className="min-w-0">
                        <p className="truncate text-[12px] font-normal" title={config.form_name || config.form_id}>
                          {config.form_name || config.form_id}
                        </p>
                        <p className="truncate text-[11px] font-light text-[var(--app-text-tertiary)]">ID {config.form_id}</p>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar className="h-8 w-8 shrink-0">
                          <AvatarImage src={integration?.page_picture_url || undefined} />
                          <AvatarFallback className="bg-[var(--app-surface-hover)] text-[11px] text-[var(--app-text-secondary)]">
                            {getNameInitials(integration?.page_name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate text-[12px] font-light" title={integration?.page_name || "Página conectada"}>
                            {integration?.page_name || "Página conectada"}
                          </p>
                          <p className="flex items-center gap-1 truncate text-[11px] font-light text-[var(--app-text-tertiary)]">
                            {integration?.instagram_username ? (
                              <><AtSign className="h-3 w-3 shrink-0" />{integration.instagram_username}</>
                            ) : (
                              integration?.facebook_user_name || "Sem Instagram"
                            )}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>{renderRecipient(config)}</TableCell>
                    <TableCell>
                      <span className="inline-flex h-5 items-center rounded-full bg-[var(--app-surface-soft)] px-2 text-[11px] font-light text-[var(--app-text-secondary)]">
                        {config.purpose || "Venda"}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div title={`${config.leads_received ?? 0} entradas recebidas por este formulário`}>
                        <p className="text-[12px] font-light tabular-nums">{(config.leads_received ?? 0).toLocaleString("pt-BR")}</p>
                        <p className="truncate text-[10px] font-light text-[var(--app-text-tertiary)]">
                          {lastLead ? `último ${lastLead}` : "nenhum ainda"}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell>
                      {config.created_by_name ? (
                        <MetaPersonAvatar name={config.created_by_name} src={config.created_by_avatar_url} className="h-7 w-7" />
                      ) : (
                        <span className="text-[11px] text-[var(--app-text-tertiary)]">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="text-[11px] font-light leading-4 text-[var(--app-text-secondary)]">
                        <span className="block">{format(new Date(config.created_at), "dd/MM/yyyy", { locale: ptBR })}</span>
                        <span className="block text-[10px] text-[var(--app-text-tertiary)]">
                          {format(new Date(config.created_at), "HH:mm", { locale: ptBR })}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right" onClick={(event) => event.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 rounded-[6px]"
                            aria-label={`Ações de ${config.form_name || config.form_id}`}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openConfig(buildConfigForm(config), config, integration)}>
                            <Settings className="mr-2 h-4 w-4" />Editar configuração
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              if (config.is_active) {
                                setFormToDeactivate(config);
                                return;
                              }
                              toggleForm.mutate({
                                formId: config.form_id,
                                integrationId: config.integration_id,
                                isActive: true,
                              });
                            }}
                          >
                            {config.is_active ? <Unplug className="mr-2 h-4 w-4" /> : <Plug className="mr-2 h-4 w-4" />}
                            {config.is_active ? "Desativar" : "Ativar"} formulário
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-destructive" onClick={() => setConfigToDelete(config)}>
                            <Trash2 className="mr-2 h-4 w-4" />Excluir configuração
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={accountModalOpen}
        onOpenChange={(open) => {
          setAccountModalOpen(open);
          if (!open && !updateAdAccounts.isPending) setManagedAdAccountIntegration(null);
        }}
      >
        <DialogContent className={cn("flex max-h-[calc(100dvh-24px)] w-[calc(100vw-24px)] flex-col gap-0 overflow-hidden rounded-[8px] border-0 bg-[var(--app-surface-solid)] p-0 shadow-none sm:max-w-3xl", META_DIALOG_CLOSE_CLASS)}>
          <DialogHeader className="flex-row items-center gap-2.5 space-y-0 pb-2 pl-4 pr-[62px] pt-3 text-left">
            <MetaIconChip icon={Plug} size="lg" />
            <div className="min-w-0">
              <DialogTitle className="text-[14px] font-normal leading-5">Contas da Meta</DialogTitle>
              <DialogDescription className="text-[10px] font-light text-[var(--app-text-tertiary)]">
                Contas, páginas e contas de anúncio ligadas à organização.
              </DialogDescription>
            </div>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
            {integrationsNeedingAttention.length > 0 && (
              <div className="flex gap-3 rounded-[8px] bg-amber-500/10 p-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-amber-500 text-white">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div>
                    <p className="text-[12px] font-normal">
                      {integrationsNeedingAttention.length === 1
                        ? `${integrationsNeedingAttention[0].page_name || "Uma página"} precisa de nova autorização`
                        : `${integrationsNeedingAttention.length} páginas precisam de nova autorização`}
                    </p>
                    <p className="text-[12px] font-light text-[var(--app-text-secondary)]">
                      Sem autorização válida os formulários dessas páginas param de mandar leads. Reautorizar não muda os formulários.
                    </p>
                  </div>
                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-8 gap-1.5 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 text-[12px] font-light shadow-none"
                      onClick={() => void openOAuth()}
                      disabled={getAuthUrl.isPending}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Reautorizar agora
                    </Button>
                  </div>
                </div>
              </div>
            )}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--app-text-tertiary)]" />
              <Input className={inputClass} value={accountSearch} onChange={(event) => setAccountSearch(event.target.value)} placeholder="Buscar conta ou página" />
            </div>
            {filteredAccounts.map((account) => {
              const pageCount = account.integrations.length || account.pages.length;
              const worst = account.integrations
                .map(integrationAlert)
                .sort((a, b) => ["ok", "warn", "bad"].indexOf(b.tone) - ["ok", "warn", "bad"].indexOf(a.tone))[0];
              return (
                <section key={account.key} className="flex flex-col gap-2 rounded-[8px] bg-[var(--app-surface-soft)] p-3">
                  <div className="flex items-center gap-2.5">
                    <MetaIconChip icon={UserRound} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-normal">{account.name}</p>
                      <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">
                        {pageCount} página{pageCount === 1 ? "" : "s"}
                        {account.isNew ? " · autorização pronta" : ""}
                      </p>
                    </div>
                    {worst && (
                      <span
                        className={cn(
                          // Selo padrão: 20px, canto de 6px, cor cheia com texto branco.
                          "inline-flex h-5 shrink-0 items-center gap-1 rounded-[6px] px-2 text-[11px] font-light text-white",
                          worst.tone === "ok" && "bg-emerald-600",
                          worst.tone === "warn" && "bg-amber-500",
                          worst.tone === "bad" && "bg-destructive",
                        )}
                      >
                        {worst.tone === "ok" ? <Check className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                        {worst.label}
                      </span>
                    )}
                    {account.integrations.length > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 shrink-0 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 text-[11px] font-light text-[var(--app-text-primary)] shadow-none hover:bg-[var(--app-surface-hover)] hover:text-destructive"
                        onClick={() => setDisconnectTarget(account)}
                        disabled={disconnectPage.isPending}
                      >
                        <Unplug className="mr-1.5 h-3.5 w-3.5" />
                        Desconectar
                      </Button>
                    )}
                  </div>

                  {account.isNew && (
                    <div className="flex items-center gap-2 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2.5">
                      <p className="min-w-0 flex-1 text-[12px] font-light text-[var(--app-text-secondary)]">
                        Escolha a página desta conta para começar a receber os leads.
                      </p>
                      <Button
                        type="button"
                        className={primaryButtonClass}
                        onClick={() => {
                          setSelectedAccountKey(account.key);
                          setAccountModalOpen(false);
                          setWizardOpen(true);
                        }}
                      >
                        Escolher página
                      </Button>
                    </div>
                  )}

                  {account.integrations.map((integration) => {
                    const selectedCount = getIntegrationAdAccountIds(integration).length;
                    const configuredCount = getConfiguredFormsForIntegration(integration.id).length;
                    const alert = integrationAlert(integration);
                    const expanded = managedAdAccountIntegration?.id === integration.id;
                    return (
                      <div key={integration.id} className="flex flex-col gap-2 rounded-[6px] bg-[var(--app-surface-solid)] p-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar className="h-9 w-9 shrink-0">
                            <AvatarImage src={integration.page_picture_url || undefined} />
                            <AvatarFallback className="bg-[var(--app-surface-hover)] text-[11px] text-[var(--app-text-secondary)]">
                              {getNameInitials(integration.page_name)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12px] font-light" title={integration.page_name || "Página conectada"}>
                              {integration.page_name || "Página conectada"}
                            </p>
                            <p className="flex items-center gap-1 truncate text-[11px] font-light text-[var(--app-text-tertiary)]">
                              {integration.instagram_username ? (
                                <><AtSign className="h-3 w-3 shrink-0" />{integration.instagram_username} · </>
                              ) : null}
                              {configuredCount} formulário{configuredCount === 1 ? "" : "s"} ·{" "}
                              {selectedCount === 0
                                ? "nenhuma conta de anúncio"
                                : `${selectedCount} conta${selectedCount === 1 ? "" : "s"} de anúncio`}
                            </p>
                          </div>
                          {alert.tone !== "ok" && (
                            <span className={cn(
                              "hidden shrink-0 text-[11px] font-light sm:inline",
                              alert.tone === "warn" ? "text-amber-700 dark:text-amber-300" : "text-destructive",
                            )}
                            >
                              {alert.label}
                            </span>
                          )}
                          {canViewAdvancedMarketing && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-expanded={expanded}
                              className="h-7 shrink-0 gap-1.5 rounded-[6px] bg-[var(--app-surface-soft)] px-2.5 text-[11px] font-light shadow-none hover:bg-[var(--app-surface-hover)]"
                              onClick={() => openAdAccountManager(integration)}
                            >
                              <Megaphone className="h-3.5 w-3.5" strokeWidth={1.5} />
                              Contas de anúncio
                              <ChevronDown strokeWidth={1.5} className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-180")} />
                            </Button>
                          )}
                        </div>

                        {expanded && (
                          <div className="flex flex-col gap-2 rounded-[6px] bg-[var(--app-surface-soft)] p-2.5">
                            <p className="text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">
                              Contas de anúncio usadas no painel de Marketing e na origem do lead
                            </p>
                            {availableAdAccountsQuery.isLoading ? (
                              <div className="flex min-h-20 items-center justify-center">
                                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                              </div>
                            ) : availableAdAccountsQuery.isError ? (
                              <div className="flex flex-col items-center gap-2 py-3 text-center">
                                <p className="text-[12px] font-light text-[var(--app-text-secondary)]">
                                  Não foi possível carregar as contas de anúncio desta conexão.
                                </p>
                                <Button type="button" variant="ghost" className="h-7 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 text-[11px] font-light shadow-none hover:bg-[var(--app-surface-hover)]" onClick={() => availableAdAccountsQuery.refetch()}>
                                  Tentar novamente
                                </Button>
                              </div>
                            ) : availableAdAccountsQuery.data?.length ? (
                              <div className="grid gap-1.5 sm:grid-cols-2">
                                {availableAdAccountsQuery.data.map((adAccount) => {
                                  const checked = managedAdAccountIds.includes(adAccount.id);
                                  const checkboxId = `managed-meta-ad-account-${adAccount.id}`;
                                  return (
                                    <label
                                      key={adAccount.id}
                                      htmlFor={checkboxId}
                                      className={cn(
                                        // Não marcada: linha branca. Marcada: laranja 50% com texto branco.
                                        "flex min-h-[42px] cursor-pointer items-center gap-2.5 rounded-[6px] px-[11px] py-2 transition-colors",
                                        checked ? "bg-primary/50 text-white" : "bg-[var(--app-surface-solid)] hover:bg-[var(--app-surface-hover)]",
                                      )}
                                    >
                                      <Checkbox
                                        id={checkboxId}
                                        checked={checked}
                                        onCheckedChange={(nextChecked) => {
                                          setManagedAdAccountIds((current) =>
                                            nextChecked
                                              ? Array.from(new Set([...current, adAccount.id]))
                                              : current.filter((id) => id !== adAccount.id),
                                          );
                                        }}
                                        aria-label={`Selecionar ${adAccount.name || adAccount.account_id || adAccount.id}`}
                                        className="h-3.5 w-3.5 shrink-0 rounded-[3px] data-[state=checked]:border-white/60 data-[state=checked]:bg-white/20 data-[state=checked]:text-white"
                                      />
                                      <span className="min-w-0">
                                        <span className="block break-words text-[12px] font-light">
                                          {adAccount.name || adAccount.account_id || adAccount.id}
                                        </span>
                                        <span className={cn("block text-[10px] font-light", checked ? "text-white/80" : "text-[var(--app-text-tertiary)]")}>
                                          {adAccount.account_id || adAccount.id}
                                          {adAccount.currency ? ` · ${adAccount.currency}` : ""}
                                        </span>
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            ) : (
                              <p className="py-3 text-center text-[12px] font-light text-[var(--app-text-secondary)]">
                                Nenhuma conta de anúncio está disponível para esta conexão.
                              </p>
                            )}
                            <div className="flex justify-end gap-2">
                              <Button
                                type="button"
                                variant="ghost"
                                className="h-7 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 text-[11px] font-light shadow-none hover:bg-[var(--app-surface-hover)]"
                                disabled={updateAdAccounts.isPending}
                                onClick={() => setManagedAdAccountIntegration(null)}
                              >
                                Cancelar
                              </Button>
                              <Button
                                type="button"
                                className="h-7 rounded-[6px] bg-primary px-2.5 text-[11px] font-light text-white shadow-none hover:bg-primary/90"
                                onClick={() => void saveManagedAdAccounts()}
                                disabled={
                                  availableAdAccountsQuery.isLoading ||
                                  availableAdAccountsQuery.isError ||
                                  updateAdAccounts.isPending
                                }
                              >
                                {updateAdAccounts.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                                Salvar contas
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </section>
              );
            })}
            {filteredAccounts.length === 0 && (
              <p className="py-10 text-center text-[12px] font-light text-[var(--app-text-tertiary)]">
                {accounts.length === 0 ? "Nenhuma conta da Meta conectada ainda." : "Nenhuma conta corresponde à busca."}
              </p>
            )}
            <p className="text-center text-[11px] font-light text-[var(--app-text-tertiary)]">
              Ao desconectar uma conta, os formulários dela param de mandar leads. Os leads que já entraram continuam no CRM.
            </p>
          </div>
          <DialogFooter className="flex-row items-center gap-2 border-t border-[var(--app-border)] px-4 py-3 sm:justify-between sm:space-x-0">
            <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">
              {connectedAccountCount} conta{connectedAccountCount === 1 ? "" : "s"} · {integrations.length} página{integrations.length === 1 ? "" : "s"} conectada{integrations.length === 1 ? "" : "s"}
            </p>
            <Button className={primaryButtonClass} onClick={openOAuth} disabled={getAuthUrl.isPending}>
              {getAuthUrl.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Conectar nova conta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!disconnectTarget}
        onOpenChange={(open) => !open && !disconnectPage.isPending && setDisconnectTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar conta?</AlertDialogTitle>
            <AlertDialogDescription>
              A conta {disconnectTarget?.name} será desconectada das páginas e formulários Meta vinculados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={disconnectPage.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={disconnectPage.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (disconnectTarget) void disconnectAccount(disconnectTarget);
              }}
            >
              {disconnectPage.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Desconectar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!configToDelete}
        onOpenChange={(open) => !open && !deleteForm.isPending && setConfigToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir configuração do formulário?</AlertDialogTitle>
            <AlertDialogDescription>
              O formulário {configToDelete?.form_name || configToDelete?.form_id} deixará de enviar leads para o CRM até ser configurado novamente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteForm.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteForm.isPending}
              onClick={(event) => {
                event.preventDefault();
                void deleteFormConfig();
              }}
            >
              {deleteForm.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Excluir configuração
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!formToDeactivate}
        onOpenChange={(open) => !open && !toggleForm.isPending && setFormToDeactivate(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desativar formulário?</AlertDialogTitle>
            <AlertDialogDescription>
              O formulário {formToDeactivate?.form_name || formToDeactivate?.form_id} deixará de enviar novos leads para o CRM até ser ativado novamente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={toggleForm.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={toggleForm.isPending}
              onClick={(event) => {
                event.preventDefault();
                void deactivateFormConfig();
              }}
            >
              {toggleForm.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Desativar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={wizardOpen}
        onOpenChange={(open) => {
          setWizardOpen(open);
          if (!open) {
            formsRequestSequenceRef.current += 1;
            setFormsLoading(false);
            setFormsLoadError(null);
          }
        }}
      >
        <DialogContent className={cn("flex h-[min(820px,calc(100dvh-24px))] w-[calc(100vw-24px)] max-w-[1240px] flex-col gap-0 overflow-hidden rounded-[8px] border-0 bg-[var(--app-surface-solid)] p-0 shadow-none sm:max-w-[1240px]", META_DIALOG_CLOSE_CLASS)}>
          <DialogHeader className="flex-row items-center gap-2.5 space-y-0 pb-2 pl-4 pr-[62px] pt-3 text-left">
            <MetaIconChip icon={FileText} size="lg" />
            <div className="min-w-0">
              <DialogTitle className="text-[14px] font-normal leading-5">Formulários da Meta</DialogTitle>
              <DialogDescription className="truncate text-[10px] font-light text-[var(--app-text-tertiary)]">
                Escolha a página e veja todos os formulários dela, configurados ou não.
              </DialogDescription>
            </div>
          </DialogHeader>
          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)]">
            <aside className="flex max-h-[240px] min-h-0 min-w-0 flex-col gap-2 overflow-y-auto bg-[var(--app-surface-soft)] p-3.5 lg:max-h-none">
              <p className="text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">Conta do Facebook</p>
              <div className="flex flex-col gap-1">
                {accounts.map((account) => {
                  const active = selectedAccount?.key === account.key;
                  return (
                    <button
                      key={account.key}
                      type="button"
                      aria-pressed={active}
                      className={cn(
                        "flex w-full min-w-0 items-center justify-between gap-2 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 py-2 text-left transition-colors hover:bg-[var(--app-surface-hover)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40",
                        active && "bg-[var(--app-surface-hover)]",
                      )}
                      onClick={() => {
                        setSelectedAccountKey(account.key);
                        formsRequestSequenceRef.current += 1;
                        setSelectedIntegration(null);
                        setPendingPage(null);
                        setForms([]);
                        setFormsLoading(false);
                        setFormsLoadError(null);
                        setWizardPageSearch("");
                        setWizardFormSearch("");
                        setWizardFormFilter("all");
                      }}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[12px] font-light">{account.name}</span>
                        <span className="block truncate text-[10px] font-light text-[var(--app-text-tertiary)]" title={getAccountPageSummary(account) || undefined}>
                          {account.isNew ? "autorização pronta" : `${account.integrations.length} página${account.integrations.length === 1 ? "" : "s"}`}
                        </span>
                      </span>
                      {active && <Check className="h-4 w-4 shrink-0 text-[var(--app-text-secondary)]" />}
                    </button>
                  );
                })}
              </div>
              <Button
                type="button"
                variant="ghost"
                className="h-8 justify-start gap-1.5 rounded-[6px] px-1.5 text-[12px] font-light shadow-none"
                onClick={openOAuth}
                disabled={getAuthUrl.isPending}
              >
                {getAuthUrl.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Conectar outra conta
              </Button>

              <p className="mt-1 text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">Páginas</p>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-text-tertiary)]" />
                <Input
                  className="h-8 rounded-[6px] border-0 bg-[var(--app-surface-solid)] pl-8 text-[12px] font-light shadow-none focus-visible:ring-1 focus-visible:ring-primary/30"
                  value={wizardPageSearch}
                  onChange={(event) => setWizardPageSearch(event.target.value)}
                  placeholder="Buscar página ou Instagram"
                  aria-label="Buscar página ou Instagram"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                {filteredPageItems.map((page) => {
                  const isIntegrationPage = "page_id" in page;
                  const pageId = isIntegrationPage ? page.page_id : page.id;
                  const name = isIntegrationPage ? page.page_name : page.name;
                  const picture = isIntegrationPage ? page.page_picture_url : getPagePicture(page);
                  const instagramUsername = isIntegrationPage
                    ? page.instagram_username
                    : page.instagram_business_account?.username;
                  const active = selectedIntegration?.page_id === pageId || pendingPage?.id === pageId;
                  const configuredCount = isIntegrationPage ? getConfiguredFormsForIntegration(page.id).length : 0;
                  const totalCount = isIntegrationPage && selectedIntegration?.id === page.id && !formsLoading ? forms.length : null;
                  return (
                    <button
                      key={pageId}
                      type="button"
                      aria-pressed={active}
                      className={cn(
                        "flex w-full min-w-0 items-center gap-2.5 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 py-2 text-left transition-colors hover:bg-[var(--app-surface-hover)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40 disabled:opacity-60",
                        active && "bg-[var(--app-surface-hover)]",
                      )}
                      onClick={() => handleSelectPage(page)}
                      disabled={pageConfirmationInProgress}
                    >
                      <Avatar className="h-9 w-9 shrink-0">
                        <AvatarImage src={picture || undefined} />
                        <AvatarFallback className="bg-[var(--app-surface-hover)] text-[11px] text-[var(--app-text-secondary)]">{getNameInitials(name)}</AvatarFallback>
                      </Avatar>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-[12px] font-light">{name}</span>
                        {instagramUsername && (
                          <span className="flex items-center gap-1 truncate text-[10px] font-light text-[var(--app-text-tertiary)]">
                            <AtSign className="h-3 w-3 shrink-0" />{instagramUsername}
                          </span>
                        )}
                        {isIntegrationPage ? (
                          <span className="flex items-center gap-1.5">
                            {totalCount !== null && totalCount > 0 && (
                              <span className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--app-surface-hover)]">
                                <span
                                  className="block h-full rounded-full bg-primary"
                                  style={{ width: `${Math.min(100, Math.round((configuredCount / totalCount) * 100))}%` }}
                                />
                              </span>
                            )}
                            <span className="shrink-0 text-[10px] font-light text-[var(--app-text-tertiary)]">
                              {totalCount !== null ? `${configuredCount} de ${totalCount}` : `${configuredCount} configurado${configuredCount === 1 ? "" : "s"}`}
                            </span>
                          </span>
                        ) : (
                          <span className="text-[10px] font-light text-[var(--app-text-tertiary)]">ainda não conectada</span>
                        )}
                      </span>
                      {active && <Check className="h-4 w-4 shrink-0 text-[var(--app-text-secondary)]" />}
                    </button>
                  );
                })}
                {filteredPageItems.length === 0 && (
                  <p className="px-3 py-8 text-center text-[12px] font-light text-[var(--app-text-tertiary)]">
                    {selectedAccount ? "Nenhuma página encontrada." : "Conecte uma conta para ver as páginas."}
                  </p>
                )}
              </div>
              <p className="mt-auto pt-2 text-[10px] font-light leading-4 text-[var(--app-text-tertiary)]">
                A contagem mostra quantos formulários da página já mandam leads para o Vimob.
              </p>
            </aside>

            <main className="flex min-h-0 min-w-0 flex-col gap-2.5 overflow-hidden p-4">
              {oauthAuthorizationUnavailable || oauthRecoveryFlowId ? (
                <div className="flex flex-1 items-center justify-center">
                  <div className="flex w-full max-w-md flex-col gap-4 rounded-[8px] bg-[var(--app-surface-soft)] p-5 text-center" role="status">
                    <AlertCircle className="mx-auto h-7 w-7 text-[var(--app-text-tertiary)]" />
                    <div>
                      <p className="text-[13px] font-normal">
                        {oauthRecoveryFlowId ? "Não foi possível verificar a autorização" : "Autorização da Meta indisponível"}
                      </p>
                      <p className="mt-2 text-[12px] font-light text-[var(--app-text-secondary)]">
                        {oauthRecoveryFlowId
                          ? "A consulta falhou. Verifique novamente antes de escolher uma página."
                          : "Esta autorização expirou ou não pode ser usada. Autorize a conta Meta novamente para conectar as páginas."}
                      </p>
                    </div>
                    <Button
                      type="button"
                      className={cn(primaryButtonClass, "w-full justify-center")}
                      disabled={oauthRecoveryFlowId ? getOAuthFlow.isPending : getAuthUrl.isPending}
                      onClick={() => {
                        if (oauthRecoveryFlowId) {
                          void handleOAuthStatusResult({ status: "success", flowId: oauthRecoveryFlowId });
                        } else {
                          void openOAuth();
                        }
                      }}
                    >
                      {oauthRecoveryFlowId ? "Verificar autorização novamente" : "Autorizar conta Meta novamente"}
                    </Button>
                    {oauthRecoveryFlowId && (
                      <Button type="button" variant="ghost" className={cn(softButtonClass, "w-full justify-center")} disabled={getAuthUrl.isPending} onClick={() => void openOAuth()}>
                        Autorizar conta Meta novamente
                      </Button>
                    )}
                  </div>
                </div>
              ) : !selectedAccount ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
                  <p className="text-[12px] font-light text-[var(--app-text-secondary)]">Conecte uma conta do Facebook para ver as páginas e os formulários.</p>
                  <Button type="button" className={primaryButtonClass} onClick={openOAuth} disabled={getAuthUrl.isPending}>
                    <ExternalLink className="h-4 w-4" />
                    Conectar conta Meta
                  </Button>
                </div>
              ) : pendingPage ? (
                <div className="flex flex-1 items-center justify-center">
                  <div className="w-full max-w-md rounded-[8px] bg-[var(--app-surface-soft)] p-4">
                    <div className="flex items-center gap-3">
                      <Avatar className="h-12 w-12">
                        <AvatarImage src={getPagePicture(pendingPage) || undefined} />
                        <AvatarFallback className="bg-[var(--app-surface-hover)]">{getNameInitials(pendingPage.name)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="break-words text-[13px] font-normal">{pendingPage.name}</p>
                        {pendingPage.instagram_business_account?.username ? (
                          <p className="mt-0.5 flex items-center gap-1 break-all text-[12px] font-light text-[var(--app-text-tertiary)]">
                            <AtSign className="h-3 w-3 shrink-0" />
                            {pendingPage.instagram_business_account.username}
                          </p>
                        ) : (
                          <p className="mt-0.5 text-[12px] font-light text-[var(--app-text-tertiary)]">
                            Nenhum Instagram profissional vinculado
                          </p>
                        )}
                      </div>
                    </div>
                    <p className="my-4 flex items-start gap-2 text-[12px] font-light text-[var(--app-text-secondary)]">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--app-text-secondary)]" />
                      Os formulários desta página poderão enviar leads ao CRM.
                    </p>
                    <Button
                      className={cn(primaryButtonClass, "w-full justify-center")}
                      onClick={() => connectAndLoadPage(pendingPage)}
                      disabled={pageConfirmationInProgress}
                    >
                      {pageConfirmationInProgress && <Loader2 className="h-4 w-4 animate-spin" />}
                      {pendingPageIntegration
                        ? "Atualizar conexão da página"
                        : "Confirmar e conectar página"}
                    </Button>
                    <p className="mt-2 text-center text-[11px] font-light text-[var(--app-text-tertiary)]">
                      {pendingPageIntegration
                        ? "A nova autorização substituirá as credenciais desta página sem alterar seus formulários."
                        : "Nada é conectado apenas ao selecionar a página na lista."}
                    </p>
                  </div>
                </div>
              ) : !selectedIntegration ? (
                <div className="flex flex-1 items-center justify-center text-[12px] font-light text-[var(--app-text-tertiary)]">
                  {pageConfirmationInProgress ? <Loader2 className="h-6 w-6 animate-spin" /> : "Selecione uma página para ver os formulários."}
                </div>
              ) : (
                <>
                  <div className="flex shrink-0 items-center gap-3">
                    <Avatar className="h-9 w-9 shrink-0">
                      <AvatarImage src={selectedIntegration.page_picture_url || undefined} />
                      <AvatarFallback className="bg-[var(--app-surface-hover)] text-[11px]">{getNameInitials(selectedIntegration.page_name)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-normal">{selectedIntegration.page_name || "Página conectada"}</p>
                      <p className="truncate text-[12px] font-light text-[var(--app-text-tertiary)]">
                        {formsLoading
                          ? "Carregando formulários da Meta..."
                          : `${forms.length} formulário${forms.length === 1 ? "" : "s"} na Meta · ${wizardFormCounts.configured} configurado${wizardFormCounts.configured === 1 ? "" : "s"} · ${selectedIntegrationActiveCount} recebendo leads`}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className={softButtonClass}
                      disabled={formsLoading}
                      onClick={() => void loadFormsForIntegration(selectedIntegration)}
                    >
                      <RefreshCw className={cn("h-3.5 w-3.5", formsLoading && "animate-spin")} />
                      Atualizar lista
                    </Button>
                  </div>
                  <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
                    <MetaSegmented
                      label="Filtrar formulários"
                      value={wizardFormFilter}
                      onChange={setWizardFormFilter}
                      className="sm:w-[400px]"
                      options={[
                        { value: "all", label: "Todos", count: wizardFormCounts.all },
                        { value: "configured", label: "Configurados", count: wizardFormCounts.configured },
                        { value: "new", label: "Não configurados", count: wizardFormCounts.new },
                      ]}
                    />
                    <div className="relative min-w-0 sm:ml-auto sm:w-[260px]">
                      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--app-text-tertiary)]" />
                      <Input
                        className={inputClass}
                        value={wizardFormSearch}
                        onChange={(event) => setWizardFormSearch(event.target.value)}
                        placeholder="Buscar formulário"
                        aria-label="Buscar formulário"
                        disabled={formsLoading}
                      />
                    </div>
                  </div>
                  <div className="min-h-0 flex-1 overflow-auto rounded-[8px] bg-[var(--app-surface-soft)] p-2">
                    {formsLoading ? (
                      <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>
                    ) : formsLoadError ? (
                      <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 px-4 text-center">
                        <AlertCircle className="h-5 w-5 text-[var(--app-text-tertiary)]" />
                        <div>
                          <p className="text-[12px] font-normal">Não foi possível carregar os formulários</p>
                          <p className="mt-1 max-w-md text-[11px] font-light text-[var(--app-text-tertiary)]">{formsLoadError}</p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          className={softButtonClass}
                          onClick={() => void loadFormsForIntegration(selectedIntegration)}
                        >
                          Tentar novamente
                        </Button>
                      </div>
                    ) : wizardVisibleForms.length === 0 ? (
                      <div className="flex h-40 items-center justify-center text-[12px] font-light text-[var(--app-text-tertiary)]">
                        {forms.length === 0 ? "Nenhum formulário encontrado nesta página." : "Nenhum formulário corresponde ao filtro."}
                      </div>
                    ) : (
                      <div className="min-w-[760px]">
                        <div className="grid grid-cols-[120px_minmax(0,1fr)_96px_190px_96px_104px] items-center gap-3 px-3 pb-1.5 pt-1 text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">
                          <span>Status</span>
                          <span>Formulário</span>
                          <span>Perguntas</span>
                          <span>Quem recebe</span>
                          <span>Leads</span>
                          <span className="sr-only">Ação</span>
                        </div>
                        <div className="flex flex-col gap-1">
                          {wizardVisibleForms.map((form) => {
                            const existing = configuredByFormId.get(form.id);
                            const questionCount = form.questions?.length ?? 0;
                            const lastLead = existing ? relativeTime(existing.last_lead_at) : null;
                            return (
                              <div
                                key={form.id}
                                role="button"
                                tabIndex={0}
                                className={cn(
                                  "grid min-h-[58px] cursor-pointer grid-cols-[120px_minmax(0,1fr)_96px_190px_96px_104px] items-center gap-3 rounded-[6px] px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40",
                                  existing
                                    ? "bg-[var(--app-surface-solid)] hover:bg-[var(--app-surface-hover)]"
                                    : "bg-[var(--app-surface-solid)]/60 ring-1 ring-inset ring-[var(--app-border)] hover:bg-[var(--app-surface-solid)]",
                                  existing && !existing.is_active && "text-[var(--app-text-tertiary)]",
                                )}
                                onClick={() => openConfig(form, existing, selectedIntegration)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    openConfig(form, existing, selectedIntegration);
                                  }
                                }}
                              >
                                <div>
                                  {existing ? (
                                    <MetaStatusDot active={existing.is_active} />
                                  ) : (
                                    <span className="flex items-center gap-2 text-[12px] font-light text-[var(--app-text-tertiary)]">
                                      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full ring-[1.5px] ring-inset ring-[var(--app-text-tertiary)]" />
                                      Não configurado
                                    </span>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate text-[12px] font-normal" title={form.name}>{form.name}</p>
                                  <p className="truncate text-[11px] font-light text-[var(--app-text-tertiary)]">ID {form.id}</p>
                                </div>
                                <div>
                                  {questionCount > 0 ? (
                                    <span className="inline-flex h-5 items-center rounded-full bg-[var(--app-surface-soft)] px-2 text-[11px] font-light text-[var(--app-text-secondary)]">
                                      {questionCount} pergunta{questionCount === 1 ? "" : "s"}
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-[var(--app-text-tertiary)]">—</span>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  {existing ? renderRecipient(existing) : <span className="text-[11px] text-[var(--app-text-tertiary)]">—</span>}
                                </div>
                                <div>
                                  {existing ? (
                                    <>
                                      <p className="text-[12px] font-light tabular-nums">{(existing.leads_received ?? 0).toLocaleString("pt-BR")}</p>
                                      <p className="truncate text-[10px] font-light text-[var(--app-text-tertiary)]">{lastLead ?? "nenhum ainda"}</p>
                                    </>
                                  ) : (
                                    <span className="text-[11px] text-[var(--app-text-tertiary)]">—</span>
                                  )}
                                </div>
                                <div>
                                  <Button
                                    type="button"
                                    className={cn(
                                      "h-8 w-full rounded-[6px] px-2.5 text-[12px] shadow-none",
                                      existing
                                        ? "bg-[var(--app-surface-soft)] font-light text-[var(--app-text-primary)] hover:bg-[var(--app-surface-hover)]"
                                        : "bg-primary/50 font-normal text-white hover:bg-primary",
                                    )}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      openConfig(form, existing, selectedIntegration);
                                    }}
                                  >
                                    {existing ? "Editar" : <><Plus className="mr-1 h-3.5 w-3.5" />Configurar</>}
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </main>
          </div>
          <DialogFooter className="flex-row items-center gap-2 border-t border-[var(--app-border)] px-4 py-3 sm:justify-between sm:space-x-0">
            <p className="min-w-0 text-[11px] font-light text-[var(--app-text-tertiary)]">
              Nada muda na Meta: o Vimob só passa a receber os leads dos formulários configurados.
            </p>
            <Button type="button" variant="ghost" className={softButtonClass} onClick={() => setWizardOpen(false)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <MetaFormConfigDialog
        open={!!editing && editing.integration.organization_id === organizationId}
        onOpenChange={closeConfigDialog}
        form={editing?.form ?? null}
        config={editing?.config}
        questionLookup={editing?.questionLookup}
        integrationId={editing?.integration.id ?? ""}
        pageName={editing?.integration.page_name}
        instagramUsername={editing?.integration.instagram_username}
        isActive={liveEditingConfig?.is_active}
        toggleActivePending={toggleForm.isPending}
        onToggleActive={liveEditingConfig ? (nextActive) => {
          if (!nextActive) {
            setFormToDeactivate(liveEditingConfig);
            return;
          }
          toggleForm.mutate({
            formId: liveEditingConfig.form_id,
            integrationId: liveEditingConfig.integration_id,
            isActive: true,
          });
        } : undefined}
        onRequestDelete={liveEditingConfig ? () => setConfigToDelete(liveEditingConfig) : undefined}
        onBack={wizardOpen ? () => closeConfigDialog(false) : undefined}
      />
    </div>
  );
}
