'use client';

import { AppLayout } from '@/components/shared/layout/AppLayout';
import { SiteAnalyticsTab } from '@/components/features/site/SiteAnalyticsTab';
import type { SiteTab, SiteTabHrefs } from '@/components/features/site/dashboard/site-dashboard-tabs';
import { getSavedSitePublication } from '@/components/features/site/editor/site-editor-publication';
import { B, Badge, SI, SS, Svg } from '@/components/features/site/editor/site-editor-ui';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationSite } from '@/hooks/use-organization-site';

/** Cabeçalho do protótipo aprovado: bloco do ícone, situação do site e atalho "Ver site". */
function SiteDashboardHeader() {
  const { activeOrganization } = useAuth();
  const { data: rawSite } = useOrganizationSite();
  const site = rawSite && rawSite.organization_id === activeOrganization.organizationId ? rawSite : null;
  const publication = site ? getSavedSitePublication(site) : null;

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3 pb-4">
      <div className="flex min-w-0 flex-[1_1_280px] items-center gap-3">
        <span className={SI} style={{ width: 40, height: 40, borderRadius: 8 }} aria-hidden="true">
          <Svg size={18}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></Svg>
        </span>
        <div className="min-w-0">
          <h1 className="m-0 truncate text-[14px] font-normal text-[var(--app-text-primary)]">Dashboard do site</h1>
          <p className={SS}>Como o site da imobiliária está trazendo visitas e leads.</p>
        </div>
        {publication ? <Badge tone={publication.tone}>{publication.label}</Badge> : null}
      </div>
      {publication?.url ? (
        <a href={publication.url} target="_blank" rel="noopener noreferrer" className={B}>
          <Svg size={14}><path d="M14 3h7v7M10 14 21 3M21 14v7H3V3h7" /></Svg> Ver site
        </a>
      ) : null}
    </header>
  );
}

export default function SiteDashboardScreen({
  activeTab,
  tabHrefs,
}: {
  activeTab: SiteTab;
  tabHrefs: SiteTabHrefs;
}) {
  return (
    <AppLayout title="Site" borderless>
      <div className="dashboard-site min-w-0 w-full pb-8 sm:pt-1">
        <SiteDashboardHeader />
        <SiteAnalyticsTab activeTab={activeTab} tabHrefs={tabHrefs} />
      </div>
    </AppLayout>
  );
}
