import { useMemo } from "react";

import { cn } from "@/lib/utils";

import { formatCompact, formatCount, formatMoney, formatPercent, percentOf, ratio } from "./marketing-format";
import type { MarketingModel } from "./marketing-model";
import { EmptyNote, KpiCard, KpiRow, Panel, ProviderBadge, StatTile } from "./marketing-ui";

const TH = "whitespace-nowrap px-2 pb-2 text-right text-[12px] font-light text-[var(--app-text-secondary)]";
const TD = "whitespace-nowrap px-2 py-2.5 text-right text-[12px] font-light tabular-nums text-[var(--app-text-primary)]";
const STAGE_COLORS = ["bg-primary/25", "bg-primary/40", "bg-primary/60", "bg-primary", "bg-[var(--app-text-primary)]"];

export function MarketingAcquisitionTab({ model }: { model: MarketingModel }) {
  const { summary, dataQuality } = model.insightsQuery.data!;
  const currency = summary.currency;
  const leads = summary.crmAttributedLeads;
  const stages = [
    { label: "Leads no CRM", value: leads, previous: null, cost: summary.avgCpl },
    { label: "Contatados", value: summary.totalContacted, previous: leads, cost: summary.avgCpl === null ? null : ratio(summary.totalSpend, summary.totalContacted) },
    { label: "Respondidos", value: summary.totalResponded, previous: summary.totalContacted, cost: summary.avgCpl === null ? null : ratio(summary.totalSpend, summary.totalResponded) },
    { label: "Qualificados", value: summary.totalQualified, previous: summary.totalResponded, cost: summary.cpql },
    { label: "Vendas", value: summary.totalWon, previous: summary.totalQualified, cost: summary.cac },
  ];
  const campaigns = useMemo(() => [...model.campaigns].sort((a, b) => b.reported_results - a.reported_results), [model.campaigns]);
  const showsFormReconciliation = dataQuality?.formReconciliationCoverage === "retained_signed_receipts_with_known_campaign";

  return (
    <div className="space-y-3">
      <KpiRow>
        <KpiCard label="Leads no CRM" value={formatCount(leads)} note={`${formatCount(summary.reportedResults)} resultados da Meta`} />
        <KpiCard label="Taxa de resposta" value={formatPercent(summary.responseRate)} note={`${formatCount(summary.totalResponded)} responderam`} />
        <KpiCard label="Taxa de qualificação" value={formatPercent(summary.qualificationRate)} note={`${formatCount(summary.totalQualified)} de ${formatCount(leads)} leads`} />
        <KpiCard label="Conversão dos leads do período" value={formatPercent(summary.conversionRate)} note={`${formatCount(summary.totalWon)} ganhos do funil`} />
      </KpiRow>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="Da impressão à venda" aside={`${formatMoney(summary.totalSpend, currency)} investidos`}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <StatTile label="Impressões" value={formatCompact(summary.totalImpressions)} note={`CPM ${formatMoney(summary.cpm, currency)}`} />
            <StatTile label="Cliques no link" value={formatCount(summary.totalLinkClicks)} note={`${formatPercent(percentOf(summary.totalLinkClicks, summary.totalImpressions))} das impressões`} />
            <StatTile label="Resultados da Meta" value={formatCount(summary.reportedResults)} note="Formulários e conversas" />
          </div>
          <ul className="mt-4 space-y-1.5">
            {stages.map((stage, index) => (
              <li key={stage.label} className="grid grid-cols-[84px_minmax(0,1fr)_112px] items-center gap-3 text-[12px] font-light sm:grid-cols-[110px_minmax(0,1fr)_140px]">
                <span className="truncate text-[var(--app-text-secondary)]">{stage.label}</span>
                <span className="flex h-9 justify-center">
                  <span
                    className={cn("flex h-full min-w-1.5 items-center justify-center rounded-[4px] tabular-nums", STAGE_COLORS[index], index >= 3 ? "text-white dark:text-[var(--app-background)]" : "text-[var(--app-text-primary)]")}
                    style={{ width: `${percentOf(stage.value, leads || stage.value) ?? 0}%` }}
                  >
                    {(percentOf(stage.value, leads) ?? 0) >= 8 ? formatCount(stage.value) : ""}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block truncate text-[var(--app-text-primary)]">{stage.previous === null ? "Base do CRM" : `${formatPercent(percentOf(stage.value, stage.previous))} da etapa`}</span>
                  <span className="block text-[10px] text-[var(--app-text-tertiary)]">{stage.cost === null ? "—" : `${formatMoney(stage.cost, currency)} cada`}</span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        <div className="grid gap-3">
          <Panel title="Quem responde rápido qualifica mais">
            <EmptyNote>Depende do cruzamento com o tempo de resposta, ainda fora desta versão.</EmptyNote>
          </Panel>
          <Panel title="Motivos de perda" aside={`${formatCount(summary.totalLost)} perdidos`}>
            <EmptyNote>Depende do cruzamento com os motivos do CRM, ainda fora desta versão.</EmptyNote>
          </Panel>
        </div>
      </div>
      {summary.crmSalesCount !== null && summary.crmAttributedSales !== null ? (
        <Panel title="Vendas no CRM" aside="Pela data de fechamento">
          <div className="grid gap-2 sm:grid-cols-3">
            <StatTile label="Vendas no período" value={formatCount(summary.crmSalesCount)} />
            <StatTile label="Atribuídas a campanhas" value={formatCount(summary.crmAttributedSales)} />
            <StatTile label="Sem campanha atribuída" value={formatCount(summary.crmSalesCount - summary.crmAttributedSales)} />
          </div>
        </Panel>
      ) : null}
      <Panel title="Meta e CRM por campanha" aside={`Diferença a conferir (${formatCount(summary.captureGap)})`}>
        {showsFormReconciliation ? (
          <p className="mb-2 text-[11px] leading-4 text-[var(--app-text-secondary)]">
            A conferência por ID cobre formulários com recebimento registrado no Vimob e campanha identificada. As diferenças de totais são exibidas separadamente.
          </p>
        ) : null}
        {campaigns.length === 0 ? (
          <EmptyNote>Nenhuma campanha no período.</EmptyNote>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse">
              <thead>
                <tr className="border-b border-[var(--app-border)]">
                  <th className={cn(TH, "pl-0 text-left")}>Campanha</th>
                  {["Resultados da Meta", "Leads no CRM", "Diferença a conferir", "Investido", "CPL real", "Qualificados", "Custo por qualif.", "Vendas no período"].map((label) => (
                    <th key={label} className={TH}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {campaigns.map((campaign) => {
                  const forms = showsFormReconciliation ? campaign.formReconciliation : null;
                  return (
                  <tr key={campaign.campaign_id} className={cn("border-b border-[var(--app-border)]", forms && forms.terminalUnmatchedIds > 0 && "bg-destructive/5")}>
                    <td className={cn(TD, "max-w-[260px] pl-0 text-left")}>
                      <span className="flex items-center gap-2">
                        <ProviderBadge />
                        <span className="truncate" title={campaign.campaign_name}>{campaign.campaign_name}</span>
                      </span>
                    </td>
                    <td className={TD}>{formatCount(campaign.reported_results)}</td>
                    <td className={TD}>{formatCount(campaign.crm_attributed_leads)}</td>
                    <td className={TD}>
                      {formatCount(campaign.capture_gap)}
                      {forms && forms.knownIds > 0 ? (
                        <div className="mt-0.5 space-y-0.5 text-[10px] text-[var(--app-text-secondary)]">
                          <p>{formatCount(forms.matchedIds)} de {formatCount(forms.knownIds)} IDs no CRM</p>
                          {forms.pendingIds > 0 ? <p>{formatCount(forms.pendingIds)} em processamento</p> : null}
                          {forms.indeterminateIds > 0 ? <p>{formatCount(forms.indeterminateIds)} em conferência</p> : null}
                          {forms.terminalUnmatchedIds > 0 ? (
                            <p className="font-medium text-destructive">{formatCount(forms.terminalUnmatchedIds)} com falha confirmada</p>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                    <td className={TD}>{formatMoney(campaign.spend, campaign.currency)}</td>
                    <td className={TD}>{formatMoney(campaign.cpl, campaign.currency)}</td>
                    <td className={TD}>{formatCount(campaign.qualified_count)}</td>
                    <td className={TD}>{formatMoney(campaign.cpql, campaign.currency)}</td>
                    <td className={TD}>{formatCount(campaign.sales_count)}</td>
                  </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className={cn(TD, "pl-0 text-left")}>Total</td>
                  <td className={TD}>{formatCount(summary.reportedResults)}</td>
                  <td className={TD}>{formatCount(leads)}</td>
                  <td className={TD}>{formatCount(summary.captureGap)}</td>
                  <td className={TD}>{formatMoney(summary.totalSpend, currency)}</td>
                  <td className={TD}>{formatMoney(summary.avgCpl, currency)}</td>
                  <td className={TD}>{formatCount(summary.totalQualified)}</td>
                  <td className={TD}>{formatMoney(summary.cpql, currency)}</td>
                  <td className={TD}>{formatCount(summary.crmAttributedSales)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
