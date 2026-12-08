/**
 * Menu do topo do modelo Editorial.
 *
 * Comprar, Alugar, Lançamentos, Sobre e Contato nascem com o modelo. Cada um
 * pode ganhar uma linha em `site_menu_items` (casada pelo endereço) e então
 * passa a obedecer ao texto, à ordem e ao liga/desliga dessa linha. Sem linha,
 * o item aparece no lugar e com o texto padrão.
 *
 * Desligar "Alugar" ou "Lançamentos" tira a finalidade do site inteiro: menu,
 * busca da capa, filtros e blocos da página inicial.
 */

export type EditorialMenuRow = {
  id: string;
  label: string;
  link_type: string;
  href: string;
  position: number;
  open_in_new_tab?: boolean | null;
  is_active?: boolean | null;
};

export type EditorialFixedKey = "venda" | "locacao" | "lancamento" | "sobre" | "contato";

export type EditorialFixedMenuItem = {
  key: EditorialFixedKey;
  label: string;
  description: string;
  link_type: "filter" | "page";
  href: string;
};

export const EDITORIAL_FIXED_MENU: readonly EditorialFixedMenuItem[] = [
  { key: "venda", label: "Comprar", description: "Imóveis à venda", link_type: "filter", href: "imoveis?finalidade=venda" },
  { key: "locacao", label: "Alugar", description: "Imóveis para alugar", link_type: "filter", href: "imoveis?finalidade=locacao" },
  { key: "lancamento", label: "Lançamentos", description: "Imóveis em lançamento", link_type: "filter", href: "imoveis?finalidade=lancamento" },
  { key: "sobre", label: "Sobre", description: "/sobre", link_type: "page", href: "sobre" },
  { key: "contato", label: "Contato", description: "/contato", link_type: "page", href: "contato" },
];

const BUILT_IN_PATHS = new Set(["", "imoveis", "sobre", "contato", "favoritos"]);

export type EditorialMenuEntry<T extends EditorialMenuRow> =
  | { kind: "fixed"; id: string; fixed: EditorialFixedMenuItem; label: string; active: boolean; row: T | null }
  | { kind: "extra"; id: string; label: string; active: boolean; row: T };

export function normalizeMenuHref(raw: string) {
  return raw.trim().replace(/^\/+/, "").replace(/\/+(?=\?|$)/, "").toLowerCase();
}

function isExternalRow(row: EditorialMenuRow) {
  return row.link_type === "external" || /^https?:\/\//i.test(row.href.trim());
}

function fixedLabel(fixed: EditorialFixedMenuItem, row: EditorialMenuRow | null) {
  const custom = row?.label.trim() || "";
  // Menus antigos trazem "SOBRE"/"CONTATO" em maiúsculas; isso é o padrão, não um texto escolhido.
  if (!custom || custom.toLowerCase() === fixed.label.toLowerCase()) return fixed.label;
  return custom;
}

/** Itens do menu do Editorial, já na ordem em que aparecem (inclui os desligados). */
export function resolveEditorialMenu<T extends EditorialMenuRow>(rows: readonly T[]): EditorialMenuEntry<T>[] {
  const sorted = [...rows].sort((a, b) => (a.position || 0) - (b.position || 0));
  const fixedByHref = new Map(EDITORIAL_FIXED_MENU.map((fixed) => [fixed.href, fixed]));
  const rowByKey = new Map<EditorialFixedKey, T>();
  const kindByRow = new Map<T, EditorialFixedMenuItem | "extra">();

  for (const row of sorted) {
    if (isExternalRow(row)) {
      kindByRow.set(row, "extra");
      continue;
    }
    const normalized = normalizeMenuHref(row.href);
    const fixed = fixedByHref.get(normalized);
    if (fixed && !rowByKey.has(fixed.key)) {
      rowByKey.set(fixed.key, row);
      kindByRow.set(row, fixed);
      continue;
    }
    // Páginas que o modelo já tem (início, imóveis, favoritos…) não viram link extra.
    if (!BUILT_IN_PATHS.has(normalized.split("?")[0])) kindByRow.set(row, "extra");
  }

  const fixedEntry = (fixed: EditorialFixedMenuItem): EditorialMenuEntry<T> => {
    const row = rowByKey.get(fixed.key) ?? null;
    return { kind: "fixed", id: row?.id ?? `fixed:${fixed.key}`, fixed, label: fixedLabel(fixed, row), active: row ? row.is_active !== false : true, row };
  };
  const extraEntry = (row: T): EditorialMenuEntry<T> => ({ kind: "extra", id: row.id, label: row.label, active: row.is_active !== false, row });

  if (rowByKey.size === EDITORIAL_FIXED_MENU.length) {
    return sorted.flatMap((row) => {
      const kind = kindByRow.get(row);
      if (!kind) return [];
      return [kind === "extra" ? extraEntry(row) : fixedEntry(kind)];
    });
  }

  return [
    ...EDITORIAL_FIXED_MENU.map(fixedEntry),
    ...sorted.filter((row) => kindByRow.get(row) === "extra").map(extraEntry),
  ];
}

export type EditorialPurposes = { rent: boolean; launch: boolean };

/** Finalidades que o site oferece além da venda. */
export function getEditorialPurposes(rows: readonly EditorialMenuRow[]): EditorialPurposes {
  const entries = resolveEditorialMenu(rows);
  const isOn = (key: EditorialFixedKey) => entries.some((entry) => entry.kind === "fixed" && entry.fixed.key === key && entry.active);
  return { rent: isOn("locacao"), launch: isOn("lancamento") };
}
