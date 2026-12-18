"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type SetStateAction } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import {
  buildContactExportFilters,
  buildContactListFilters,
  ContactsBulkSelectionBar,
  ContactsList,
  ContactsOverlays,
  ContactsPagination,
  ContactsToolbar,
  toggleContactSelection,
  toggleCurrentPageSelection,
  type ContactsToolbarFilters,
} from "@/components/features/contacts/contacts-screen";
import { ContactsLeadActionDialog } from "@/components/features/contacts/contacts-screen/ContactsLeadActionDialog";
import { contactSelectionScope } from '@/components/features/contacts/contacts-screen/model';
import { visibleLeadRead } from '@/lib/lead-read-access';
import { contactImportScopeKey, createLeadImportScope } from '@/lib/lead-import-scope';
import { getGlobalSignOutSessionId } from '@/lib/auth/global-sign-out';
import { AppLayout } from "@/components/shared/layout/AppLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useFilters } from "@/contexts/FilterContext";
import { useFloatingChat } from "@/contexts/FloatingChatContext";
import { useContactLeadActionSelection } from "@/hooks/contacts/use-contact-lead-action-selection";
import { useContactsList, type ContactListFilters } from "@/hooks/use-contacts-list";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  useBulkDeleteLeads,
  useDeleteLead,
  useLead,
} from "@/hooks/use-leads";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSharedFilters } from "@/hooks/use-shared-filters";
import { useOrganizationModules } from "@/hooks/use-organization-modules";
import { usePropertyFilterLabel } from "@/components/shared/SearchablePropertyFilter";
import { usePropertyTypes } from "@/hooks/use-property-types";
import { useLeadCustomDateFields } from "@/hooks/leads";
import { usePipelines, useStages } from "@/hooks/use-stages";
import { useTags } from "@/hooks/use-tags";
import { useToast } from "@/hooks/use-toast";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { useOrganizationUsers } from "@/hooks/use-users";
import { getErrorMessageOrFallback as getErrorMessage } from "@/lib/api/vimob-error";
import { DomainValidationError } from "@/lib/validation/common";
import { MAX_SHARED_REPORT_RANGE_DAYS } from "@/lib/filters/date-range-limits";
import { FilterPeriodNotice } from "@/components/shared/filters/FilterPeriodNotice";

