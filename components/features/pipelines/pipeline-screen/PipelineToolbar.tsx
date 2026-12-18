import { useState } from 'react';
import {
  BellRing,
  Check,
  ChevronDown,
  LayoutGrid,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  ArrowRightLeft,
  Trash2,
} from 'lucide-react';

import { SharedFilters } from '@/components/shared/SharedFilters';
import { MAX_LEAD_SOURCE_FILTER_LENGTH } from '@/lib/validation/filter-text';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { DatePreset } from '@/hooks/use-dashboard-filters';
import { cn } from '@/lib/utils';

import type { PipelineSummary } from './model';
import { PipelineRenameDialog } from './PipelineRenameDialog';
import type { CustomDateField } from '@/components/shared/filters/CustomDateFieldFilter';
import type { CustomDateFilterValue } from '@/lib/filters/custom-date-filter';

type FilterOption = { id: string; name: string };
type SourceOption = { value: string; label: string };
type TagOption = { id: string; name: string; color: string };

type PipelineToolbarProps = {
  pipelines: PipelineSummary[];
  selectedPipelineId: string | null;
  currentPipeline?: PipelineSummary;
  canEditPipeline: boolean;
  canManageAttention: boolean;
  /** May see the movement rules of the whole pipeline. */
  canViewMovement: boolean;
  canShowPipelineSettings: boolean;
  canCreateLeads: boolean;
  isMobile: boolean;
  isRefreshing: boolean;
  hasCriticalLoadError: boolean;
  datePreset: DatePreset | null;
  onDatePresetChange: (preset: DatePreset | null) => void;
  onClearDatePreset: () => void;
  customDateRange: { from: Date; to: Date } | null;
  onCustomDateRangeChange: (range: { from: Date; to: Date } | null) => void;
  teamId: string | null;
  onTeamChange: (teamId: string | null) => void;
  userId: string | null;
  onUserChange: (userId: string | null) => void;
  source: string | null;
  onSourceChange: (source: string | null) => void;
  pageId: string | null;
  onPageChange: (id: string | null) => void;
  campaignId: string | null;
  onCampaignChange: (id: string | null) => void;
  campaignIds: string[];
  onCampaignsChange: (ids: string[]) => void;
  adSetId: string | null;
  onAdSetChange: (id: string | null) => void;
  adId: string | null;
  onAdChange: (id: string | null) => void;
  tagIds: string[];
  onTagsChange: (tagIds: string[]) => void;
  dealStatus: string | null;
  onDealStatusChange: (status: string | null) => void;
  showPropertyFilters: boolean;
  propertyId: string | null;
  onPropertyChange: (propertyId: string | null) => void;
  propertyDealType: string | null;
  onPropertyDealTypeChange: (dealType: string | null) => void;
  propertyPortfolioType: string | null;
  onPropertyPortfolioTypeChange: (portfolioType: string | null) => void;
  propertyTypeName: string | null;
  onPropertyTypeNameChange: (typeName: string | null) => void;
  propertyTypes: string[];
  customDateFields: readonly CustomDateField[];
  customDateFilter: CustomDateFilterValue | null;
  onCustomDateFilterChange: (value: CustomDateFilterValue | null) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onClearFilters: () => void;
  hasActiveFilters: boolean;
  dynamicSources: SourceOption[];
  pages: FilterOption[];
  campaigns: FilterOption[];
  adSets: FilterOption[];
  ads: FilterOption[];
  tags: TagOption[];
  isLoadingSources: boolean;
  isLoadingPages: boolean;
  isLoadingCampaigns: boolean;
  isLoadingAdSets: boolean;
  isLoadingAds: boolean;
  isLoadingTags: boolean;
  hasTagsError: boolean;
  hasDynamicOptionsError: boolean;
  isRetryingDynamicOptions: boolean;
  shouldLoadFilterOptions: boolean;
  onEnableFilterOptions: () => void;
  onRetryDynamicOptions: () => void;
  onSelectPipeline: (pipelineId: string) => void;
  onRequestDeletePipeline: (pipeline: { id: string; name: string; revision?: string }) => void;
  onRequestNewPipeline: () => void;
  onRequestAttentionSettings: () => void;
  onRequestMovementSettings: () => void;
  onRequestStagesEditor: () => void;
  onRefresh: () => void;
  onCreateLead: () => void;
};

