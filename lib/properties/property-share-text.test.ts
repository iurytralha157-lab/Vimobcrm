import assert from "node:assert/strict";
import test from "node:test";
import { buildPropertyShareText } from "./property-share-text";

test("monta a mensagem com um imóvel e o link do site", () => {
  const text = buildPropertyShareText([
    { id: "p1", title: "Apartamento 3 quartos", tipo_de_negocio: "Venda", bairro: "Asa Norte", cidade: "Brasília", preco: 890_000, quartos: 3, vagas: 2, area_util: 92 },
  ], { leadName: "Carlos Menezes", linkFor: () => "https://site.com/imovel/AP201" });
  assert.equal(text, [
    "Oi, Carlos! Separei um imóvel que combina com o que você procura:",
    "",
    "• Apartamento 3 quartos\n  Asa Norte, Brasília\n  R$ 890 mil · 3 quartos · 2 vagas · 92 m²\n  https://site.com/imovel/AP201",
    "",
    "Quer que eu marque uma visita?",
  ].join("\n"));
});

test("vários imóveis, aluguel e sem nome", () => {
  const text = buildPropertyShareText([
    { id: "p1", tipo_de_imovel: "Kitnet", tipo_de_negocio: "Aluguel", bairro: "Asa Sul", valor_locacao: 3_200, quartos: 1 },
    { id: "p2", tipo_de_imovel: "Casa", tipo_de_negocio: "Aluguel", valor_locacao: 9_000 },
  ]);
  assert.match(text, /^Oi! Separei 2 imóveis/);
  assert.match(text, /• Kitnet na Asa Sul\n {2}Asa Sul\n {2}R\$ 3,2 mil\/mês · 1 quarto/);
  assert.match(text, /• Casa\n {2}R\$ 9 mil\/mês/);
});
