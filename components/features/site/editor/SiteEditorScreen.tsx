"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

import { AppLayout } from "@/components/shared/layout/AppLayout";
import { DomainConnectionGuide } from "@/components/features/site/DomainConnectionGuide";
import { editorialSerifVariableClassName } from "@/lib/site/editorial-fonts";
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
import { useAuth } from "@/contexts/AuthContext";
import {
  useCreateOrganizationSite,
  useOrganizationSite,
  useUpdateSiteAsset,
  useUpdateOrganizationSite,
} from "@/hooks/use-organization-site";
import { useInfiniteProperties } from "@/hooks/use-properties";
import { useSiteAnalytics, useSiteAnalyticsDetailed } from "@/hooks/use-site-analytics";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { canManageOrganization } from "@/lib/access/organization";
import { VimobAPIError } from "@/lib/api/vimob-error";
import { getCloudflareWorkerCode } from "@/lib/site/cloudflare-worker";
import { getSitePublicUrl } from "@/lib/site/site-publication";
import { cn } from "@/lib/utils";

import { editSiteDraft, prepareSiteEditorSave, siteToEditorForm, type SiteEditorDraft } from "./site-editor-draft";
import { findSiteAddressError, getSavedSitePublication, getSiteAddressSaveError, type SiteAddressError } from "./site-editor-publication";
import type { ExtendedOrganizationSite, SiteFormPatch, SiteSectionProps } from "./site-editor-types";
import { B, B_P, Badge, LBL, SI, SS, Svg } from "./site-editor-ui";
import { AboutStep, ContactStep, FormStep, GeneralStep, HomeStep, ModelStep, PurposesSection, SeoStep } from "./SiteEditorSections";
import { MenuSection, SearchFiltersSection } from "./SiteEditorLists";
import { SiteEditorPreview } from "./SiteEditorPreview";

/* ---------------------------------------------------------------- steps */

type StepId = "general" | "appearance" | "home" | "search" | "form" | "about" | "contact" | "menu" | "seo";