export default function Contacts() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { openNewChat } = useFloatingChat();
  const { activeOrganization, isSuperAdmin, user, session } = useAuth();
  const { hasPermission } = useUserPermissions();
  const organizationId = activeOrganization.organizationId ?? null;
  const canDeleteLeads = isSuperAdmin || hasPermission("lead_delete");
  const canOperateLeads = isSuperAdmin || hasPermission("lead_operate");
  const canRedistributeLeads = canOperateLeads && hasPermission("distribution_manage");
  const canSelectLeads = canDeleteLeads || canOperateLeads;
  const canCreateLeads = isSuperAdmin || hasPermission("lead_create");
  const canImportLeads = isSuperAdmin || hasPermission("lead_import");
  const canExportLeads = isSuperAdmin || hasPermission("lead_export");
  // Messaging is reached from its dedicated screen; Contacts has no chat entry.
  const canUseWhatsApp = false;
  const isMobile = useIsMobile();
  const { toast } = useToast();
  const [shouldLoadFilterOptions, setShouldLoadFilterOptions] = useState(false);
  const { pipelineId: globalPipelineId, setPipelineId, filterApplicationRevision } = useFilters();
  const selectedPipeline = globalPipelineId ?? "all";
  const setSelectedPipeline = (value: string) => setPipelineId(value === "all" ? null : value);
  const [stageSelection, setStageSelection] = useState({ pipelineId: globalPipelineId, revision: filterApplicationRevision, stageId: "all" });
  const selectedStage = stageSelection.pipelineId === globalPipelineId && stageSelection.revision === filterApplicationRevision
    ? stageSelection.stageId : "all";
  const setSelectedStage = (stageId: string) => setStageSelection({ pipelineId: globalPipelineId, revision: filterApplicationRevision, stageId });
  const { data: pipelines = [] } = usePipelines();

  const {
    filters: sharedFilters,
    datePreset,
    setDatePreset,
    customDateRange,
    setCustomDateRange,
    clearDateFilter,
    setTeamId,
    userId: selectedAssignee,
    setUserId: setSelectedAssignee,
    tagIds: selectedTags,
    setTagIds: setSelectedTags,
    dealStatus: selectedDealStatus,
    setDealStatus: setSelectedDealStatus,
    propertyId: selectedPropertyId,
    setPropertyId: setSelectedPropertyId,
    propertyDealType: selectedPropertyDealType,
    setPropertyDealType: setSelectedPropertyDealType,
    propertyPortfolioType: selectedPropertyPortfolioType,
    setPropertyPortfolioType: setSelectedPropertyPortfolioType,
    propertyTypeName: selectedPropertyTypeName,
    setPropertyTypeName: setSelectedPropertyTypeName,
    customDateFilter: selectedCustomDateFilter,
    setCustomDateFilter: setSelectedCustomDateFilter,
    source: selectedSource,
    setSource: setSelectedSource,
    pageId,
    setPageId,
    campaignId,
    setCampaignId,
    campaignIds,
    setCampaignIds,
    adSetId,
    setAdSetId,
    adId,
    setAdId,
    searchQuery: search,
    setSearchQuery: setSearch,
    clearFilters,
    hasActiveFilters: hasSharedActiveFilters,
    dynamicSources,
    pages,
    campaigns,
    adSets,
    ads,
    tags: allTagsFromHook,
    isLoadingSources,
    isLoadingPages,
    isLoadingCampaigns,
    isLoadingAdSets,
    isLoadingAds,
    isLoadingTags,
    hasTagsError,
    hasTeamOptionsError,
    hasLeadMetaFiltersError,
    hasDynamicOptionsError,
    isRetryingDynamicOptions,
    refetchTeams,
    refetchLeadMetaFilters,
    refetchTags,
    isFiltersHydrated,
    periodError,
  } = useSharedFilters({
    loadDynamicOptions: shouldLoadFilterOptions,
    pipelineId: selectedPipeline !== "all" ? selectedPipeline : null,
    dateMode: "origin",
    multiCampaigns: true,
    dateRangeMaxDays: MAX_SHARED_REPORT_RANGE_DAYS,
  });
  const contactsDateRange = sharedFilters.dateRange;
  const { hasModule } = useOrganizationModules();
  const canFilterByProperty =
    hasModule("properties") &&
    (isSuperAdmin || hasPermission("property_view") || hasPermission("property_manage"));
  const { data: propertyTypeOptions = [] } = usePropertyTypes({
    enabled: canFilterByProperty && shouldLoadFilterOptions,
  });
  const { fields: customDateFields } = useLeadCustomDateFields();
  const selectedPropertyFilterLabel = usePropertyFilterLabel(
    canFilterByProperty ? selectedPropertyId : null,
  );
  const filterOptionsRetryRef = useRef(false);
  const retryFilterOptions = async () => {
    if (filterOptionsRetryRef.current || isRetryingDynamicOptions || periodError || !shouldLoadFilterOptions) return;
    filterOptionsRetryRef.current = true;
    try {
      await Promise.allSettled([
        ...(hasLeadMetaFiltersError ? [refetchLeadMetaFilters()] : []),
        ...(hasTagsError ? [refetchTags()] : []),
        ...(hasTeamOptionsError ? [refetchTeams()] : []),
      ]);
    } finally {
      filterOptionsRetryRef.current = false;
    }
  };

  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [selectedContact, setSelectedContact] = useState<{ id: string; initialTab?: 'dados' } | null>(null);
  const selectedContactId = selectedContact?.id ?? null;
  const [deleteContactId, setDeleteContactId] = useState<string | null>(null);
  const [deleteContactScope, setDeleteContactScope] = useState<string | null>(null);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [lostLeadsView, setLostLeadsView] = useState(false);
  const [selection, setSelection] = useState({ scope: '', ids: new Set<string>() });
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const [shiftPressed, setShiftPressed] = useState(false);
  const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false);

  useEffect(() => {
    if (searchParams.get("new") !== "lead" || !canCreateLeads) return;

    const cleanParams = new URLSearchParams(searchParams.toString());
    cleanParams.delete("new");
    const cleanSearch = cleanParams.toString();

    let isActive = true;
    queueMicrotask(() => {
      if (!isActive) return;
      setIsCreateDialogOpen(true);
      router.replace(`/crm/contacts${cleanSearch ? `?${cleanSearch}` : ""}`);
    });

    return () => {
      isActive = false;
    };
  }, [canCreateLeads, searchParams, router]);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Shift") setShiftPressed(true);
    };
    const handleKeyUp = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Shift") setShiftPressed(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, []);

  // Full snapshot applications and clearing reset local criteria before a query
  // can observe them. Ordinary field edits keep their existing explicit reset.
  const [pagination, setPagination] = useState({ revision: filterApplicationRevision, page: 1 });
  const page = pagination.revision === filterApplicationRevision ? pagination.page : 1;
  const setPage = useCallback((value: SetStateAction<number>) => setPagination((current) => ({
    revision: filterApplicationRevision,
    page: typeof value === "function"
      ? value(current.revision === filterApplicationRevision ? current.page : 1)
      : value,
  })), [filterApplicationRevision]);
  const [pageSize, setPageSize] = useState(50);
  const [sortBy, setSortBy] =
    useState<ContactListFilters["sortBy"]>("created_at");
  const [sortDir, setSortDir] = useState<ContactListFilters["sortDir"]>("desc");

  const normalizedSearch = search.trim();
  const deferredSearch = useDebouncedValue(normalizedSearch, 300);
  const isSearchSettling = normalizedSearch !== deferredSearch;
  const effectiveDealStatus = lostLeadsView ? "lost" : selectedDealStatus;
  const filters = buildContactListFilters({
    search: deferredSearch,
    teamId: sharedFilters.teamId,
    pipelineId: selectedPipeline,
    stageId: selectedStage,
    assigneeId: selectedAssignee,
    tagIds: selectedTags,
    source: selectedSource,
    pageId,
    campaignId,
    campaignIds,
    adSetId,
    adId,
    dealStatus: effectiveDealStatus,
    propertyId: canFilterByProperty ? selectedPropertyId : null,
    propertyDealType: canFilterByProperty ? selectedPropertyDealType : null,
    propertyPortfolioType: canFilterByProperty ? selectedPropertyPortfolioType : null,
    propertyTypeName: canFilterByProperty ? selectedPropertyTypeName : null,
    customDateFilter: selectedCustomDateFilter,
    dateRange: contactsDateRange,
    sortBy,
    sortDir,
    page,
    pageSize,
  });
  const selectionScope = contactSelectionScope(filters, normalizedSearch, { organizationId, userId: user?.id });
  const [deleteScope] = useState(createLeadImportScope);
  const deleteScopeKey = JSON.stringify([selectionScope, contactImportScopeKey(organizationId, user?.id, getGlobalSignOutSessionId(session))]);
  useLayoutEffect(() => deleteScope.activate(deleteScopeKey), [deleteScope, deleteScopeKey]);
  if (selection.scope !== selectionScope) {
    setSelection({ scope: selectionScope, ids: new Set<string>() });
    if (lastSelectedId !== null) setLastSelectedId(null);
    if (deleteContactId !== null) setDeleteContactId(null);
    if (deleteContactScope !== null) setDeleteContactScope(null);
  }
  const selectedIds = selection.scope === selectionScope ? selection.ids : new Set<string>();
  const setSelectedIds = (value: Set<string> | ((current: Set<string>) => Set<string>)) => {
    setSelection((current) => ({
      scope: selectionScope,
      ids: typeof value === 'function'
        ? value(current.scope === selectionScope ? current.ids : new Set<string>())
        : value,
    }));
  };

  const {
    data: contacts = [],
    isLoading,
    isFetching: isFetchingContacts,
    isError: contactsError,
    error: contactsQueryError,
    isPlaceholderData: contactsPlaceholderData,
    refetch: refetchContacts,
    total: contactsTotal,
  } = useContactsList(filters, { enabled: isFiltersHydrated });
  const {
    data: cachedSelectedLead,
    isFetching: isFetchingSelectedLead,
    isError: isSelectedLeadError,
    error: selectedLeadError,
    refetch: refetchSelectedLead,
  } = useLead(selectedContactId);
  const selectedLead = visibleLeadRead(cachedSelectedLead, selectedLeadError);
  const filterPipelineId =
    selectedPipeline !== "all" ? selectedPipeline : undefined;
  const { data: filterStages = [] } = useStages(filterPipelineId);
  const detailPipelineId = selectedLead?.pipeline_id || undefined;
  const detailPipelineName = pipelines.find((pipeline) => pipeline.id === detailPipelineId)?.name ?? null;
  const { data: stages = [] } = useStages(
    detailPipelineId || undefined,
  );
  const shouldLoadDetailReferences = Boolean(selectedContactId);
  const { data: users = [] } = useOrganizationUsers({
    enabled: shouldLoadDetailReferences,
  });
  const { data: tags = [] } = useTags({
    enabled: shouldLoadDetailReferences,
  });
  const deleteLead = useDeleteLead();
  const bulkDeleteLeads = useBulkDeleteLeads();

  const totalCount = contactsTotal ?? contacts[0]?.total_count ?? 0;
  const totalPages = Math.ceil(totalCount / pageSize);
  const isOpeningLeadDetails = Boolean(
    selectedContactId && !selectedLead && isFetchingSelectedLead,
  );
  const showLeadDetailError = Boolean(
    selectedContactId && !selectedLead && isSelectedLeadError,
  );
  const isInitialContactsLoading = isLoading && contacts.length === 0;
  const isContactsTransitioning =
    isInitialContactsLoading || contactsPlaceholderData || isSearchSettling;
  const { leadActionRequest, requestLeadAction, closeLeadAction, handleLeadAction } = useContactLeadActionSelection({
    contacts,
    canOperateLeads,
    canRedistributeLeads,
    isContactsTransitioning,
    isSearchSettling,
    periodError,
    selectionAuthScope: deleteScopeKey,
    onCompleted: (completeIds, shouldRefetch) => {
      setSelectedIds((current) => new Set([...current].filter((id) => !completeIds.has(id))));
      if (shouldRefetch) void refetchContacts();
    },
  });

  const openLeadDetails = (contactId: string, initialTab?: 'dados') => {
    if (isContactsTransitioning || periodError || (initialTab === 'dados' && !canOperateLeads) ||
      !contacts.some((contact) => contact.id === contactId)) return;
    setSelectedContact({ id: contactId, initialTab });
  };
  const showContactsRefreshError =
    contactsError && contacts.length > 0 && !isContactsTransitioning;
  const showContactsErrorState =
    contactsError && contacts.length === 0 && !isContactsTransitioning;
  const contactsErrorMessage = contactsQueryError instanceof DomainValidationError
    ? "Não foi possível atualizar a lista. Tente novamente em instantes."
    : getErrorMessage(contactsQueryError, "Tente novamente em instantes.");

  useEffect(() => {
    if (contactsPlaceholderData || isFetchingContacts || page <= 1) {
      return;
    }

    const lastAvailablePage = totalPages > 0 ? totalPages : 1;
    if (page <= lastAvailablePage) return;

    let isActive = true;
    queueMicrotask(() => {
      if (isActive) setPage(lastAvailablePage);
    });
    return () => {
      isActive = false;
    };
  }, [contactsPlaceholderData, isFetchingContacts, page, totalPages, setPage]);

  const handleClearFilters = () => {
    clearFilters();
    setSelectedPipeline("all");
    setSelectedStage("all");
    setLostLeadsView(false);
    setPage(1);
  };

  const clearSelection = () => { setSelectedIds(new Set()); setLastSelectedId(null); };

  const toggleSelectAll = () => {
    if (!canSelectLeads || isContactsTransitioning || periodError) return;
    setSelectedIds(
      toggleCurrentPageSelection(
        selectedIds,
        contacts.map((contact) => contact.id),
      ),
    );
  };

  const toggleSelectOne = (contactId: string) => {
    if (!canSelectLeads || isContactsTransitioning || periodError || !contacts.some((contact) => contact.id === contactId)) return;
    setSelectedIds(
      toggleContactSelection({
        selectedIds,
        currentPageIds: contacts.map((contact) => contact.id),
        contactId,
        shiftPressed,
        lastSelectedId: selection.scope === selectionScope ? lastSelectedId : null,
      }),
    );
    setLastSelectedId(contactId);
  };

  const handleBulkDelete = async () => {
    if (!canDeleteLeads || bulkDeleteLeads.isPending || isContactsTransitioning || periodError || selectedIds.size === 0) return;

    const currentIds = contacts.filter((contact) => selectedIds.has(contact.id)).map((contact) => contact.id);
    if (currentIds.length !== selectedIds.size) {
      setSelectedIds(new Set(currentIds));
      setBulkDeleteDialogOpen(false);
      toast({ title: 'A seleção mudou', description: 'Confira os contatos visíveis antes de excluir.', variant: 'destructive' });
      return;
    }

    const isCurrentScope = deleteScope.capture(deleteScopeKey);
    if (!isCurrentScope()) return;
    try {
      const result = await bulkDeleteLeads.mutateAsync(Array.from(selectedIds));
      if (!isCurrentScope()) return;
      setSelectedIds(new Set([...result.failures.map(({ id }) => id), ...result.unstartedIds]));
      setBulkDeleteDialogOpen(false);

      if (result.deletedIds.length > 0) {
        toast({
          title: "Contatos excluídos",
          description: `${result.deletedIds.length} contato(s) excluído(s) com sucesso.`,
        });
      }
      if (result.failures.length > 0) {
        toast({
          title: "Alguns contatos não foram excluídos",
          description: `${result.failures.length} contato(s) permaneceram selecionados para você tentar novamente.`,
          variant: "destructive",
        });
      }
      if (result.unstartedIds.length > 0) toast({ title: 'Operação interrompida', description: `${result.unstartedIds.length} contato(s) não chegaram a ser enviados para exclusão. Confira a seleção antes de tentar novamente.`, variant: 'destructive' });
    } catch (error) {
      if (!isCurrentScope()) return;
      toast({
        title: "Não foi possível excluir os contatos",
        description: getErrorMessage(error, "Tente novamente em instantes."),
        variant: "destructive",
      });
    }
  };

  const requestContactDelete = (contactId: string) => {
    if (!canDeleteLeads || isContactsTransitioning || periodError || !contacts.some((contact) => contact.id === contactId)) return;
    setDeleteContactScope(selectionScope);
    setDeleteContactId(contactId);
  };

  const handleDeleteContact = async () => {
    if (!canDeleteLeads || !deleteContactId || deleteLead.isPending) return;
    if (isContactsTransitioning || periodError || deleteContactScope !== selectionScope || !contacts.some((contact) => contact.id === deleteContactId)) {
      setDeleteContactId(null);
      toast({ title: 'A listagem mudou', description: 'Confira o contato na página atual antes de excluir.', variant: 'destructive' });
      return;
    }

    const isCurrentScope = deleteScope.capture(deleteScopeKey);
    if (!isCurrentScope()) return;
    try {
      await deleteLead.mutateAsync(deleteContactId);
      if (!isCurrentScope()) return;
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(deleteContactId);
        return next;
      });
      setDeleteContactId(null);
    } catch {
      // useDeleteLead already presents the actionable error message and the
      // controlled dialog remains open so the user can retry or cancel.
    }
  };

  const hasActiveFilters =
    hasSharedActiveFilters ||
    selectedPipeline !== "all" ||
    selectedStage !== "all" ||
    lostLeadsView;

  const handleSort = (column: ContactListFilters["sortBy"]) => {
    if (sortBy === column) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortBy(column);
      setSortDir("desc");
    }
    setPage(1);
  };

  const handleToggleLostLeadsView = () => {
    setLostLeadsView((current) => !current);
    setPage(1);
  };

  const handleFilterChange =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(1);
    };

  const toolbarFilters: ContactsToolbarFilters = {
    presentation: "sidebar",
    dateRangeMaxDays: MAX_SHARED_REPORT_RANGE_DAYS,
    datePreset,
    onDatePresetChange: handleFilterChange(setDatePreset),
    onClearDatePreset: () => {
      clearDateFilter();
      setPage(1);
    },
    defaultDatePreset: null,
    customDateRange,
    onCustomDateRangeChange: handleFilterChange(setCustomDateRange),
    teamId: sharedFilters.teamId,
    onTeamChange: handleFilterChange(setTeamId),
    userId: selectedAssignee,
    onUserChange: handleFilterChange(setSelectedAssignee),
    pipelineId: filterPipelineId || null,
    onPipelineChange: (value) => {
      setSelectedPipeline(value || "all");
      setSelectedStage("all");
      setPage(1);
    },
    pipelines,
    stageId: selectedStage !== "all" ? selectedStage : null,
    onStageChange: (value) => {
      setSelectedStage(value || "all");
      setPage(1);
    },
    stages: filterStages,
    source: selectedSource,
    onSourceChange: handleFilterChange(setSelectedSource),
    pageId: sharedFilters.pageId,
    onPageChange: handleFilterChange(setPageId),
    campaignId: sharedFilters.campaignId,
    onCampaignChange: handleFilterChange(setCampaignId),
    campaignIds,
    onCampaignsChange: handleFilterChange(setCampaignIds),
    adSetId: sharedFilters.adSetId,
    onAdSetChange: handleFilterChange(setAdSetId),
    adId: sharedFilters.adId,
    onAdChange: handleFilterChange(setAdId),
    tagIds: selectedTags,
    onTagsChange: handleFilterChange(setSelectedTags),
    dealStatus: effectiveDealStatus,
    onDealStatusChange: (value) => {
      setLostLeadsView(false);
      handleFilterChange(setSelectedDealStatus)(value);
    },
    showPropertyFilters: canFilterByProperty,
    propertyId: selectedPropertyId,
    onPropertyChange: handleFilterChange(setSelectedPropertyId),
    propertyDealType: selectedPropertyDealType,
    onPropertyDealTypeChange: handleFilterChange(setSelectedPropertyDealType),
    propertyPortfolioType: selectedPropertyPortfolioType,
    onPropertyPortfolioTypeChange: handleFilterChange(setSelectedPropertyPortfolioType),
    propertyTypeName: selectedPropertyTypeName,
    onPropertyTypeNameChange: handleFilterChange(setSelectedPropertyTypeName),
    propertyTypes: propertyTypeOptions,
    customDateFields,
    customDateFilter: selectedCustomDateFilter,
    onCustomDateFilterChange: handleFilterChange(setSelectedCustomDateFilter),
    searchQuery: search,
    onSearchChange: (value) => {
      setSearch(value);
      setPage(1);
    },
    onClear: handleClearFilters,
    hasActiveFilters,
    dynamicSources,
    pages,
    campaigns,
    adSets,
    ads,
    tags: allTagsFromHook,
    isLoadingSources,
    isLoadingPages,
    isLoadingCampaigns,
    isLoadingAdSets,
    isLoadingAds,
    isLoadingTags,
    hasTagsError,
    hasCampaignsError: hasLeadMetaFiltersError,
    hasDynamicOptionsError,
    isRetryingDynamicOptions,
    onRetryDynamicOptions: retryFilterOptions,
    loadDynamicOptions: shouldLoadFilterOptions,
    includeUnassignedUserOption: true,
    onFiltersOpenChange: (open) => {
      if (open) setShouldLoadFilterOptions(true);
    },
    tourPrefix: "contacts",
  };

  return (
    <AppLayout title="Contatos" disableMainScroll>
      <div className="contacts-page-shell relative flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-hidden animate-in">
        <ContactsToolbar
          isMobile={isMobile}
          totalCount={totalCount}
          isCountLoading={isLoading || contactsPlaceholderData}
          canCreateLeads={canCreateLeads}
          canImportLeads={canImportLeads}
          canExportLeads={canExportLeads}
          isExporting={isExporting}
          filters={toolbarFilters}
          onCreate={() => setIsCreateDialogOpen(true)}
          onImport={() => setImportDialogOpen(true)}
          onExport={() => {
            if (isSearchSettling) {
              toast({ title: "Aguarde a busca atualizar", description: "A busca aplicada ainda está sendo atualizada. Tente exportar novamente em instantes." });
              return;
            }
            if (periodError) {
              toast({ title: "Ajuste o período antes de exportar", description: periodError, variant: "destructive" });
              return;
            }
            setExportDialogOpen(true);
          }}
        />

        <ContactsBulkSelectionBar
          canDeleteLeads={canDeleteLeads}
          canRedistributeLeads={canRedistributeLeads}
          selectedCount={selectedIds.size}
          onRequestDelete={() => setBulkDeleteDialogOpen(true)}
          onRequestLeadAction={canOperateLeads ? (kind) => void requestLeadAction(kind, [...selectedIds]) : undefined}
          actionsDisabled={isContactsTransitioning || Boolean(periodError)}
          onClear={clearSelection}
        />

        {periodError ? (
          <FilterPeriodNotice message={periodError} onClear={clearDateFilter} />
        ) : <ContactsList
          isMobile={isMobile}
          contacts={contacts}
          isLoading={isLoading}
          isTransitioning={isContactsTransitioning}
          showRefreshError={showContactsRefreshError}
          showErrorState={showContactsErrorState}
          errorMessage={contactsErrorMessage}
          isFetching={isFetchingContacts}
          hasActiveFilters={hasActiveFilters}
          canCreateLeads={canCreateLeads}
          canImportLeads={canImportLeads}
          canDeleteLeads={canDeleteLeads}
          canUseWhatsApp={canUseWhatsApp}
          lostLeadsView={lostLeadsView}
          selectedIds={selectedIds}
          sortBy={sortBy}
          sortDir={sortDir}
          onRetry={() => void refetchContacts()}
          onClearFilters={handleClearFilters}
          onCreate={() => setIsCreateDialogOpen(true)}
          onImport={() => setImportDialogOpen(true)}
          onToggleLostLeadsView={handleToggleLostLeadsView}
          onViewDetails={openLeadDetails}
          onEditDetails={canOperateLeads ? (contactId) => openLeadDetails(contactId, 'dados') : undefined}
          onWhatsApp={(contact) => {
            if (canUseWhatsApp && contact.phone) {
              openNewChat(contact.phone, contact.name, contact.id);
            }
          }}
          onRequestDelete={requestContactDelete}
          onRequestLeadAction={canOperateLeads ? (kind, id) => void requestLeadAction(kind, [id]) : undefined}
          onToggleSelectAll={toggleSelectAll}
          onToggleSelectOne={toggleSelectOne}
          onSort={handleSort}
          footer={
            totalPages > 1 || totalCount > 0 ? (
              <ContactsPagination
                page={page}
                pageSize={pageSize}
                totalCount={totalCount}
                totalPages={totalPages}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            ) : null
          }
        />}

        {leadActionRequest && (
          <ContactsLeadActionDialog request={leadActionRequest} onClose={closeLeadAction} onConfirm={handleLeadAction} />
        )}

        <ContactsOverlays
          isOpeningLeadDetails={isOpeningLeadDetails}
          showLeadDetailError={showLeadDetailError}
          selectedLeadError={selectedLeadError}
          isFetchingSelectedLead={isFetchingSelectedLead}
          selectedContactId={selectedContactId}
          selectedLeadInitialTab={selectedContact?.initialTab}
          selectedLead={selectedLead ?? null}
          selectedLeadPipelineContext={{ pipelineName: detailPipelineName }}
          stages={stages}
          tags={tags}
          users={users}
          onRetrySelectedLead={() => void refetchSelectedLead()}
          onCloseSelectedLead={() => setSelectedContact(null)}
          canCreateLeads={canCreateLeads}
          isCreateDialogOpen={isCreateDialogOpen}
          onCreateDialogOpenChange={setIsCreateDialogOpen}
          canDeleteLeads={canDeleteLeads}
          deleteContactId={deleteContactId}
          isDeletePending={deleteLead.isPending}
          onDeleteDialogOpenChange={(open) => {
            if (!open && !deleteLead.isPending) setDeleteContactId(null);
          }}
          onConfirmDelete={() => void handleDeleteContact()}
          bulkDeleteDialogOpen={bulkDeleteDialogOpen}
          selectedCount={selectedIds.size}
          selectedNames={contacts.filter((contact) => selectedIds.has(contact.id)).map((contact) => contact.name)}
          isBulkDeletePending={bulkDeleteLeads.isPending}
          onBulkDeleteDialogOpenChange={(open) => {
            if (!bulkDeleteLeads.isPending) setBulkDeleteDialogOpen(open);
          }}
          onConfirmBulkDelete={() => void handleBulkDelete()}
          canImportLeads={canImportLeads}
          importDialogOpen={importDialogOpen}
          onImportDialogOpenChange={setImportDialogOpen}
          canExportLeads={canExportLeads}
          exportDialogOpen={exportDialogOpen && !periodError}
          exportFilters={buildContactExportFilters({ ...filters, search: normalizedSearch || undefined })}
          exportFilterValues={{
            pipelineId: pipelines.find((item) => item.id === filters.pipelineId)?.name,
            stageId: filterStages.find((item) => item.id === filters.stageId)?.name,
            assigneeId: users.find((item) => item.id === filters.assigneeId)?.name || contacts.find((item) => item.assigned_user_id === filters.assigneeId)?.assignee_name || undefined,
            tagIds: selectedTags.map((id) => allTagsFromHook.find((item) => item.id === id)?.name || id).join(', '),
            campaignId: campaigns.find((item) => item.id === filters.campaignId)?.name,
            campaignIds: campaignIds.map((id) => campaigns.find((item) => item.id === id)?.name || id).join(', '),
            adSetId: adSets.find((item) => item.id === filters.adSetId)?.name,
            adId: ads.find((item) => item.id === filters.adId)?.name,
            propertyId: selectedPropertyFilterLabel ?? undefined,
            customDateField: selectedCustomDateFilter
              ? customDateFields.find((field) => field.key === selectedCustomDateFilter.field)?.label
              : undefined,
          }}
          organizationId={organizationId}
          totalCount={totalCount}
          onExportDialogOpenChange={setExportDialogOpen}
          onExportingChange={setIsExporting}
        />
      </div>
    </AppLayout>
  );
}
