import assert from "node:assert/strict";
import test from "node:test";

import { getEditorialPurposes, normalizeMenuHref, resolveEditorialMenu, type EditorialMenuRow } from "./editorial-menu";

let seq = 0;
function row(patch: Partial<EditorialMenuRow> & { href: string; label: string }): EditorialMenuRow {
  seq += 1;
  return { id: `row-${seq}`, link_type: "page", position: seq, open_in_new_tab: false, is_active: true, ...patch };
}

const labels = (rows: EditorialMenuRow[]) => resolveEditorialMenu(rows).filter((entry) => entry.active).map((entry) => entry.label);

test("sem linhas, o menu do Editorial mostra os cinco itens do modelo", () => {
  assert.deepEqual(labels([]), ["Comprar", "Alugar", "Lançamentos", "Sobre", "Contato"]);
  assert.deepEqual(getEditorialPurposes([]), { rent: true, launch: true });
});

test("menu antigo dos modelos clássicos não muda o Editorial", () => {
  const legacy = [
    row({ label: "HOME", href: "" }),
    row({ label: "IMOVEIS", href: "imoveis" }),
    row({ label: "APARTAMENTO", link_type: "filter", href: "imoveis?tipo=Apartamento" }),
    row({ label: "SOBRE", href: "sobre" }),
    row({ label: "CONTATO", href: "contato" }),
    row({ label: "Blog", link_type: "external", href: "https://blog.exemplo.com" }),
  ];
  assert.deepEqual(labels(legacy), ["Comprar", "Alugar", "Lançamentos", "Sobre", "Contato", "Blog"]);
});

test("desligar Alugar e Lançamentos tira os itens e as finalidades", () => {
  const rows = [
    row({ label: "Alugar", link_type: "filter", href: "imoveis?finalidade=locacao", is_active: false }),
    row({ label: "Lançamentos", link_type: "filter", href: "/imoveis?finalidade=lancamento", is_active: false }),
  ];
  assert.deepEqual(labels(rows), ["Comprar", "Sobre", "Contato"]);
  assert.deepEqual(getEditorialPurposes(rows), { rent: false, launch: false });
});

test("com os cinco itens gravados, vale a ordem e o texto escolhidos", () => {
  const rows = [
    row({ label: "Fale conosco", href: "contato", position: 0 }),
    row({ label: "Blog", link_type: "external", href: "https://blog.exemplo.com", position: 1 }),
    row({ label: "Comprar", link_type: "filter", href: "imoveis?finalidade=venda", position: 2 }),
    row({ label: "Locação", link_type: "filter", href: "imoveis?finalidade=locacao", position: 3 }),
    row({ label: "Lançamentos", link_type: "filter", href: "imoveis?finalidade=lancamento", position: 4, is_active: false }),
    row({ label: "SOBRE", href: "sobre", position: 5 }),
    row({ label: "IMOVEIS", href: "imoveis", position: 6 }),
  ];
  assert.deepEqual(labels(rows), ["Fale conosco", "Blog", "Comprar", "Locação", "Sobre"]);
  assert.deepEqual(getEditorialPurposes(rows), { rent: true, launch: false });
});

test("endereço do menu é comparado sem barras nem maiúsculas", () => {
  assert.equal(normalizeMenuHref(" /Imoveis/?finalidade=locacao "), "imoveis?finalidade=locacao");
  assert.equal(normalizeMenuHref("/sobre/"), "sobre");
});