const STEPS: ReadonlyArray<{ id: StepId; label: string; sub: string; icon: string; tourId: string; isNew?: boolean }> = [
  { id: "general", label: "Geral", sub: "Situação, endereço e logos", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18", tourId: "site-general-settings" },
  { id: "appearance", label: "Modelo e cores", sub: "Layout do site e paleta", icon: "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z", tourId: "site-appearance-settings" },
  { id: "home", label: "Página inicial", sub: "Capa e seções", icon: "M3 10 12 3l9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z", tourId: "site-home-settings" },
  { id: "search", label: "Imóveis e busca", sub: "Abas e filtros", icon: "M3 5h18l-7 8v6l-4-2v-4z", tourId: "site-search-settings" },
  { id: "form", label: "Formulário e leads", sub: "Quem recebe e o que pedir", icon: "M4 3h16v18H4zM8 8h8M8 12h8M8 16h5", tourId: "site-form-settings", isNew: true },
  { id: "about", label: "Sobre", sub: "História, números e diferenciais", icon: "M12 8h.01M12 11v5M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", tourId: "site-about-settings" },
  { id: "contact", label: "Contato e redes", sub: "Canais e redes sociais", icon: "M4 4h16v16H4zM4 4l8 8 8-8", tourId: "site-contact-settings" },
  { id: "menu", label: "Menu", sub: "Links do topo do site", icon: "M4 6h16M4 12h16M4 18h16", tourId: "site-menu-settings-panel" },
  { id: "seo", label: "SEO e rastreamento", sub: "Google, pixels e scripts", icon: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5", tourId: "site-seo-settings" },
];
/** Old links (?tab=social) keep working. */
const LEGACY: Record<string, StepId> = { social: "contact" };

function normalizeStep(value: string | null): StepId {
  if (!value) return "general";
  if (LEGACY[value]) return LEGACY[value];
  return STEPS.some((step) => step.id === value) ? (value as StepId) : "general";
}

const NUMBER = new Intl.NumberFormat("pt-BR");
function last30Days() {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 29);
  from.setHours(0, 0, 0, 0);
  return { from, to };
}

/* ---------------------------------------------------------------- page */

export default function SiteEditorScreen() {
  const { activeOrganization } = useAuth();
  return <SiteEditor key={activeOrganization.organizationId} />;
}

function SiteEditor() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { activeOrganization, isSuperAdmin, userOrganizations } = useAuth();
  const { hasPermission } = useUserPermissions();
  const { data: rawSite, isLoading, isError, refetch } = useOrganizationSite();
  const organizationId = activeOrganization.organizationId;
  const site = rawSite && rawSite.organization_id === organizationId ? rawSite as ExtendedOrganizationSite : null;
  const createSite = useCreateOrganizationSite();
  const updateSite = useUpdateOrganizationSite();
  const updateAsset = useUpdateSiteAsset();
  const [range] = useState(last30Days);
  const analytics = useSiteAnalytics(range.from, range.to);
  const analyticsDetailed = useSiteAnalyticsDetailed(range.from, range.to);
  const published = useInfiniteProperties(undefined, 1, { published_on_site: "true" });

  const memberRole = userOrganizations.find((org) => org.organization_id === organizationId)?.member_role;
  const canManage = canManageOrganization({ isSuperAdmin, memberRole }) || hasPermission("settings_site");

  const [edit, setEdit] = useState<{ siteId: string; draft: SiteEditorDraft } | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [unpublishOpen, setUnpublishOpen] = useState(false);
  const [addressError, setAddressError] = useState<SiteAddressError | null>(null);
  const savingRef = useRef(false);

  const step = normalizeStep(searchParams.get("tab"));
  const guideOpen = searchParams.get("view") === "domain-guide";
  const goTo = (id: StepId) => router.replace(id === "general" ? "/settings/site" : `/settings/site?tab=${id}`, { scroll: false });

  const baseline = useMemo(() => (site ? siteToEditorForm(site) : null), [site]);
  const draft = site && edit?.siteId === site.id ? edit.draft : undefined;
  const form = baseline ? { ...baseline, ...draft?.values } : null;
  const dirty = Boolean(draft && Object.keys(draft.values).length > 0);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (patch: SiteFormPatch) => {
    if (!canManage || !site || !baseline || savingRef.current) return;
    setJustSaved(false);
    if ("subdomain" in patch || "custom_domain" in patch || "is_active" in patch) setAddressError(null);
    setEdit((current) => ({
      siteId: site.id,
      draft: editSiteDraft(current?.siteId === site.id ? current.draft : undefined, baseline, patch),
    }));
  };
  const saveAsset: SiteSectionProps["saveAsset"] = async (type, file) => {
    if (!canManage || !site || savingRef.current) return;
    savingRef.current = true;
    try {
      await updateAsset.mutateAsync({ type, file });
    } finally {
      savingRef.current = false;
    }
  };

  const saveSite = async (): Promise<boolean> => {
    if (!canManage || !site || !draft || !dirty || savingRef.current) return false;
    savingRef.current = true;
    setIsSaving(true);
    try {
      const latest = await refetch();
      if (latest.isError || latest.data?.id !== site.id || latest.data.organization_id !== organizationId) {
        toast.error("Não foi possível confirmar a versão atual do site. Tente novamente.");
        return false;
      }
      const latestForm = siteToEditorForm(latest.data);
      const plan = prepareSiteEditorSave(latest.data, latestForm, draft);
      if (plan.status === "conflict") {
        toast.error("Outra edição alterou os mesmos campos. Você pode carregar os valores atuais e manter o restante do rascunho.", {
          action: {
            label: "Carregar valores atuais",
            onClick: () => setEdit((current) => current?.draft === draft ? {
              ...current,
              draft: editSiteDraft(draft, latestForm, Object.fromEntries(plan.fields.map((field) => [field, latestForm[field]]))),
            } : current),
          },
        });
        return false;
      }
      if (plan.status === "invalid") {
        toast.error(plan.message);
        return false;
      }
      if (Object.keys(plan.payload).length > 0) {
        const invalidAddress = findSiteAddressError(latest.data, plan.payload);
        if (invalidAddress) {
          setAddressError(invalidAddress);
          goTo("general");
          return false;
        }
        const saved = await updateSite.mutateAsync(plan.payload);
        queryClient.setQueryData(["organization-site", organizationId], saved);
      }
      setEdit(null);
      setJustSaved(true);
      return true;
    } catch (error) {
      const invalidAddress = error instanceof VimobAPIError ? getSiteAddressSaveError(error.code) : null;
      if (invalidAddress) {
        setAddressError(invalidAddress);
        goTo("general");
      }
      return false;
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };
  const handleSave = () => {
    if (site?.is_active && form && !form.is_active) {
      setUnpublishOpen(true);
      return;
    }
    void saveSite();
  };

  /* ---------- states before the page */

  if (isLoading || (site && !form)) {
    return (
      <PageShell>
        <div className="flex flex-col gap-3 p-7">
          <div className="h-10 w-72 animate-pulse rounded-[8px] bg-[#f4f5f6] dark:bg-white/[.04]" />
          <div className="h-[72px] animate-pulse rounded-[8px] bg-[#f4f5f6] dark:bg-white/[.04]" />
          <div className="h-[480px] animate-pulse rounded-[8px] bg-[#f4f5f6] dark:bg-white/[.04]" />
        </div>
      </PageShell>
    );
  }
  if (!canManage) {
    return <PageShell><Notice title="Acesso restrito" text="As configurações do site estão disponíveis apenas para administradores." /></PageShell>;
  }
  if (isError && !site) {
    return (
      <PageShell>
        <Notice title="Não foi possível carregar seu site" text="Seu site não foi removido. Tivemos um problema ao consultar as configurações agora.">
          <button type="button" className={B} onClick={() => void refetch()}>Tentar novamente</button>
        </Notice>
      </PageShell>
    );
  }
  if (!site || !form) {
    return (
      <PageShell>
        <div data-tour="site-create-card">
          <Notice title="Crie o site da sua imobiliária" text="Seus imóveis aparecem no site e os contatos viram leads no CRM automaticamente.">
            <button type="button" data-tour="site-create-button" className={B_P} disabled={createSite.isPending} onClick={() => void createSite.mutateAsync({ is_active: false }).catch(() => undefined)}>
              {createSite.isPending ? "Criando…" : "Começar configuração"}
            </button>
          </Notice>
        </div>
      </PageShell>
    );
  }

  /* ---------- page */

  const index = STEPS.findIndex((item) => item.id === step);
  const ed = form.site_theme === "editorial";
  const publication = getSavedSitePublication(site);
  const vimobUrl = getSitePublicUrl({ customDomain: "", domainVerified: false, subdomain: form.subdomain });
  const domain = site.custom_domain?.trim() || "";
  const savedVimobUrl = getSitePublicUrl({ subdomain: site.subdomain });
  const canEdit = canManage && !isSaving && !updateAsset.isPending;
  const sectionProps: SiteSectionProps = { site, form, set, canManage: canEdit, saveAsset };
  const kpiNumber = (value: number | undefined, loading: boolean) => (typeof value === "number" ? NUMBER.format(value) : loading ? "…" : "—");
  const strip = (url: string | null) => (url || "").replace(/^https?:\/\//, "").replace(/\/$/, "");

  return (
    <PageShell>
      <div data-tour="site-settings" className={cn(editorialSerifVariableClassName, "flex min-h-full flex-col")}>
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3 px-7 pb-[18px] pt-[22px] max-[760px]:px-4">
          <div className="flex min-w-0 flex-[1_1_320px] items-center gap-3">
            <span className={SI} style={{ width: 40, height: 40, borderRadius: 8 }}>
              <Svg size={18}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></Svg>
            </span>
            <div className="min-w-0">
              <p className={SS}>Configurações › Site</p>
              <h1 className="m-0 mt-[2px] truncate text-[14px] font-normal">Site da {form.site_title.trim() || "imobiliária"}</h1>
            </div>
            <Badge tone={publication.tone}>{publication.label}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {dirty ? <span className={cn(SS, "!text-[#b3330f] dark:!text-[#ff8a73]")}>Alterações não salvas</span> : null}
            {publication.url ? (
              <a data-tour="site-preview" href={publication.url} target="_blank" rel="noopener noreferrer" className={B}>
                <Svg size={14}><path d="M14 3h7v7M10 14 21 3M21 14v7H3V3h7" /></Svg> Ver site
              </a>
            ) : (
              <button type="button" data-tour="site-preview" className={B} disabled title="Publique o site para abrir">
                <Svg size={14}><path d="M14 3h7v7M10 14 21 3M21 14v7H3V3h7" /></Svg> Ver site
              </button>
            )}
            <button type="button" data-tour="site-save-button" className={B_P} disabled={!canEdit || !dirty} onClick={handleSave}>
              <Svg><path d="M20 6 9 17l-5-5" /></Svg> {isSaving ? "Salvando…" : justSaved && !dirty ? "Salvo" : "Salvar alterações"}
            </button>
          </div>
        </header>

        <div className="flex flex-wrap gap-[10px] px-7 pb-5 max-[760px]:px-4">
          <Kpi label="Visitas · 30 dias" value={kpiNumber(analytics.data?.uniqueSessions, analytics.isLoading)} help="Dados do painel do site" />
          <Kpi label="Leads do site · 30 dias" value={kpiNumber(analyticsDetailed.data?.siteLeads, analyticsDetailed.isLoading)} help="Formulário e WhatsApp" />
          <Kpi label="Imóveis publicados" value={kpiNumber(published.data?.pages[0]?.totalCount, published.isLoading)} help="Com “mostrar no site” ligado" />
          <Kpi
            label="Domínio"
            value={domain ? domain.replace(/^www\./, "") : strip(savedVimobUrl) || "Endereço Vimob"}
            help={domain && site.domain_verified ? "Domínio próprio verificado" : domain ? "Aguardando verificação" : "Sem domínio próprio"}
          />
        </div>

        <div className="flex flex-1 flex-wrap items-start gap-5 px-7 pb-7 max-[760px]:px-4">
          <nav data-tour="site-settings-menu" aria-label="Seções" className="min-w-0 max-w-[230px] flex-[1_1_200px] max-[760px]:max-w-full max-[760px]:basis-full">
            <div className="flex flex-col gap-[2px] max-[760px]:flex-row max-[760px]:overflow-x-auto" role="tablist" aria-orientation="vertical">
              {STEPS.map((item) => {
                const on = item.id === step;
                return (
                  <button
                    key={item.id}
                    id={`site-tab-${item.id}`}
                    data-tour={`site-tab-${item.id}`}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    aria-controls={`site-panel-${item.id}`}
                    onClick={() => goTo(item.id)}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-[10px] rounded-[8px] border-0 bg-transparent px-[10px] py-[9px] text-left text-[#454545] dark:text-[var(--app-text-secondary)] max-[760px]:w-auto max-[760px]:shrink-0",
                      on && "bg-[#f4f5f6] text-[#151515] dark:bg-white/[.06] dark:text-[var(--app-text-primary)]",
                    )}
                  >
                    <span className={cn(SI, "h-[26px] w-[26px]", !on && "bg-[rgba(15,23,42,.18)] dark:bg-white/15")}>
                      <Svg size={14}><path d={item.icon} /></Svg>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-[6px] whitespace-nowrap text-[12px]">
                        {item.label}
                        {item.isNew ? <Badge tone="o" dot={false} className="h-4 px-[6px] text-[9px]">Novo</Badge> : null}
                      </span>
                      <span className={cn(SS, "block max-[760px]:hidden")}>{item.sub}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>

          <main
            id={`site-panel-${step}`}
            role="tabpanel"
            aria-labelledby={`site-tab-${step}`}
            data-tour={STEPS[index].tourId}
            className="flex min-w-0 flex-[999_1_520px] flex-col gap-[14px]"
          >
            {step === "general" ? (
              guideOpen ? (
                <DomainConnectionGuide
                  site={site}
                  domain={form.custom_domain}
                  canManage={canEdit}
                  workerCode={site.domain_verification_token ? getCloudflareWorkerCode(site.domain_verification_token) : ""}
                  onDomainChange={(customDomain) => set({ custom_domain: customDomain })}
                  onBack={() => router.replace("/settings/site", { scroll: false })}
                />
              ) : (
                <GeneralStep
                  {...sectionProps}
                  vimobAddress={strip(vimobUrl) || "seu-endereco.vimob"}
                  addressError={addressError}
                  onOpenGuide={() => router.replace("/settings/site?view=domain-guide", { scroll: false })}
                />
              )
            ) : null}
            {step === "appearance" ? <ModelStep {...sectionProps} /> : null}
            {step === "home" ? <HomeStep {...sectionProps} /> : null}
            {step === "search" ? <><PurposesSection /><SearchFiltersSection canManage={canEdit} isEditorial={ed} /></> : null}
            {step === "form" ? <FormStep {...sectionProps} /> : null}
            {step === "about" ? <AboutStep {...sectionProps} /> : null}
            {step === "contact" ? <ContactStep {...sectionProps} /> : null}
            {step === "menu" ? <MenuSection canManage={canEdit} isEditorial={ed} /> : null}
            {step === "seo" ? (
              <SeoStep
                {...sectionProps}
                googleUrl={strip(publication.url || savedVimobUrl).replace(/^www\./, "") || "suaimobiliaria.com.br"}
                searchConsoleOk={Boolean(site.google_search_console_verification)}
                onOpenIntegration={(integration) => router.push(`/settings?tab=integrations&integration=${integration}`)}
              />
            ) : null}

            <div className="flex flex-wrap justify-between gap-2">
              <button type="button" className={B} disabled={index === 0} onClick={() => goTo(STEPS[Math.max(0, index - 1)].id)}>Voltar</button>
              <button type="button" className={cn(B, "bg-[#f4f5f6] dark:bg-white/[.04]")} disabled={index === STEPS.length - 1} onClick={() => goTo(STEPS[Math.min(STEPS.length - 1, index + 1)].id)}>
                {index < STEPS.length - 1 ? `Próxima: ${STEPS[index + 1].label}` : "Última seção"}
              </button>
            </div>
          </main>

          <SiteEditorPreview form={form} heroImage={site.hero_image_url} />
        </div>
      </div>

      <AlertDialog open={unpublishOpen} onOpenChange={(open) => { if (!open && isSaving) return; setUnpublishOpen(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Retirar o site do ar?</AlertDialogTitle>
            <AlertDialogDescription>O site deixará de ficar público assim que as alterações forem salvas. Você poderá publicá-lo novamente depois.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSaving}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={isSaving}
              onClick={(event) => { event.preventDefault(); void saveSite().then((ok) => { if (ok) setUnpublishOpen(false); }); }}
            >
              {isSaving ? "Salvando…" : "Retirar do ar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}

/* ---------------------------------------------------------------- page pieces */

function PageShell({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <AppLayout title="Configurações do site">
      <div className="min-h-full rounded-[8px] bg-white text-[12px] font-light leading-[normal] text-[#151515] antialiased dark:bg-[var(--app-surface-solid)] dark:text-[var(--app-text-primary)]">
        {children}
      </div>
    </AppLayout>
  );
}

function Kpi({ label, value, help }: Readonly<{ label: string; value: ReactNode; help: string }>) {
  return (
    <div className="min-w-0 flex-[1_1_170px] rounded-[8px] bg-[#f4f5f6] px-[14px] py-3 dark:bg-white/[.04]">
      <span className={LBL}>{label}</span>
      <b className="mb-[2px] mt-1 block truncate text-[15px] font-normal">{value}</b>
      <span className={SS}>{help}</span>
    </div>
  );
}

function Notice({ title, text, children }: Readonly<{ title: string; text: string; children?: ReactNode }>) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      <span className={SI} style={{ width: 40, height: 40, borderRadius: 8 }}>
        <Svg size={18}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></Svg>
      </span>
      <h1 className="m-0 text-[14px] font-normal">{title}</h1>
      <p className={cn(SS, "max-w-md")}>{text}</p>
      {children}
    </div>
  );
}
