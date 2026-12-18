import type { ContactExportFilters } from '@/lib/export-contacts';

const filterLabels: Partial<Record<keyof ContactExportFilters, string>> = {
  search: 'Busca', teamId: 'Equipe', pipelineId: 'Pipeline', stageId: 'Estágio',
  assigneeId: 'Responsável', unassigned: 'Sem responsável', tagIds: 'Tags', tagId: 'Tag',
  source: 'Origem', pageId: 'Página', campaignId: 'Campanha', campaignIds: 'Campanhas',
  adSetId: 'Conjunto', adId: 'Anúncio', dealStatus: 'Status do negócio',
  propertyId: 'Imóvel', propertyDealType: 'Modalidade do imóvel',
  propertyPortfolioType: 'Categoria do imóvel', propertyTypeName: 'Tipo de imóvel',
  customDateField: 'Campo de data', customDateFrom: 'Campo de data: de', customDateTo: 'Campo de data: até',
  createdFrom: 'Data inicial', createdTo: 'Data final',
};

const propertyDealTypes: Record<string, string> = { venda: 'Venda', locacao: 'Locação' };
const propertyPortfolios: Record<string, string> = { ready: 'Prontos', launch: 'Lançamentos', third_party: 'Terceiros' };

const statuses: Record<string, string> = { open: 'Aberto', won: 'Ganho', lost: 'Perdido' };

export function getContactExportFilterPreview(
  filters: ContactExportFilters,
  resolvedValues: Partial<Record<keyof ContactExportFilters, string>> = {},
) {
  return Object.entries(filters).flatMap(([rawKey, value]) => {
    const key = rawKey as keyof ContactExportFilters;
    if (Array.isArray(value) ? value.length === 0 : !value) return [];
    let text = Array.isArray(value) ? value.join(', ') : value === true ? 'Sim' : String(value);
    if (key === 'dealStatus') text = statuses[text] ?? text;
    if (key === 'propertyDealType') text = propertyDealTypes[text] ?? text;
    if (key === 'propertyPortfolioType') text = propertyPortfolios[text] ?? text;
    if ((key === 'customDateFrom' || key === 'customDateTo') && /^\d{4}-\d{2}-\d{2}$/.test(text)) {
      text = text.split('-').reverse().join('/');
    }
    if (key === 'createdFrom' || key === 'createdTo') {
      const date = new Date(text);
      if (!Number.isNaN(date.getTime())) {
        text = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
      }
    }
    return [{ key, label: filterLabels[key] ?? 'Filtro', value: resolvedValues[key] ?? text }];
  });
}
