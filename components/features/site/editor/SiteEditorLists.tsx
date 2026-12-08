"use client";

import { useMemo, useState, type DragEvent } from "react";

import { usePropertyTypes } from "@/hooks/use-property-types";
import {
  useCreateMenuItem,
  useDeleteMenuItem,
  useReorderMenuItems,
  useSiteMenuItems,
  useUpdateMenuItem,
  type SiteMenuItem,
} from "@/hooks/use-site-menu";
import {
  AVAILABLE_FILTERS,
  useCreateSearchFilter,
  useDeleteSearchFilter,
  useReorderSearchFilters,
  useSiteSearchFilters,
  useUpdateSearchFilter,
} from "@/hooks/use-site-search-filters";
import { cn } from "@/lib/utils";
import { B_SM, Badge, GripIcon, PlusIcon, ROW, SS, Section, Seg, Svg, TextField, Toggle } from "./site-editor-ui";

/* ---------------------------------------------------------------- drag to reorder */

function useDragOrder<T extends { id: string }>(items: T[], onReorder: (next: Array<{ id: string; position: number }>) => void, disabled: boolean) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onReorder(next.map((item, position) => ({ id: item.id, position })));
  };
  const rowProps = (index: number) => ({
    draggable: !disabled,
    onDragStart: (event: DragEvent) => { setDragIndex(index); event.dataTransfer.effectAllowed = "move"; },
    onDragOver: (event: DragEvent) => { if (dragIndex === null) return; event.preventDefault(); setOverIndex(index); },
    onDragEnd: () => { setDragIndex(null); setOverIndex(null); },
    onDrop: (event: DragEvent) => { event.preventDefault(); if (dragIndex !== null) move(dragIndex, index); setDragIndex(null); setOverIndex(null); },
  });
  return { rowProps, move, dragIndex, overIndex };
}

/** Grip that also moves the row with ↑ / ↓ for keyboard users. */
function Grip({ label, onMove, disabled }: Readonly<{ label: string; onMove: (direction: -1 | 1) => void; disabled: boolean }>) {
  return (
    <button
      type="button"
      aria-label={`Mover ${label} (setas para cima e para baixo)`}
      title="Arraste para mudar a ordem"
      disabled={disabled}
      className="border-0 bg-transparent p-0 disabled:cursor-not-allowed"
      onKeyDown={(event) => {
        if (event.key === "ArrowUp") { event.preventDefault(); onMove(-1); }
        if (event.key === "ArrowDown") { event.preventDefault(); onMove(1); }
      }}
    >
      <GripIcon />
    </button>
  );
}

/* ---------------------------------------------------------------- filtros da busca */

export function SearchFiltersSection({ canManage, isEditorial }: Readonly<{ canManage: boolean; isEditorial: boolean }>) {
  const { data: raw = [], isLoading, isError, refetch } = useSiteSearchFilters();
  const createItem = useCreateSearchFilter();
  const updateItem = useUpdateSearchFilter();
  const deleteItem = useDeleteSearchFilter();
  const reorderItems = useReorderSearchFilters();
  const [adding, setAdding] = useState(false);
  const items = useMemo(() => [...raw].sort((a, b) => a.position - b.position), [raw]);
  const busy = createItem.isPending || updateItem.isPending || deleteItem.isPending || reorderItems.isPending;
  const drag = useDragOrder(items, (next) => reorderItems.mutate(next), !canManage || busy);
  const available = AVAILABLE_FILTERS.filter((filter) => !items.some((item) => item.filter_key === filter.key));
  const describe = (key: string) => AVAILABLE_FILTERS.find((filter) => filter.key === key)?.label || key;

  return (
    <Section
      icon={<Svg><path d="M3 5h18l-7 8v6l-4-2v-4z" /></Svg>}
      title="Filtros da busca"
      sub={isEditorial
        ? "No Editorial a busca tem filtros fixos; esta lista vale para os modelos Clássicos"
        : "Botões que o visitante vê na página de imóveis, nesta ordem"}
      actions={(
        <button type="button" className={B_SM} disabled={!canManage || busy || available.length === 0} onClick={() => setAdding(!adding)}>
          <PlusIcon /> Adicionar filtro
        </button>
      )}
    >
      {adding ? (
        <div className="flex flex-wrap gap-[6px]">
          {available.map((filter) => (
            <button
              key={filter.key}
              type="button"
              disabled={busy}
              className="inline-flex h-7 cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-[6px] border-0 bg-white px-[10px] text-[11px] font-light text-[#454545] dark:bg-white/[.06] dark:text-[var(--app-text-secondary)]"
              onClick={() => { createItem.mutate({ filter_key: filter.key, label: filter.defaultLabel, position: items.length, is_active: true }); setAdding(false); }}
            >
              <PlusIcon /> {filter.label}
            </button>
          ))}
        </div>
      ) : null}
      {isLoading ? <p className={SS}>Carregando os filtros…</p> : null}
      {isError ? <div className={ROW}><span className="flex-1">Não foi possível carregar os filtros.</span><button type="button" className={B_SM} onClick={() => void refetch()}>Tentar de novo</button></div> : null}
      {!isLoading && !isError && items.length === 0 ? <p className={SS}>Nenhum filtro na busca. Use “Adicionar filtro”.</p> : null}
      {items.map((item, index) => (
        <div key={item.id} {...drag.rowProps(index)} className={cn(ROW, drag.dragIndex === index && "opacity-50", drag.overIndex === index && drag.dragIndex !== index && "shadow-[inset_0_2px_0_#ff4529]")}>
          <Grip label={item.label} disabled={!canManage || busy} onMove={(direction) => drag.move(index, index + direction)} />
          <span className="min-w-0 flex-1">
            <span className="block">{item.label}</span>
            <span className={SS}>{describe(item.filter_key)}</span>
          </span>
          <button type="button" className="border-0 bg-transparent p-0 text-[11px] text-[#666] hover:text-[#d6331a] disabled:opacity-40" disabled={!canManage || busy} onClick={() => deleteItem.mutate(item.id)}>Remover</button>
          <Toggle on={item.is_active} label={`Mostrar ${item.label}`} disabled={!canManage || busy} onClick={() => updateItem.mutate({ id: item.id, is_active: !item.is_active })} />
        </div>
      ))}
    </Section>
  );
}

