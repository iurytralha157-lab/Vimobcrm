"use client";

import { useMemo, useState, type DragEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useOptionalActiveOrganizationId } from "@/hooks/use-active-organization";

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
import { siteAPI } from "@/lib/api/site";
import { getErrorMessageOrFallback } from "@/lib/api/vimob-error";
import { resolveEditorialMenu, type EditorialFixedKey, type EditorialFixedMenuItem } from "@/lib/site/editorial-menu";
import { cn } from "@/lib/utils";
import { B_SM, Badge, GripIcon, PlusIcon, ROW, SS, Section, Seg, Svg, TextField, Toggle, ToggleRow, useConfirm } from "./site-editor-ui";

/* ---------------------------------------------------------------- drag to reorder */

export function useDragOrder<T extends { id: string }>(items: T[], onReorder: (next: Array<{ id: string; position: number }>) => void, disabled: boolean) {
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
export function Grip({ label, onMove, disabled }: Readonly<{ label: string; onMove: (direction: -1 | 1) => void; disabled: boolean }>) {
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
  const confirm = useConfirm();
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
          <button type="button" className="border-0 bg-transparent p-0 text-[11px] text-[#666] hover:text-[#d6331a] disabled:opacity-40" disabled={!canManage || busy} onClick={() => confirm.ask({ title: `Remover o filtro “${item.label}”?`, text: "Ele sai da busca do site na hora. Você pode adicionar de novo depois.", action: "Remover", run: () => deleteItem.mutate(item.id) })}>Remover</button>
          <Toggle on={item.is_active} label={`Mostrar ${item.label}`} disabled={!canManage || busy} onClick={() => updateItem.mutate({ id: item.id, is_active: !item.is_active })} />
        </div>
      ))}
      {confirm.dialog}
    </Section>
  );
}

/* ---------------------------------------------------------------- finalidades (Imóveis e busca) */

const PURPOSES: ReadonlyArray<{ key: EditorialFixedKey; name: string; on: string; off: string }> = [
  { key: "venda", name: "Comprar", on: "Imóveis à venda", off: "Fora do menu; a busca do site continua mostrando os imóveis à venda" },
  { key: "locacao", name: "Alugar", on: "Imóveis para alugar", off: "Fora do menu, da busca e da página inicial" },
  { key: "lancamento", name: "Lançamentos", on: "Imóveis com finalidade Lançamento", off: "Fora do menu, da busca e da página inicial" },
];

/**
 * Editorial: the same switches as the Menu tab (one row per item in `site_menu_items`),
 * so turning Alugar or Lançamentos off here takes the purpose out of the whole site.
 * The Classic models have no such setting yet and always show the three.
 */
export function PurposesSection({ canManage, isEditorial }: Readonly<{ canManage: boolean; isEditorial: boolean }>) {
  const { data: raw = [], isLoading, isError } = useSiteMenuItems();
  const organizationId = useOptionalActiveOrganizationId();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [working, setWorking] = useState(false);
  const entries = useMemo(() => resolveEditorialMenu(raw), [raw]);
  const isOn = (key: EditorialFixedKey) => entries.some((entry) => entry.kind === "fixed" && entry.fixed.key === key && entry.active);
  const locked = !isEditorial || !canManage || working || isLoading || isError;

  const toggle = async (key: EditorialFixedKey) => {
    const target = entries.find((entry) => entry.kind === "fixed" && entry.fixed.key === key);
    if (!organizationId || !target || working) return;
    setWorking(true);
    try {
      // Like the Menu tab: model items that have no row yet are written first, in the order shown.
      const ids = new Map<string, string>();
      let created = false;
      for (const [position, entry] of entries.entries()) {
        if (entry.row) { ids.set(entry.id, entry.row.id); continue; }
        if (entry.kind !== "fixed") continue;
        const row = await siteAPI.createMenuItem({ label: entry.fixed.label, link_type: entry.fixed.link_type, href: entry.fixed.href, open_in_new_tab: false, is_active: true, position }, organizationId);
        ids.set(entry.id, row.id);
        created = true;
      }
      if (created) {
        const shown = entries.map((entry) => ids.get(entry.id) || entry.id);
        const hidden = raw.map((row) => row.id).filter((id) => !shown.includes(id));
        await siteAPI.reorderMenuItems([...shown, ...hidden].map((id, position) => ({ id, position })), organizationId);
      }
      await siteAPI.updateMenuItem({ id: ids.get(target.id) || target.id, is_active: !target.active }, organizationId);
      const name = PURPOSES.find((purpose) => purpose.key === key)?.name || "Item";
      toast.success(target.active ? `${name} desligado no site.` : `${name} ligado no site.`);
    } catch (error) {
      toast.error(`Erro ao atualizar: ${getErrorMessageOrFallback(error)}`);
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["site-menu-items", organizationId] });
      setWorking(false);
    }
  };

  return (
    <Section
      icon={<Svg><path d="M3 10 12 3l9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /></Svg>}
      title="O que aparece no site"
      sub={isEditorial ? "Ligue e desligue na hora; vale junto com a aba Menu" : "Abas do topo e da busca"}
      actions={isEditorial ? null : <Badge tone="g" dot={false}>Proposta</Badge>}
    >
      {PURPOSES.map((purpose) => {
        const on = !isEditorial || isOn(purpose.key);
        return (
          <ToggleRow
            key={purpose.key}
            title={purpose.name}
            sub={on ? purpose.on : purpose.off}
            label={`Mostrar ${purpose.name}`}
            on={on}
            disabled={locked}
            onToggle={() => {
              if (!on) { void toggle(purpose.key); return; }
              confirm.ask({
                title: `Desligar ${purpose.name} no site?`,
                text: purpose.key === "venda"
                  ? "O link Comprar sai do menu do site na hora. A busca continua mostrando os imóveis à venda."
                  : `${purpose.name} sai do menu, da busca e da página inicial na hora. Os imóveis continuam no CRM e você pode ligar de novo quando quiser.`,
                action: "Desligar",
                run: () => void toggle(purpose.key),
              });
            }}
          />
        );
      })}
      {confirm.dialog}
    </Section>
  );
}

