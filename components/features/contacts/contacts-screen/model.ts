import type { ContactListFilters } from '@/hooks/use-contacts-list';
import { resolveCustomDateFilter, type CustomDateFilterValue } from '@/lib/filters/custom-date-filter';

export { CONTACT_PAGE_SIZE_OPTIONS } from '@/config/contacts';

export const CONTACT_TABLE_COLUMN_CLASSES = {
  selection: 'w-10',
  status: 'w-24',
  lostReason: 'w-52',
  stage: 'w-32',
  assignee: 'w-14',
  tags: 'w-36',
  created: 'w-36',
  actions: 'w-14',
} as const;

export const CONTACT_SOURCE_LABELS: Record<string, string> = {
  manual: 'Manual',
  meta: 'Meta Ads',
  site: 'Site',
};

type ContactDateRange = {
  from: Date;
  to: Date;
};

export type ContactFilterModel = {
  search: string;
  teamId: string | null;
  pipelineId: string;
  stageId: string;
  assigneeId: string | null;
  tagIds: string[];
  source: string | null;
  pageId: string | null;
  campaignId: string | null;
  campaignIds?: string[];
  adSetId: string | null;
  adId: string | null;
  dealStatus: string | null;
  propertyId?: string | null;
  propertyDealType?: string | null;
  propertyPortfolioType?: string | null;
  propertyTypeName?: string | null;
  customDateFilter?: CustomDateFilterValue | null;
  dateRange: ContactDateRange | null;
  sortBy: ContactListFilters['sortBy'];
  sortDir: ContactListFilters['sortDir'];
  page: number;
  pageSize: number;
};

export type ContactExportFilters = Pick<
  ContactListFilters,
  | 'search'
  | 'teamId'
  | 'pipelineId'
  | 'stageId'
  | 'assigneeId'
  | 'unassigned'
  | 'tagIds'
  | 'source'
  | 'pageId'
  | 'campaignId'
  | 'campaignIds'
  | 'adSetId'
  | 'adId'
  | 'dealStatus'
  | 'propertyId'
  | 'propertyDealType'
  | 'propertyPortfolioType'
  | 'propertyTypeName'
  | 'customDateField'
  | 'customDateFrom'
  | 'customDateTo'
  | 'createdFrom'
  | 'createdTo'
>;

export function buildContactListFilters({
  search,
  teamId,
  pipelineId,
  stageId,
  assigneeId,
  tagIds,
  source,
  pageId,
  campaignId,
  campaignIds,
  adSetId,
  adId,
  dealStatus,
  propertyId,
  propertyDealType,
  propertyPortfolioType,
  propertyTypeName,
  customDateFilter,
  dateRange,
  sortBy,
  sortDir,
  page,
  pageSize,
}: ContactFilterModel): ContactListFilters {
  return {
    search: search || undefined,
    teamId: teamId || undefined,
    pipelineId: pipelineId !== 'all' ? pipelineId : undefined,
    stageId: stageId !== 'all' ? stageId : undefined,
    assigneeId:
      assigneeId && assigneeId !== 'all' && assigneeId !== 'unassigned'
        ? assigneeId
        : undefined,
    unassigned: assigneeId === 'unassigned',
    tagIds:
      tagIds.length > 0
        ? [...new Set(tagIds.map((tagId) => tagId.trim()).filter(Boolean))].sort()
        : undefined,
    source: source && source !== 'all' ? source : undefined,
    pageId: pageId && pageId !== 'all' ? pageId : undefined,
    campaignId: campaignId || undefined,
    ...(campaignIds?.length ? { campaignIds: [...new Set(campaignIds)].sort() } : {}),
    adSetId: adSetId || undefined,
    adId: adId || undefined,
    dealStatus:
      dealStatus && dealStatus !== 'all'
        ? (dealStatus as NonNullable<ContactListFilters['dealStatus']>)
        : undefined,
    propertyId: propertyId || undefined,
    propertyDealType:
      propertyDealType === 'venda' || propertyDealType === 'locacao'
        ? propertyDealType
        : undefined,
    propertyPortfolioType:
      propertyPortfolioType === 'ready' || propertyPortfolioType === 'launch' || propertyPortfolioType === 'third_party'
        ? propertyPortfolioType
        : undefined,
    propertyTypeName: propertyTypeName?.trim() || undefined,
    ...(resolveCustomDateFilter(customDateFilter) ?? {}),
    createdFrom: dateRange ? dateRange.from.toISOString() : undefined,
    createdTo: dateRange ? dateRange.to.toISOString() : undefined,
    sortBy,
    sortDir,
    page,
    limit: pageSize,
    mode: 'compact',
  };
}