export function PipelineToolbar({
  pipelines,
  selectedPipelineId,
  currentPipeline,
  canEditPipeline,
  canManageAttention,
  canViewMovement,
  canShowPipelineSettings,
  canCreateLeads,
  isMobile,
  isRefreshing,
  hasCriticalLoadError,
  datePreset,
  onDatePresetChange,
  onClearDatePreset,
  customDateRange,
  onCustomDateRangeChange,
  teamId,
  onTeamChange,
  userId,
  onUserChange,
  source,
  onSourceChange,
  pageId,
  onPageChange,
  campaignId,
  onCampaignChange,
  campaignIds,
  onCampaignsChange,
  adSetId,
  onAdSetChange,
  adId,
  onAdChange,
  tagIds,
  onTagsChange,
  dealStatus,
  onDealStatusChange,
  showPropertyFilters,
  propertyId,
  onPropertyChange,
  propertyDealType,
  onPropertyDealTypeChange,
  propertyPortfolioType,
  onPropertyPortfolioTypeChange,
  propertyTypeName,
  onPropertyTypeNameChange,
  propertyTypes,
  customDateFields,
  customDateFilter,
  onCustomDateFilterChange,
  searchQuery,
  onSearchChange,
  onClearFilters,
  hasActiveFilters,
  dynamicSources,
  pages,
  campaigns,
  adSets,
  ads,
  tags,
  isLoadingSources,
  isLoadingPages,
  isLoadingCampaigns,
  isLoadingAdSets,
  isLoadingAds,
  isLoadingTags,
  hasTagsError,
  hasDynamicOptionsError,
  isRetryingDynamicOptions,
  shouldLoadFilterOptions,
  onEnableFilterOptions,
  onRetryDynamicOptions,
  onSelectPipeline,
  onRequestDeletePipeline,
  onRequestNewPipeline,
  onRequestAttentionSettings,
  onRequestMovementSettings,
  onRequestStagesEditor,
  onRefresh,
  onCreateLead,
}: PipelineToolbarProps) {
  const [pipelineToRename, setPipelineToRename] = useState<PipelineSummary | null>(null);
  return (
    <div className={cn('flex flex-col gap-2 px-2', isMobile ? 'mb-2 pt-2' : 'mb-3')}>
      {pipelineToRename && (
        <PipelineRenameDialog pipeline={pipelineToRename} selectedPipelineId={selectedPipelineId} canEdit={canEditPipeline} onClose={() => setPipelineToRename(null)} />
      )}
      <div className="flex flex-row flex-wrap items-center justify-between gap-2 lg:gap-3">
        <div className="flex min-w-0 max-w-full items-center gap-2">
          <div className="flex h-10 min-w-0 items-center overflow-hidden rounded-[8px] bg-[var(--app-surface-solid)] p-1 text-[var(--app-text-primary)] shadow-none">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  data-tour="pipeline-selector"
                  variant="ghost"
                  className="h-8 min-w-0 gap-2 rounded-[6px] border-0 bg-transparent px-2.5 text-[12px] font-light text-[var(--app-text-primary)] shadow-none transition-colors hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text-primary)] focus-visible:ring-1 focus-visible:ring-primary/30"
                >
                  <LayoutGrid className="h-4 w-4 text-primary" />
                  <span className="max-w-[96px] truncate sm:max-w-[200px]">
                    {currentPipeline?.name || 'Pipeline'}
                  </span>
                  <ChevronDown className="h-3 w-3 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                sideOffset={8}
                collisionPadding={12}
                className="app-header-popover w-64 overflow-hidden rounded-[8px] border-0 bg-[var(--app-surface-solid)] p-2 text-[var(--app-text-primary)]"
              >
                <p className="px-2.5 pb-2 pt-1 text-[12px] font-light text-muted-foreground">
                  Suas pipelines
                </p>
                <div className="pipeline-selector-scroll max-h-[320px] space-y-1 overflow-y-auto">
                  {pipelines.map((pipeline) => (
                    <div
                      key={pipeline.id}
                      role="none"
                      className="group flex min-w-0 items-center gap-1"
                    >
                      <DropdownMenuItem
                        onSelect={() => onSelectPipeline(pipeline.id)}
                        className={cn(
                          'flex h-9 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-0 text-[12px] font-light text-muted-foreground outline-none hover:bg-[var(--app-surface-hover)] focus:bg-[var(--app-surface-hover)] focus:text-foreground',
                          pipeline.id === selectedPipelineId &&
                            'bg-[var(--app-surface-soft)] font-normal text-primary focus:text-primary',
                        )}
                      >
                        <span className={cn('min-w-0 flex-1 truncate', pipeline.id === selectedPipelineId && 'text-primary')}>
                          {pipeline.name}
                        </span>
                        {pipeline.id === selectedPipelineId && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                        )}
                      </DropdownMenuItem>
                      {canEditPipeline && (
                        <DropdownMenuItem
                          aria-label={`Excluir pipeline ${pipeline.name}`}
                          title={`Excluir pipeline ${pipeline.name}`}
                          onSelect={() =>
                            onRequestDeletePipeline({
                              id: pipeline.id,
                              name: pipeline.name,
                              revision: pipeline.revision,
                            })
                          }
                          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[6px] p-0 text-muted-foreground opacity-100 outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus:bg-destructive/10 focus:text-destructive sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="sr-only">Excluir pipeline {pipeline.name}</span>
                        </DropdownMenuItem>
                      )}
                    </div>
                  ))}
                </div>
                {canEditPipeline && (
                  <>
                    <DropdownMenuSeparator className="mx-1 my-2 bg-[var(--app-border)]" />
                    <DropdownMenuItem
                      onClick={onRequestNewPipeline}
                      className="h-9 cursor-pointer gap-2 rounded-[6px] bg-primary/10 px-2.5 py-0 text-[12px] font-light text-primary hover:bg-primary/15 focus:bg-primary/15 focus:text-primary"
                    >
                      <Plus className="h-4 w-4" />
                      Nova Pipeline
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>

            {canShowPipelineSettings && (
              <>
                <div className="h-4 w-px bg-[var(--app-border)]" aria-hidden="true" />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 rounded-[6px] border-0 bg-transparent text-muted-foreground shadow-none transition-colors hover:bg-[var(--app-surface-hover)] hover:text-foreground focus-visible:ring-1 focus-visible:ring-primary/30"
                      disabled={!selectedPipelineId}
                      title="Configurar pipeline"
                      aria-label="Configurar pipeline"
                    >
                      <Settings className="h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    className="app-header-popover w-56 rounded-[8px] border-0 bg-[var(--app-surface-solid)] p-1"
                  >
                    {canEditPipeline && currentPipeline && (
                      <DropdownMenuItem onSelect={() => setPipelineToRename({ ...currentPipeline })} className="cursor-pointer rounded-[6px] px-2.5 py-2 text-[12px] font-light focus:bg-[var(--app-surface-hover)]">
                        <Pencil className="mr-2 h-3.5 w-3.5 text-[var(--app-text-secondary)]" />
                        Renomear pipeline
                      </DropdownMenuItem>
                    )}
                    {canManageAttention && (
                      <DropdownMenuItem
                        onSelect={onRequestAttentionSettings}
                        className="cursor-pointer rounded-[6px] px-2.5 py-2 text-[12px] font-light focus:bg-[var(--app-surface-hover)]"
                      >
                        <BellRing className="mr-2 h-3.5 w-3.5 text-primary" />
                        Prioridades e atenção
                      </DropdownMenuItem>
                    )}
                    {canViewMovement && (
                      <DropdownMenuItem
                        onSelect={onRequestMovementSettings}
                        className="cursor-pointer rounded-[6px] px-2.5 py-2 text-[12px] font-light focus:bg-[var(--app-surface-hover)]"
                      >
                        <ArrowRightLeft className="mr-2 h-3.5 w-3.5 text-[var(--app-text-secondary)]" />
                        Movimentação do funil
                      </DropdownMenuItem>
                    )}
                    {canEditPipeline && (
                      <DropdownMenuItem
                        onSelect={onRequestStagesEditor}
                        className="cursor-pointer rounded-[6px] px-2.5 py-2 text-[12px] font-light focus:bg-[var(--app-surface-hover)]"
                      >
                        <LayoutGrid className="mr-2 h-3.5 w-3.5 text-[var(--app-text-secondary)]" />
                        Gerenciar colunas
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </div>
        </div>

        <div className="flex min-w-0 flex-nowrap items-center justify-end gap-2">
          <Button
            data-tour="pipeline-refresh"
            variant="outline"
            size="icon"
            className={cn(
              'h-8 w-8 shrink-0 rounded-[6px] border-0 bg-[var(--app-surface-solid)] text-muted-foreground shadow-none transition-colors hover:bg-[var(--app-surface-hover)] hover:text-foreground',
              isRefreshing && 'bg-primary/10 text-primary',
            )}
            onClick={onRefresh}
            disabled={isRefreshing || !selectedPipelineId || hasCriticalLoadError}
            title="Atualizar pipeline"
            aria-label="Atualizar pipeline"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')}
            />
          </Button>

          <div data-tour="pipeline-filters">
            <SharedFilters
              datePreset={datePreset}
              onDatePresetChange={onDatePresetChange}
              onClearDatePreset={onClearDatePreset}
              customDateRange={customDateRange}
              onCustomDateRangeChange={onCustomDateRangeChange}
              defaultDatePreset={null}
              teamId={teamId}
              onTeamChange={onTeamChange}
              userId={userId}
              onUserChange={onUserChange}
              includeUnassignedUserOption
              source={source}
              sourceFilterMaxLength={MAX_LEAD_SOURCE_FILTER_LENGTH}
              onSourceChange={onSourceChange}
              pageId={pageId}
              onPageChange={onPageChange}
              campaignId={campaignId}
              onCampaignChange={onCampaignChange}
              campaignIds={campaignIds}
              onCampaignsChange={onCampaignsChange}
              adSetId={adSetId}
              onAdSetChange={onAdSetChange}
              adId={adId}
              onAdChange={onAdChange}
              tagIds={tagIds}
              onTagsChange={onTagsChange}
              dealStatus={dealStatus}
              onDealStatusChange={onDealStatusChange}
              showPropertyFilters={showPropertyFilters}
              propertyId={propertyId}
              onPropertyChange={onPropertyChange}
              propertyDealType={propertyDealType}
              onPropertyDealTypeChange={onPropertyDealTypeChange}
              propertyPortfolioType={propertyPortfolioType}
              onPropertyPortfolioTypeChange={onPropertyPortfolioTypeChange}
              propertyTypeName={propertyTypeName}
              onPropertyTypeNameChange={onPropertyTypeNameChange}
              propertyTypes={propertyTypes}
              customDateFields={customDateFields}
              customDateFilter={customDateFilter}
              onCustomDateFilterChange={onCustomDateFilterChange}
              searchQuery={searchQuery}
              onSearchChange={onSearchChange}
              onClear={onClearFilters}
              hasActiveFilters={hasActiveFilters}
              dynamicSources={dynamicSources}
              pages={pages}
              campaigns={campaigns}
              adSets={adSets}
              ads={ads}
              tags={tags}
              isLoadingSources={isLoadingSources}
              isLoadingPages={isLoadingPages}
              isLoadingCampaigns={isLoadingCampaigns}
              isLoadingAdSets={isLoadingAdSets}
              isLoadingAds={isLoadingAds}
              isLoadingTags={isLoadingTags}
              hasTagsError={hasTagsError}
              hasDynamicOptionsError={hasDynamicOptionsError}
              isRetryingDynamicOptions={isRetryingDynamicOptions}
              onRetryDynamicOptions={onRetryDynamicOptions}
              loadDynamicOptions={shouldLoadFilterOptions}
              onFiltersOpenChange={(open) => {
                if (open) onEnableFilterOptions();
              }}
              tourPrefix="pipeline"
              mobileIconOnly
            />
          </div>

          {!isMobile && canCreateLeads && (
            <Button
              data-tour="pipeline-new-lead"
              size="sm"
              className="h-8 shrink-0 gap-1.5 rounded-[6px] bg-primary/50 px-2.5 text-[11px] font-light text-primary-foreground shadow-none transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-1 focus-visible:ring-primary/30"
              onClick={onCreateLead}
            >
              <Plus className="h-4 w-4" />
              <span>Novo Lead</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
