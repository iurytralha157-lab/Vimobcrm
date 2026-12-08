"use client";

import { useState } from "react";
import { ChevronDown, Loader2, Search, UserRound, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { useContactsList, type Contact } from "@/hooks/use-contacts-list";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { PersonAvatar } from "@/components/features/properties/property-ui";
import { cn } from "@/lib/utils";

export type PickedLead = Pick<Contact, "id" | "name" | "stage_name" | "pipeline_name" | "interest_property_id" | "property_id" | "whatsapp_avatar_url">;

/** Escolhe para qual lead é a busca. Só mostra leads que a pessoa já pode ver. */
export function LeadSearchPicker({
  lead,
  onPick,
  onClear,
  className,
}: {
  lead: PickedLead | null;
  onPick: (lead: PickedLead) => void;
  onClear: () => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search.trim(), 300);
  const query = useContactsList({ search: debounced || undefined, page: 1, limit: 6, mode: "compact" }, { enabled: open });
  const contacts = query.data ?? [];

  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-[6px] bg-[var(--app-surface-soft)] pl-1.5 pr-2.5 text-left text-[12px] font-light transition-colors hover:bg-[var(--app-surface-hover)] max-md:h-9 max-md:flex-1"
          >
            {lead ? (
              <PersonAvatar name={lead.name} avatarUrl={lead.whatsapp_avatar_url} className="h-6 w-6 [&_span]:bg-primary/50 [&_span]:text-white" />
            ) : (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><UserRound strokeWidth={1.5} className="h-3.5 w-3.5" /></span>
            )}
            <span className="min-w-0 flex-1 truncate">
              {lead ? (
                <>
                  <span className="font-normal">{lead.name}</span>
                  {lead.stage_name ? <span className="text-[var(--app-text-tertiary)]"> · {lead.stage_name}</span> : null}
                </>
              ) : (
                "Escolher o lead"
              )}
            </span>
            <ChevronDown strokeWidth={1.5} className="h-4 w-4 shrink-0 text-[var(--app-text-tertiary)]" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[340px] max-w-[calc(100vw-24px)] rounded-[8px] border-0 p-2 shadow-none ring-1 ring-[var(--app-border-subtle,transparent)]">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-text-tertiary)]" />
            <Input
              autoFocus
              value={search}
              maxLength={80}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Nome ou telefone do lead"
              className="h-9 rounded-[6px] border-0 bg-[var(--app-surface-soft)] py-0 pl-8 text-[12px] font-light shadow-none focus-visible:ring-1 focus-visible:ring-primary/30 focus-visible:ring-offset-0 max-md:text-base"
            />
          </div>
          <div className="mt-2 flex max-h-[300px] flex-col gap-0.5 overflow-y-auto">
            {query.isLoading ? (
              <p className="flex items-center gap-2 px-2 py-3 text-[12px] font-light text-[var(--app-text-tertiary)]"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando leads…</p>
            ) : contacts.length === 0 ? (
              <p className="px-2 py-3 text-[12px] font-light text-[var(--app-text-tertiary)]">Nenhum lead encontrado.</p>
            ) : (
              contacts.map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  onClick={() => {
                    onPick(contact);
                    setOpen(false);
                    setSearch("");
                  }}
                  className="flex items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-left hover:bg-[var(--app-surface-hover)]"
                >
                  <PersonAvatar name={contact.name} avatarUrl={contact.whatsapp_avatar_url} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-normal">{contact.name}</span>
                    <span className="block truncate text-[11px] font-light text-[var(--app-text-tertiary)]">
                      {[contact.pipeline_name, contact.stage_name].filter(Boolean).join(" › ") || "Sem etapa"}
                    </span>
                  </span>
                  {contact.interest_property_id || contact.property_id ? (
                    <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-light text-primary">com imóvel</span>
                  ) : null}
                </button>
              ))
            )}
          </div>
        </PopoverContent>
      </Popover>
      {lead ? (
        <button
          type="button"
          onClick={onClear}
          aria-label="Buscar sem lead"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-[var(--app-text-tertiary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text-primary)]"
        >
          <X strokeWidth={1.5} className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
