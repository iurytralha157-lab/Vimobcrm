import {
  resolvePipelineDateModeForRange,
  type PipelineDateMode,
} from './pipeline-date-mode';

export interface PipelineQueryKeyFilters {
  dateRange?: { from: Date; to: Date } | null;
  dateMode?: PipelineDateMode;
  filterTags?: string[];
  filterDealStatus?: string | null;
  searchQuery?: string | null;
  filterPage?: string | null;
  filterCampaign?: string | null;
  filterCampaigns?: string[];
  filterAdSet?: string | null;
  filterAd?: string | null;
  filterSource?: string | null;
  filterUserIds?: string[];
  unassigned?: boolean;
  teamId?: string | null;
  propertyId?: string | null;
  propertyDealType?: string | null;
  propertyPortfolioType?: string | null;
  propertyTypeName?: string | null;
  customDateField?: string;
  customDateFrom?: string;
  customDateTo?: string;
  visibilityScopeKey?: string;
}

function normalizePipelineQueryFilter(value?: string | null) {
  return value && value !== 'all' ? value : undefined;
}

function normalizePipelineQueryUserIds(userIds?: string[]) {
  if (!Array.isArray(userIds)) return undefined;
  if (userIds.length === 0) return '__none__';
  return [...new Set(userIds)].sort().join(',');
}

function normalizePipelineQueryTagIds(tagIds?: string[]) {
  if (!Array.isArray(tagIds)) return undefined;
  const normalized = [...new Set(tagIds.map((tagId) => tagId.trim()).filter(Boolean))].sort();
  return normalized.length > 0 ? normalized.join(',') : undefined;
}

export function stageWithLeadsQueryKey(params: {
  organizationId?: string;
  pipelineId?: string;
  filterUserId?: string;
  filters?: PipelineQueryKeyFilters;
}) {
  const { organizationId, pipelineId, filterUserId, filters } = params;

  return [
    'stages-with-leads',
    organizationId,
    pipelineId,
    filterUserId,
    filters?.dateRange?.from?.toISOString(),
    filters?.dateRange?.to?.toISOString(),
    normalizePipelineQueryTagIds(filters?.filterTags),
    normalizePipelineQueryFilter(filters?.filterDealStatus),
    // "all" is a selector sentinel, but remains literal text in a search.
    filters?.searchQuery || undefined,
    normalizePipelineQueryFilter(filters?.filterCampaign),
    normalizePipelineQueryFilter(filters?.filterAdSet),
    normalizePipelineQueryFilter(filters?.filterAd),
    normalizePipelineQueryFilter(filters?.filterSource),
    normalizePipelineQueryUserIds(filters?.filterUserIds),
    resolvePipelineDateModeForRange(filters?.dateRange, filters?.dateMode),
    filters?.unassigned ? true : undefined,
    normalizePipelineQueryFilter(filters?.teamId),
    normalizePipelineQueryFilter(filters?.filterPage),
    filters?.visibilityScopeKey,
    filters?.filterCampaigns?.length ? JSON.stringify([...new Set(filters.filterCampaigns)].sort()) : undefined,
    normalizePipelineQueryFilter(filters?.propertyId),
    normalizePipelineQueryFilter(filters?.propertyDealType),
    normalizePipelineQueryFilter(filters?.propertyPortfolioType),
    normalizePipelineQueryFilter(filters?.propertyTypeName),
    filters?.customDateField
      ? `${filters.customDateField}:${filters.customDateFrom ?? ''}:${filters.customDateTo ?? ''}`
      : undefined,
  ] as const;
}