/* ---------------------------------------------------------------- menu do topo */

const TYPE_LABEL: Record<SiteMenuItem["link_type"], string> = { page: "Página", filter: "Filtro", external: "Link externo" };
const PAGES = [["", "Início"], ["imoveis", "Imóveis"], ["sobre", "Sobre"], ["contato", "Contato"], ["favoritos", "Favoritos"]] as const;

type Draft = { id: string | null; label: string; link_type: SiteMenuItem["link_type"]; href: string; open_in_new_tab: boolean; fixed?: EditorialFixedMenuItem };
type MenuLine = { id: string; label: string; sub: string; badge: string; active: boolean; row: SiteMenuItem | null; fixed: EditorialFixedMenuItem | null };

export function MenuSection({ canManage, isEditorial }: Readonly<{ canManage: boolean; isEditorial: boolean }>) {
  const { data: raw = [], isLoading, isError, refetch } = useSiteMenuItems();
  const { data: propertyTypes = [] } = usePropertyTypes();
  const organizationId = useOptionalActiveOrganizationId();
  const queryClient = useQueryClient();
  const createItem = useCreateMenuItem();
  const updateItem = useUpdateMenuItem();
  const deleteItem = useDeleteMenuItem();
  const reorderItems = useReorderMenuItems();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [working, setWorking] = useState(false);
  const confirm = useConfirm();
  const items = useMemo(() => [...raw].sort((a, b) => a.position - b.position), [raw]);
  const describe = (item: SiteMenuItem) => (item.link_type === "external" ? item.href.replace(/^https?:\/\//, "") : `/${item.href}`);
  // No Editorial a lista mostra o que o site realmente exibe: os cinco itens do modelo e os links extras.
  const lines = useMemo<MenuLine[]>(() => {
    if (!isEditorial) {
      return items.map((row) => ({ id: row.id, label: row.label, sub: `${describe(row)}${row.open_in_new_tab ? " · nova aba" : ""}`, badge: TYPE_LABEL[row.link_type], active: row.is_active, row, fixed: null }));
    }
    return resolveEditorialMenu(items).map((entry) => entry.kind === "fixed"
      ? {
          id: entry.id,
          label: entry.label,
          sub: entry.fixed.key === "locacao" || entry.fixed.key === "lancamento"
            ? `${entry.fixed.description} · ao desligar, sai também da busca e da página inicial`
            : entry.fixed.description,
          badge: "Do modelo",
          active: entry.active,
          row: entry.row,
          fixed: entry.fixed,
        }
      : { id: entry.id, label: entry.label, sub: `${describe(entry.row)}${entry.row.open_in_new_tab ? " · nova aba" : ""}`, badge: TYPE_LABEL[entry.row.link_type], active: entry.active, row: entry.row, fixed: null });
  }, [isEditorial, items]);
  const busy = working || createItem.isPending || updateItem.isPending || deleteItem.isPending || reorderItems.isPending;

  /**
   * Editorial: grava os itens do modelo que ainda não têm linha (na ordem em que
   * estão na tela) e só então aplica a mudança pedida. Devolve o id real de cada linha.
   */
  const runEditorial = async (action: (rowId: (lineId: string) => string, organizationId: string) => Promise<void>, done?: string) => {
    if (!organizationId || working) return false;
    setWorking(true);
    try {
      const ids = new Map<string, string>();
      let created = false;
      for (const [position, line] of lines.entries()) {
        if (line.row) { ids.set(line.id, line.row.id); continue; }
        if (!line.fixed) continue;
        const row = await siteAPI.createMenuItem({ label: line.fixed.label, link_type: line.fixed.link_type, href: line.fixed.href, open_in_new_tab: false, is_active: true, position }, organizationId);
        ids.set(line.id, row.id);
        created = true;
      }
      if (created) await siteAPI.reorderMenuItems(orderWithHidden(lines.map((line) => ids.get(line.id) || line.id)), organizationId);
      await action((lineId) => ids.get(lineId) || lineId, organizationId);
      // Same answers the Classic models give through the menu mutations.
      if (done) toast.success(done);
      return true;
    } catch (error) {
      toast.error(`Erro ao atualizar o menu: ${getErrorMessageOrFallback(error)}`);
      return false;
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["site-menu-items", organizationId] });
      setWorking(false);
    }
  };
  /** Linhas antigas que o Editorial não exibe (Início, Imóveis…) ficam depois das visíveis. */
  const orderWithHidden = (shown: string[]) => {
    const hidden = items.map((row) => row.id).filter((id) => !shown.includes(id));
    return [...shown, ...hidden].map((id, position) => ({ id, position }));
  };

  const reorder = (next: Array<{ id: string; position: number }>) => {
    if (!isEditorial) { reorderItems.mutate(next); return; }
    void runEditorial(async (rowId, organization) => {
      await siteAPI.reorderMenuItems(orderWithHidden(next.map((item) => rowId(item.id))), organization);
    });
  };
  const toggle = (line: MenuLine) => {
    if (!isEditorial) { if (line.row) updateItem.mutate({ id: line.row.id, is_active: !line.active }); return; }
    void runEditorial(async (rowId, organization) => {
      await siteAPI.updateMenuItem({ id: rowId(line.id), is_active: !line.active }, organization);
    }, "Item atualizado!");
  };
  const drag = useDragOrder(lines, reorder, !canManage || busy);

  const save = async () => {
    if (!draft || !draft.label.trim()) return;
    const payload = { label: draft.label.trim(), link_type: draft.link_type, href: draft.href.trim(), open_in_new_tab: draft.open_in_new_tab };
    if (isEditorial) {
      const saved = await runEditorial(async (rowId, organization) => {
        if (draft.fixed && draft.id) await siteAPI.updateMenuItem({ id: rowId(draft.id), label: payload.label }, organization);
        else if (draft.id) await siteAPI.updateMenuItem({ id: draft.id, ...payload }, organization);
        else await siteAPI.createMenuItem({ ...payload, is_active: true, position: items.length + lines.length }, organization);
      }, draft.id ? "Item atualizado!" : "Item de menu adicionado!");
      if (saved) setDraft(null);
      return;
    }
    try {
      if (draft.id) await updateItem.mutateAsync({ id: draft.id, ...payload });
      else await createItem.mutateAsync({ ...payload, is_active: true, position: items.length });
      setDraft(null);
    } catch {
      // The mutation shows the error; the form stays open.
    }
  };
  const filterOptions = [...propertyTypes.map((type) => [`imoveis?tipo=${type}`, type] as const), ["imoveis?finalidade=locacao", "Aluguel"] as const, ["imoveis?finalidade=lancamento", "Lançamentos"] as const];

  return (
    <Section
      tourId="site-menu-settings"
      icon={<Svg><path d="M4 6h16M4 12h16M4 18h16" /></Svg>}
      title="Menu do topo"
      sub={isEditorial ? "Mude o texto, a ordem e o que aparece. Desligar Alugar ou Lançamentos tira a finalidade do site inteiro" : "Ordem dos links do topo do site"}
      actions={(
        <button type="button" className={B_SM} disabled={!canManage || busy} onClick={() => setDraft({ id: null, label: "", link_type: isEditorial ? "external" : "page", href: "", open_in_new_tab: false })}>
          <PlusIcon /> Adicionar link
        </button>
      )}
    >
      {isLoading ? <p className={SS}>Carregando o menu…</p> : null}
      {isError ? <div className={ROW}><span className="flex-1">Não foi possível carregar o menu.</span><button type="button" className={B_SM} onClick={() => void refetch()}>Tentar de novo</button></div> : null}

      {!isLoading && !isError ? lines.map((line, index) => (
        <div key={line.id} {...drag.rowProps(index)} className={cn(ROW, drag.dragIndex === index && "opacity-50", drag.overIndex === index && drag.dragIndex !== index && "shadow-[inset_0_2px_0_#ff4529]")}>
          <Grip label={line.label} disabled={!canManage || busy} onMove={(direction) => drag.move(index, index + direction)} />
          <button
            type="button"
            className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left font-light text-inherit"
            disabled={!canManage}
            title={line.fixed ? "Editar texto" : "Editar link"}
            onClick={() => setDraft(line.fixed
              ? { id: line.id, label: line.label, link_type: line.fixed.link_type, href: line.fixed.href, open_in_new_tab: false, fixed: line.fixed }
              : line.row ? { id: line.row.id, label: line.row.label, link_type: line.row.link_type, href: line.row.href, open_in_new_tab: line.row.open_in_new_tab } : null)}
          >
            <span className="block">{line.label}</span>
            <span className={cn(SS, "block truncate")}>{line.sub}</span>
          </button>
          <Badge tone="g" dot={false}>{line.badge}</Badge>
          <Toggle on={line.active} label={`Mostrar ${line.label}`} disabled={!canManage || busy} onClick={() => toggle(line)} />
        </div>
      )) : null}

      {draft ? (
        <div className={cn(ROW, "flex-col items-stretch gap-[10px] p-3")}>
          {!isEditorial ? (
            <Seg
              label="Tipo de link"
              value={draft.link_type}
              options={[["page", "Página"], ["filter", "Filtro"], ["external", "Link externo"]]}
              onChange={(type) => setDraft({ ...draft, link_type: type, href: "" })}
            />
          ) : null}
          {!isEditorial && draft.link_type === "page" ? (
            <Seg label="Página" value={draft.href as (typeof PAGES)[number][0]} options={PAGES} onChange={(href) => setDraft({ ...draft, href, label: draft.label || PAGES.find(([id]) => id === href)?.[1] || "" })} />
          ) : null}
          {!isEditorial && draft.link_type === "filter" ? (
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
            <TextField label={draft.fixed ? `Texto no menu (${draft.fixed.label})` : "Texto do link"} required value={draft.label} maxLength={40} placeholder={draft.fixed ? draft.fixed.label : "Ex.: Trabalhe conosco"} onChange={(label) => setDraft({ ...draft, label })} />
            {!draft.fixed && draft.link_type === "external" ? <TextField label="Endereço (URL)" required inputMode="url" value={draft.href} placeholder="https://…" onChange={(href) => setDraft({ ...draft, href })} /> : null}
          </div>
          <div className="flex flex-wrap items-center gap-[10px]">
            <span className="flex flex-1 items-center gap-[10px]">
              {!draft.fixed ? (
                <>
                  <Toggle on={draft.open_in_new_tab} label="Abrir em nova aba" onClick={() => setDraft({ ...draft, open_in_new_tab: !draft.open_in_new_tab })} />
                  <span>Abrir em nova aba</span>
                </>
              ) : null}
            </span>
            {draft.id && !draft.fixed ? (
              <button type="button" className={cn(B_SM, "bg-[#f4f5f6] text-[#d6331a] dark:bg-white/[.04]")} disabled={busy} onClick={() => { const id = draft.id; if (id) confirm.ask({ title: `Remover o link “${draft.label}”?`, text: "Ele sai do menu do site na hora.", action: "Remover", run: () => deleteItem.mutate(id, { onSuccess: () => setDraft(null) }) }); }}>
                Remover link
              </button>
            ) : null}
            <button type="button" className={cn(B_SM, "bg-[#f4f5f6] dark:bg-white/[.04]")} onClick={() => setDraft(null)}>Cancelar</button>
            <button
              type="button"
              className={cn(B_SM, "bg-[#ff4529] font-normal text-white dark:bg-[#ff4529]")}
              disabled={busy || !draft.label.trim() || (!draft.fixed && draft.link_type !== "page" && !draft.href.trim())}
              onClick={() => void save()}
            >
              {draft.fixed ? "Salvar texto" : draft.id ? "Salvar link" : "Adicionar link"}
            </button>
          </div>
        </div>
      ) : null}
      {!isEditorial && !isLoading && !isError && items.length === 0 && !draft ? <p className={SS}>Nenhum link no menu. Use “Adicionar link”.</p> : null}
      {confirm.dialog}
    </Section>
  );
}
