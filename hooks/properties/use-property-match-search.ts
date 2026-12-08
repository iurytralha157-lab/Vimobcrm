import { useEffect } from "react";
import { useQueries } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useOptionalActiveOrganizationId as useOrganizationId } from "@/hooks/use-active-organization";
import { useOrganizationModules } from "@/hooks/use-organization-modules";
import { useTenantQueryAccessSignature } from "@/hooks/shared/use-tenant-query-access-signature";
import { usePropertyCondominiums } from "@/hooks/use-property-locations";
import { useInfiniteProperties, type PropertyFilters } from "@/hooks/use-properties";
import { propertiesAPI, type PropertyWithCapabilities } from "@/lib/api/properties";
import { geocodeArea } from "@/lib/api/property-geocode";
import {
  MAX_SEARCH_NEIGHBORHOODS,
  rankPropertyMatches,
  relaxedListFilters,
  type PropertyListFilterInput,
  type PropertySearchCriteria,
} from "@/lib/properties/property-match";
import { isValidLatLng, missingAreaLookups, resolvePropertyPoint, type LatLng, type PropertyPoint } from "@/lib/properties/property-geo";

const SEARCH_LIMIT = 150;
const MAP_PAGE_SIZE = 200;

function usePropertyListAccess() {
  const { user } = useAuth();
  const organizationId = useOrganizationId();
  const accessSignature = useTenantQueryAccessSignature();
  const { hasModule } = useOrganizationModules();
  return { organizationId, accessSignature, enabled: Boolean(user?.id && organizationId && hasModule("properties")) };
}

async function listProperties(organizationId: string, filters: PropertyListFilterInput, limit: number) {
  const { data, error } = await propertiesAPI.getProperties(organizationId, { ...filters, limit });
  if (error) throw error;
  return data;
}

/** Uma busca por bairro (a API aceita um por vez), juntadas e ordenadas pelo que mais combina. */
export function usePropertyMatchSearch(criteria: PropertySearchCriteria, options: { enabled?: boolean; activeOnly?: boolean } = {}) {
  const access = usePropertyListAccess();
  const enabled = access.enabled && options.enabled !== false;
  const neighborhoods: (string | undefined)[] = criteria.neighborhoods.length > 0
    ? criteria.neighborhoods.slice(0, MAX_SEARCH_NEIGHBORHOODS)
    : [undefined];
  const results = useQueries({
    queries: neighborhoods.map((neighborhood) => {
      const filters = relaxedListFilters(criteria, neighborhood, options.activeOnly);
      return {
        queryKey: ["property-match", access.organizationId, filters, SEARCH_LIMIT, access.accessSignature],
        queryFn: () => listProperties(access.organizationId as string, filters, SEARCH_LIMIT),
        enabled,
        staleTime: 1000 * 60,
      };
    }),
  });
  const lists = enabled ? results.map((result) => result.data ?? []) : [];
  return {
    ranked: rankPropertyMatches<PropertyWithCapabilities>(lists, criteria),
    limited: enabled && results.some((result) => result.data?.length === SEARCH_LIMIT),
    isLoading: results.some((result) => result.isLoading),
    isFetching: results.some((result) => result.isFetching),
    error: results.find((result) => result.error)?.error ?? null,
    refetch: () => results.forEach((result) => void result.refetch()),
  };
}

export type MappedProperty = { property: PropertyWithCapabilities; point: PropertyPoint };

/** A mesma carteira do catálogo, com o ponto de cada imóvel quando disponível. */
export function usePropertyMapData(filters: PropertyFilters, options: { enabled?: boolean } = {}) {
  const access = usePropertyListAccess();
  const enabled = access.enabled && options.enabled !== false;
  const list = useInfiniteProperties(undefined, MAP_PAGE_SIZE, filters, {
    enabled,
  });
  const { error, fetchNextPage, hasNextPage, isFetching, isPlaceholderData } = list;
  useEffect(() => {
    if (enabled && hasNextPage && !isFetching && !isPlaceholderData && !error) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [enabled, error, fetchNextPage, hasNextPage, isFetching, isPlaceholderData]);
  const { data: condominiumRows = [] } = usePropertyCondominiums(undefined, { enabled: access.enabled });
  const condominiums = new Map<string, LatLng>();
  for (const condominium of condominiumRows) {
    if (isValidLatLng(condominium.latitude, condominium.longitude)) condominiums.set(condominium.id, [condominium.latitude, condominium.longitude as number]);
  }
  const pages = access.enabled && !isPlaceholderData ? list.data?.pages : undefined;
  const properties = pages?.flatMap((page) => page.properties) ?? [];
  const lookups = missingAreaLookups(properties, condominiums);
  const centers = useQueries({
    queries: lookups.map((lookup) => ({
      queryKey: ["area-center", lookup.key],
      queryFn: ({ signal }: { signal: AbortSignal }) => geocodeArea(lookup, { signal }),
      staleTime: Infinity,
      gcTime: Infinity,
      retry: 1,
    })),
  });
  const areas = new Map<string, LatLng>();
  lookups.forEach((lookup, index) => {
    const point = centers[index]?.data;
    if (point) areas.set(lookup.key, point);
  });
  const mapped: MappedProperty[] = [];
  const unmapped: PropertyWithCapabilities[] = [];
  for (const property of properties) {
    const point = resolvePropertyPoint(property, condominiums, areas);
    if (point) mapped.push({ property, point });
    else unmapped.push(property);
  }
  const total = pages?.[0]?.totalCount ?? 0;
  return {
    properties,
    mapped,
    unmapped,
    locating: centers.some((center) => center.isLoading),
    total,
    isLoading: list.isLoading || isPlaceholderData,
    isFetching,
    error,
    retry: () => list.isFetchNextPageError ? fetchNextPage() : list.refetch(),
  };
}
