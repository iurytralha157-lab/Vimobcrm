import type { PipelineLead, StageWithLeads } from '@/hooks/use-stages';
import { normalizeSearchText, searchPhoneIncludes, searchTextIncludes } from '@/lib/search-text';

type FilterPipelineStagesInput = {
  stages: StageWithLeads[];
  searchQuery: string;
  deferredSearch: string;
  serverSearchResults: PipelineLead[];
  /**
   * The loaded cards already are the server's answer to this exact search. The server also
   * searches the custom fields (plate, model...), which the card does not carry, so the
   * local name/phone/e-mail check must not hide them.
   */
  trustServerSearch?: boolean;
};

export function filterPipelineStages({
  stages,
  searchQuery,
  deferredSearch,
  serverSearchResults,
  trustServerSearch = false,
}: FilterPipelineStagesInput): StageWithLeads[] {
  return stages.map((stage) => {
    let stageLeads = [...(stage.leads || [])];
    const normalizedSearch = searchQuery ? normalizeSearchText(searchQuery) : '';
    const matchesCurrentSearch = (lead: PipelineLead) => {
      if (!normalizedSearch) return true;
      const nameMatch = searchTextIncludes(lead.name, normalizedSearch);
      const phoneMatch = searchPhoneIncludes(lead.phone, normalizedSearch);
      const emailMatch = searchTextIncludes(lead.email, normalizedSearch);
      return nameMatch || phoneMatch || emailMatch;
    };

    // While the server has not answered the current text yet, the cards on screen are
    // filtered here for an instant result.
    if (searchQuery && !trustServerSearch) {
      stageLeads = stageLeads.filter(matchesCurrentSearch);
    }

    if (deferredSearch && serverSearchResults.length > 0) {
      const loadedIds = new Set(stageLeads.map((lead) => lead.id));
      const extraLeads = serverSearchResults.filter(
        (lead) =>
          lead.stage_id === stage.id &&
          !loadedIds.has(lead.id) &&
          matchesCurrentSearch(lead),
      );
      stageLeads = [...stageLeads, ...extraLeads];
    }

    return {
      ...stage,
      leads: stageLeads,
    };
  });
}