/* ---------------------------------------------------------------- menu do topo */

const FIXED_EDITORIAL = [
  ["Comprar", "Imóveis à venda"],
  ["Alugar", "Imóveis para alugar"],
  ["Lançamentos", "Imóveis em lançamento"],
  ["Sobre", "/sobre"],
  ["Contato", "/contato"],
] as const;
const TYPE_LABEL: Record<SiteMenuItem["link_type"], string> = { page: "Página", filter: "Filtro", external: "Link externo" };
const PAGES = [["", "Início"], ["imoveis", "Imóveis"], ["sobre", "Sobre"], ["contato", "Contato"], ["favoritos", "Favoritos"]] as const;

type Draft = { id: string | null; label: string; link_type: SiteMenuItem["link_type"]; href: string; open_in_new_tab: boolean };

export function MenuSection({ canManage, isEditorial }: Readonly<{ canManage: boolean; isEditorial: boolean }>) {
  const { data: raw = [], isLoading, isError, refetch } = useSiteMenuItems();
  const { data: propertyTypes = [] } = usePropertyTypes();
  const createItem = useCreateMenuItem();
  const updateItem = useUpdateMenuItem();
  const deleteItem = useDeleteMenuItem();
  const reorderItems = useReorderMenuItems();
  const [draft, setDraft] = useState<Draft | null>(null);
  const items = useMemo(() => [...raw].sort((a, b) => a.position - b.position), [raw]);
  const busy = createItem.isPending || updateItem.isPending || deleteItem.isPending || reorderItems.isPending;
  const drag = useDragOrder(items, (next) => reorderItems.mutate(next), !canManage || busy);

  const save = async () => {
    if (!draft || !draft.label.trim()) return;
    const payload = { label: draft.label.trim(), link_type: draft.link_type, href: draft.href.trim(), open_in_new_tab: draft.open_in_new_tab };
    try {
      if (draft.id) await updateItem.mutateAsync({ id: draft.id, ...payload });
      else await createItem.mutateAsync({ ...payload, is_active: true, position: items.length });
      setDraft(null);
    } catch {
      // The mutation shows the error; the form stays open.
    }
  };
  const describe = (item: SiteMenuItem) => (item.link_type === "external" ? item.href.replace(/^https?:\/\//, "") : `/${item.href}`);
  const filterOptions = [...propertyTypes.map((type) => [`imoveis?tipo=${type}`, type] as const), ["imoveis?finalidade=locacao", "Aluguel"] as const, ["imoveis?finalidade=lancamento", "Lançamentos"] as const];

  return (
    <Section
      tourId="site-menu-settings"
      icon={<Svg><path d="M4 6h16M4 12h16M4 18h16" /></Svg>}
      title="Menu do topo"
      sub={isEditorial ? "Comprar, Alugar, Lançamentos, Sobre e Contato são fixos no Editorial; links extras entram depois deles" : "Ordem dos links do topo do site"}
      actions={(
        <button type="button" className={B_SM} disabled={!canManage || busy} onClick={() => setDraft({ id: null, label: "", link_type: isEditorial ? "external" : "page", href: "", open_in_new_tab: false })}>
          <PlusIcon /> Adicionar link
        </button>
      )}
    >
      {isEditorial ? FIXED_EDITORIAL.map(([name, description]) => (
        <div key={name} className={ROW}>
          <GripIcon />
          <span className="min-w-0 flex-1"><span className="block">{name}</span><span className={SS}>{description}</span></span>
          <Badge tone="g" dot={false}>Página</Badge>
          <span className={SS}>Fixo do modelo</span>
          <Toggle on label={`Mostrar ${name}`} disabled />
        </div>
      )) : null}

      {isLoading ? <p className={SS}>Carregando o menu…</p> : null}
      {isError ? <div className={ROW}><span className="flex-1">Não foi possível carregar o menu.</span><button type="button" className={B_SM} onClick={() => void refetch()}>Tentar de novo</button></div> : null}

      {items.map((item, index) => (
        <div key={item.id} {...drag.rowProps(index)} className={cn(ROW, drag.dragIndex === index && "opacity-50", drag.overIndex === index && drag.dragIndex !== index && "shadow-[inset_0_2px_0_#ff4529]")}>
          <Grip label={item.label} disabled={!canManage || busy} onMove={(direction) => drag.move(index, index + direction)} />
          <button
            type="button"
            className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left font-light text-inherit"
            disabled={!canManage}
            title="Editar link"
            onClick={() => setDraft({ id: item.id, label: item.label, link_type: item.link_type, href: item.href, open_in_new_tab: item.open_in_new_tab })}
          >
            <span className="block">{item.label}</span>
            <span className={cn(SS, "block truncate")}>{describe(item)}{item.open_in_new_tab ? " · nova aba" : ""}</span>
          </button>
          <Badge tone="g" dot={false}>{TYPE_LABEL[item.link_type]}</Badge>
          <Toggle on={item.is_active} label={`Mostrar ${item.label}`} disabled={!canManage || busy} onClick={() => updateItem.mutate({ id: item.id, is_active: !item.is_active })} />
        </div>
      ))}

      {draft ? (
        <div className={cn(ROW, "flex-col items-stretch gap-[10px] p-3")}>
          <Seg
            label="Tipo de link"
            value={draft.link_type}
            options={[["page", "Página"], ["filter", "Filtro"], ["external", "Link externo"]]}
            onChange={(type) => setDraft({ ...draft, link_type: type, href: "" })}
          />
          {draft.link_type === "page" ? (
            <Seg label="Página" value={draft.href as (typeof PAGES)[number][0]} options={PAGES} onChange={(href) => setDraft({ ...draft, href, label: draft.label || PAGES.find(([id]) => id === href)?.[1] || "" })} />
          ) : null}
          {draft.link_type === "filter" ? (
            <div className="flex flex-wrap gap-[6px]">
              {filterOptions.map(([href, label]) => (
                <button
                  key={href}
                  type="button"
                  aria-pressed={draft.href === href}
                  onClick={() => setDraft({ ...draft, href, label: draft.label || label })}
                  className={cn("inline-flex h-7 cursor-pointer items-center whitespace-nowrap rounded-[6px] border-0 bg-[#f4f5f6] px-[10px] text-[11px] font-light text-[#454545] dark:bg-white/[.06] dark:text-[var(--app-text-secondary)]", draft.href === href && "bg-[#ff4529] font-normal text-white dark:bg-[#ff4529] dark:text-white")}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <div className="grid gap-[10px] sm:grid-cols-2">
            <TextField label="Texto do link" required value={draft.label} maxLength={40} placeholder="Ex.: Trabalhe conosco" onChange={(label) => setDraft({ ...draft, label })} />
            {draft.link_type === "external" ? <TextField label="Endereço (URL)" required inputMode="url" value={draft.href} placeholder="https://…" onChange={(href) => setDraft({ ...draft, href })} /> : null}
          </div>
          <div className="flex flex-wrap items-center gap-[10px]">
            <span className="flex flex-1 items-center gap-[10px]">
              <Toggle on={draft.open_in_new_tab} label="Abrir em nova aba" onClick={() => setDraft({ ...draft, open_in_new_tab: !draft.open_in_new_tab })} />
              <span>Abrir em nova aba</span>
            </span>
            {draft.id ? (
              <button type="button" className={cn(B_SM, "bg-[#f4f5f6] text-[#d6331a] dark:bg-white/[.04]")} disabled={busy} onClick={() => { const id = draft.id; if (id) deleteItem.mutate(id, { onSuccess: () => setDraft(null) }); }}>
                Remover link
              </button>
            ) : null}
            <button type="button" className={cn(B_SM, "bg-[#f4f5f6] dark:bg-white/[.04]")} onClick={() => setDraft(null)}>Cancelar</button>
            <button
              type="button"
              className={cn(B_SM, "bg-[#ff4529] font-normal text-white dark:bg-[#ff4529]")}
              disabled={busy || !draft.label.trim() || (draft.link_type !== "page" && !draft.href.trim())}
              onClick={() => void save()}
            >
              {draft.id ? "Salvar link" : "Adicionar link"}
            </button>
          </div>
        </div>
      ) : null}
      {!isEditorial && !isLoading && !isError && items.length === 0 && !draft ? <p className={SS}>Nenhum link no menu. Use “Adicionar link”.</p> : null}
    </Section>
  );
}