export function buildContactExportFilters(
  filters: ContactListFilters,
): ContactExportFilters {
  const {
    search,
    teamId,
    pipelineId,
    stageId,
    assigneeId,
    unassigned,
    tagIds,
    source,
    pageId,
    campaignId,
    campaignIds,
    adSetId,
    adId,
    dealStatus,
    propertyId,
    propertyDealType,
    propertyPortfolioType,
    propertyTypeName,
    customDateField,
    customDateFrom,
    customDateTo,
    createdFrom,
    createdTo,
  } = filters;

  return {
    search,
    teamId,
    pipelineId,
    stageId,
    assigneeId,
    unassigned,
    tagIds,
    source,
    pageId,
    campaignId,
    ...(campaignIds?.length ? { campaignIds } : {}),
    adSetId,
    adId,
    dealStatus,
    propertyId,
    propertyDealType,
    propertyPortfolioType,
    propertyTypeName,
    ...(customDateField ? { customDateField, customDateFrom, customDateTo } : {}),
    createdFrom,
    createdTo,
  };
}

export function getContactDealStatus(
  status: string | null | undefined,
): NonNullable<ContactListFilters['dealStatus']> {
  return status === 'won' || status === 'lost' ? status : 'open';
}

export function toggleCurrentPageSelection(
  selectedIds: ReadonlySet<string>,
  currentPageIds: readonly string[],
): Set<string> {
  if (
    currentPageIds.every((id) => selectedIds.has(id)) &&
    currentPageIds.length > 0
  ) {
    return new Set();
  }

  return new Set(currentPageIds);
}

export function getCurrentPageSelection(
  selectedIds: ReadonlySet<string>,
  currentPageIds: readonly string[],
): boolean | 'indeterminate' {
  const count = currentPageIds.filter((id) => selectedIds.has(id)).length;
  return count === 0 ? false : count === currentPageIds.length ? true : 'indeterminate';
}

export function contactSelectionScope(filters: ContactListFilters, search: string, identity?: { organizationId?: string | null; userId?: string }): string {
  // Include the immediate search, so the debounce cannot keep old IDs actionable.
  return JSON.stringify({ ...filters, search, identity });
}

export function toggleContactSelection({
  selectedIds,
  currentPageIds,
  contactId,
  shiftPressed,
  lastSelectedId,
}: {
  selectedIds: ReadonlySet<string>;
  currentPageIds: readonly string[];
  contactId: string;
  shiftPressed: boolean;
  lastSelectedId: string | null;
}): Set<string> {
  const nextSelectedIds = new Set(selectedIds);

  if (shiftPressed && lastSelectedId) {
    const lastIndex = currentPageIds.indexOf(lastSelectedId);
    const currentIndex = currentPageIds.indexOf(contactId);

    if (lastIndex !== -1 && currentIndex !== -1) {
      const start = Math.min(lastIndex, currentIndex);
      const end = Math.max(lastIndex, currentIndex);
      const shouldSelect = selectedIds.has(lastSelectedId);

      for (let index = start; index <= end; index += 1) {
        const currentContactId = currentPageIds[index];
        if (shouldSelect) {
          nextSelectedIds.add(currentContactId);
        } else {
          nextSelectedIds.delete(currentContactId);
        }
      }
    }
  } else if (nextSelectedIds.has(contactId)) {
    nextSelectedIds.delete(contactId);
  } else {
    nextSelectedIds.add(contactId);
  }

  return nextSelectedIds;
}

export function parseContactPageInput(
  input: string,
  totalPages: number,
): number | null {
  const pageNumber = parseInt(input);

  return !Number.isNaN(pageNumber) &&
    pageNumber >= 1 &&
    pageNumber <= totalPages
    ? pageNumber
    : null;
}
