import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsxRuntime from "react/jsx-runtime";
import ts from "typescript";

function loadComponent(path, dependencies = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: path,
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => dependencies[name] ?? {}, exports);
  return exports;
}

const format = loadComponent("./marketing-format.ts");
const dependencies = {
  react: { useMemo: (callback) => callback(), useState: (value) => [value === false ? true : value, () => {}] },
  "react/jsx-runtime": jsxRuntime,
  "lucide-react": { ChevronDown: () => null, ChevronRight: () => null },
  "@/lib/utils": { cn: (...classes) => classes.filter(Boolean).join(" ") },
  "./marketing-format": format,
  "./marketing-model": { allCreatives: () => [], rankPaidCreatives: () => [] },
  "./MarketingCreativeSpotlight": { MarketingBestCreatives: () => null, MarketingCreativeSpotlight: () => null },
  "./MarketingLeadsChart": { MarketingLeadsChart: () => null },
  "next/link": { default: ({ children }) => createElement("span", null, children) },
  "./marketing-ui": {
    CreativeImage: () => null,
    EmptyNote: ({ children }) => createElement("p", null, children),
    KpiCard: ({ label, value, note }) => createElement("div", null, label, value, note),
    KpiRow: ({ children }) => createElement("div", null, children),
    PANEL_SOFT: "neutral-cell",
    Panel: ({ title, aside, children }) => createElement("section", null, title, aside, children),
    StatTile: ({ label, value, note }) => createElement("div", null, label, value, note),
    StatusPill: () => null,
    ProviderBadge: () => null,
    SEGMENT_COLORS: ["orange"],
    SegmentedBar: () => null,
  },
};

const { MarketingCampaignsTab } = loadComponent("./MarketingCampaignsTab.tsx", dependencies);
const { MarketingAcquisitionTab } = loadComponent("./MarketingAcquisitionTab.tsx", dependencies);
const { MarketingOverviewTab } = loadComponent("./MarketingOverviewTab.tsx", dependencies);

function makeModel(restricted, extraSummary) {
  const metrics = { currency: "BRL", spend: 91.8, leads_count: 3, qualified_count: 2 };
  const ad = { ...metrics, ad_id: "ad", ad_name: "Anúncio", cpl: restricted ? null : 12.1 };
  const adset = { ...metrics, adset_id: "adset", adset_name: "Conjunto", cpl: restricted ? null : 14.3, ads: [ad] };
  const campaign = {
    ...metrics,
    campaign_id: "campaign",
    campaign_name: "Campanha",
    crm_attributed_leads: 3,
    reported_results: 10,
    capture_gap: 7,
    cpl: restricted ? null : 13.05,
    cpql: restricted ? null : 41.11,
    adsets: [adset],
  };
  const summary = {
    currency: "BRL",
    totalSpend: 91.8,
    crmAttributedLeads: 3,
    reportedResults: 10,
    metaReportedLeads: 8,
    metaReportedConversations: 2,
    captureGap: 7,
    totalContacted: 2,
    totalResponded: 2,
    totalQualified: 2,
    totalWon: 1,
    crmSalesCount: null,
    crmAttributedSales: null,
    avgCpl: restricted ? null : 27.45,
    cpql: restricted ? null : 42.22,
    cac: restricted ? null : 65.5,
    ...extraSummary,
  };
  return { insightsQuery: { data: { summary, dailyData: [] } }, dateRange: {}, campaigns: [campaign], campaignMetrics: { activeCampaigns: 1 } };
}

function renderTab(component, restricted, extraSummary) {
  return renderToStaticMarkup(createElement(component, { model: makeModel(restricted, extraSummary), tabHrefs: {} })).replaceAll("\u00a0", " ");
}

test("métricas mantêm centavos e exibem os custos devolvidos pela API", () => {
  const html = renderTab(MarketingCampaignsTab, false);
  for (const value of ["91,80", "13,05", "41,11", "27,45", "42,22", "12,10", "14,30"]) {
    assert.ok(html.includes(`R$ ${value}`), `valor ausente: R$ ${value}`);
  }
});

test("escopos restritos mantêm custos do CRM indisponíveis em todos os níveis", () => {
  for (const tab of [MarketingCampaignsTab, MarketingAcquisitionTab]) {
    const html = renderTab(tab, true);
    assert.match(html, /R\$ 91,80/);
    assert.doesNotMatch(html, /R\$ (30,60|45,90)/);
  }
});

test("comparação de resultados preserva as duas origens e não afirma perda de leads", () => {
  const html = renderTab(MarketingAcquisitionTab, false);
  assert.match(html, /Diferença a conferir \(7\)/);
  assert.match(html, /10 resultados da Meta/);
  assert.doesNotMatch(html, /não chegaram|chegada no crm|meta e google/i);
  assert.doesNotMatch(html, /falha confirmada|bg-destructive/);
});

test("somente falhas terminais dos IDs conciliados recebem destaque", () => {
  const model = makeModel(false);
  model.insightsQuery.data.dataQuality = { formReconciliationCoverage: "retained_signed_receipts_with_known_campaign" };
  model.campaigns[0].formReconciliation = {
    knownIds: 7, matchedIds: 3, pendingIds: 2, indeterminateIds: 1, terminalUnmatchedIds: 1,
  };
  const render = () => renderToStaticMarkup(createElement(MarketingAcquisitionTab, { model }));
  assert.match(render(), /3 de 7 IDs no CRM/);
  assert.match(render(), /2 em processamento/);
  assert.match(render(), /1 em conferência/);
  assert.match(render(), /text-destructive">1 com falha confirmada/);

  model.campaigns[0].formReconciliation.indeterminateIds = 2;
  model.campaigns[0].formReconciliation.terminalUnmatchedIds = 0;
  assert.doesNotMatch(render(), /falha confirmada|bg-destructive/);
});

test("visão geral separa conversas da Meta e leads do CRM, com zero medido e compatibilidade legada", () => {
  const legacy = renderTab(MarketingOverviewTab, false);
  assert.match(legacy, /Conversas da Meta/);
  assert.doesNotMatch(legacy, /Formulários confirmados no CRM|Leads de WhatsApp pago no CRM/);

  const current = renderTab(MarketingOverviewTab, false, { crmConfirmedFormLeads: 3, crmPaidWhatsAppLeads: 0 });
  assert.match(current, /Formulários confirmados no CRM<\/span><span[^>]*>3<\/span>/);
  assert.match(current, /Leads de WhatsApp pago no CRM<\/span><span[^>]*>0<\/span>/);
});

test("destaca Leads e CPL e preserva as demais colunas nas duas tabelas", () => {
  for (const tab of [MarketingOverviewTab, MarketingCampaignsTab]) {
    const html = renderTab(tab, false);
    assert.match(html, /<th class="[^"]*neutral-cell[^"]*">Leads<\/th>/);
    assert.match(html, /<th class="[^"]*neutral-cell[^"]*">CPL real<\/th>/);
    assert.match(html, /<th class="[^"]*">Vendas no período<\/th>/);
    assert.match(html, /<th class="[^"]*">Custo por qualif\.<\/th>/);
    assert.match(html, /overflow-x-auto/);
  }
});

test("visão geral divide os criativos em duas colunas intermediárias", () => {
  const html = renderTab(MarketingOverviewTab, false);
  assert.match(html, /<aside class="grid min-w-0 items-start gap-3 md:grid-cols-2 xl:grid-cols-1">/);
});
