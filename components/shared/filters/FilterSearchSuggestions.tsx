"use client";

import { useMemo, type ReactNode } from "react";
import { Building2 } from "lucide-react";
import { usePropertyPickerSearch } from "@/hooks/properties/use-property-picker-search";
import { propertyFilterOptionLabel } from "@/components/shared/SearchablePropertyFilter";
import { searchTextIncludes } from "@/lib/search-text";

const MAX_PER_GROUP = 3;
const MIN_QUERY_LENGTH = 2;

export interface FilterSuggestionGroup {
  key: string;
  label: string;
  icon?: ReactNode;
  items: { id: string; label: string }[];
}

export function matchFilterSuggestions(
  items: { id: string; label: string }[],
  query: string,
) {
  const matches: { id: string; label: string }[] = [];
  for (const item of items) {
    if (searchTextIncludes(item.label, query)) {
      matches.push(item);
      if (matches.length >= MAX_PER_GROUP) break;
    }
  }
  return matches;
}

/**
 * Typed text in the shared search box also offers matching campaigns, tags,
 * brokers, teams, sources and properties as one-click filters.
 */
export function FilterSearchSuggestions({
  query,
  groups,
  searchProperties = false,
  onPick,
}: {
  query: string;
  groups: FilterSuggestionGroup[];
  /** Also offers matching properties under the "property" group key. */
  searchProperties?: boolean;
  onPick: (groupKey: string, id: string) => void;
}) {
  const normalizedQuery = query.trim();
  const active = normalizedQuery.length >= MIN_QUERY_LENGTH;
  const { properties } = usePropertyPickerSearch({
    search: normalizedQuery,
    enabled: active && searchProperties,
    pageSize: MAX_PER_GROUP,
  });

  const visibleGroups = useMemo(() => {
    if (!active) return [];
    const resolved = groups
      .map((group) => ({ ...group, items: matchFilterSuggestions(group.items, normalizedQuery) }))
      .filter((group) => group.items.length > 0);
    if (searchProperties && properties.length > 0) {
      resolved.push({
        key: "property",
        label: "Imóveis",
        icon: <Building2 className="h-3 w-3" aria-hidden="true" />,
        items: properties.slice(0, MAX_PER_GROUP).map((property) => ({
          id: property.id,
          label: propertyFilterOptionLabel(property),
        })),
      });
    }
    return resolved;
  }, [active, groups, normalizedQuery, properties, searchProperties]);

  if (!visibleGroups.length) return null;

  return (
    <div
      role="listbox"
      aria-label="Sugestões de filtros para o texto digitado"
      className="mt-1.5 space-y-1.5 rounded-[6px] bg-[var(--app-surface-soft)] p-2"
    >
      <p className="px-0.5 text-[10px] font-light text-[var(--app-text-tertiary)]">
        Filtrar direto por:
      </p>
      {visibleGroups.map((group) => (
        <div key={group.key} className="flex flex-wrap items-center gap-1">
          <span className="flex min-w-[72px] items-center gap-1 text-[10px] font-light text-[var(--app-text-tertiary)]">
            {group.icon}
            {group.label}
          </span>
          {group.items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected="false"
              onClick={() => onPick(group.key, item.id)}
              title={`${group.label}: ${item.label}`}
              className="h-6 max-w-full truncate rounded-[5px] bg-[var(--app-surface-solid)] px-2 text-[11px] font-light text-[var(--app-text-primary)] transition-colors hover:bg-primary/50 hover:text-primary-foreground"
            >
              {item.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
