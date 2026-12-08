"use client";

import { useDeferredValue, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, Check, ChevronsUpDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FILTER_UI } from "@/config/filter-ui";
import { useAuth } from "@/contexts/AuthContext";
import { usePropertyPickerSearch } from "@/hooks/properties/use-property-picker-search";
import { propertiesAPI } from "@/lib/api/properties";
import { cn } from "@/lib/utils";

export function propertyFilterOptionLabel(property: { title?: string | null; code?: string | null }) {
  const title = property.title?.trim() || "Imóvel sem título";
  const code = property.code?.trim();
  return code ? `${title} · ${code}` : title;
}

/** Resolves the chip/trigger label for a selected property that is not in the current result page. */
export function usePropertyFilterLabel(propertyId: string | null, enabled = true) {
  const { activeOrganization } = useAuth();
  const organizationId = activeOrganization.organizationId;
  const query = useQuery({
    queryKey: ["property-filter-label", organizationId, propertyId],
    queryFn: async () => {
      if (!organizationId || !propertyId) return null;
      const { data } = await propertiesAPI.getProperty(propertyId, organizationId);
      return data ? propertyFilterOptionLabel(data) : null;
    },
    enabled: enabled && Boolean(organizationId && propertyId),
    staleTime: 1000 * 60 * 10,
    gcTime: 1000 * 60 * 60,
    retry: false,
  });
  return propertyId ? query.data ?? null : null;
}

interface SearchablePropertyFilterProps {
  value: string | null;
  onChange: (value: string | null) => void;
  ariaLabel?: string;
  layerScope?: string;
}

/** Property filter with remote search by name or code, following the shared filter controls. */
export function SearchablePropertyFilter({
  value,
  onChange,
  ariaLabel = "Filtrar por imóvel",
  layerScope,
}: SearchablePropertyFilterProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const { properties, isLoading, isFetching, isError } = usePropertyPickerSearch({
    search: deferredSearch,
    enabled: open,
    pageSize: 20,
  });
  const options = useMemo(
    () => properties.map((property) => ({ value: property.id, label: propertyFilterOptionLabel(property) })),
    [properties],
  );
  const selectedInOptions = options.find((option) => option.value === value);
  const fallbackLabel = usePropertyFilterLabel(value, !selectedInOptions);
  const label = selectedInOptions?.label ?? (value ? fallbackLabel ?? "Imóvel selecionado" : "Todos imóveis");
  const loading = isLoading || isFetching;
  const select = (nextValue: string | null) => {
    onChange(nextValue);
    setOpen(false);
    setSearch("");
  };

  return (
    <Popover open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (!nextOpen) setSearch(""); }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox"
          aria-label={`${ariaLabel}: ${label}`} aria-expanded={open} aria-haspopup="dialog"
          aria-busy={loading} title={label}
          data-filter-active={Boolean(value)}
          className={cn(FILTER_UI.control, "justify-between gap-2", value && "text-primary")}>
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <Building2 className={FILTER_UI.icon} aria-hidden="true" />
            <span className="truncate">{label}</span>
          </span>
          <ChevronsUpDown className={cn(FILTER_UI.icon, "opacity-50")} aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={FILTER_UI.collisionPadding}
        data-filter-layer={layerScope}
        onOpenAutoFocus={(event) => { event.preventDefault(); searchRef.current?.focus(); }}
        className={cn("app-header-popover z-[140] w-[var(--radix-popover-trigger-width)] min-w-64 rounded-[8px] border-0 p-1", FILTER_UI.panelViewport)}>
        <Command shouldFilter={false} label={`Buscar imóveis: ${ariaLabel}`} className="bg-transparent">
          <CommandInput ref={searchRef} aria-label="Buscar imóvel por nome ou código" placeholder="Nome ou código do imóvel..." value={search} onValueChange={setSearch} className="h-9 py-0 text-[12px] font-light" />
          <CommandList className="max-h-[min(260px,50dvh)]">
            <CommandGroup>
              <CommandItem value="property:all" onSelect={() => select(null)} className={FILTER_UI.option}>
                <Check className={cn(FILTER_UI.icon, "mr-2", value ? "opacity-0" : "opacity-100")} aria-hidden="true" />Todos imóveis
              </CommandItem>
              {options.map((option) => (
                <CommandItem key={option.value} value={`property:option:${option.value}`} onSelect={() => select(option.value)} className={FILTER_UI.option} title={option.label}>
                  <Check className={cn(FILTER_UI.icon, "mr-2", value === option.value ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                  <span className="min-w-0 truncate">{option.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            {loading && !options.length && <p role="status" className="flex items-center gap-2 px-2 py-3 text-[12px] text-muted-foreground"><Loader2 className={cn(FILTER_UI.icon, "animate-spin")} aria-hidden="true" />Buscando imóveis...</p>}
            {isError && <p role="alert" className="px-2 py-3 text-[12px] text-muted-foreground">Imóveis indisponíveis. A seleção foi preservada.</p>}
            {!loading && !isError && !options.length && <p role="status" className="px-2 py-3 text-center text-[12px] text-muted-foreground">{search.trim() ? "Nenhum imóvel encontrado" : "Digite para buscar imóveis"}</p>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
