import assert from "node:assert/strict";
import test from "node:test";
import {
  EMPTY_PROPERTY_CRITERIA,
  criteriaFromLead,
  formatShortMoney,
  neighborhoodPriceStats,
  parsePriceRange,
  priceTone,
  rankPropertyMatches,
  relaxedListFilters,
  scorePropertyMatch,
  type MatchableProperty,
  type PropertySearchCriteria,
} from "./property-match";

const apartment: MatchableProperty = {
  id: "p1",
  tipo_de_imovel: "Apartamento",
  tipo_de_negocio: "Venda",
  bairro: "Asa Norte",
  cidade: "Brasília",
  quartos: 3,
  vagas: 2,
  area_util: 92,
  preco: 890_000,
  aceita_financiamento: true,
};

test("lê as faixas de valor do formulário do lead", () => {
  assert.deepEqual(parsePriceRange("Até R$ 300 mil"), { min: null, max: 300_000 });
  assert.deepEqual(parsePriceRange("R$ 300 a 600 mil"), { min: 300_000, max: 600_000 });
  assert.deepEqual(parsePriceRange("R$ 600 mil a 1 mi"), { min: 600_000, max: 1_000_000 });
  assert.deepEqual(parsePriceRange("R$ 1 a 2 mi"), { min: 1_000_000, max: 2_000_000 });
  assert.deepEqual(parsePriceRange("Acima de R$ 2 mi"), { min: 2_000_000, max: null });
  assert.equal(parsePriceRange(""), null);
  assert.equal(parsePriceRange("sem faixa"), null);
});

test("monta a busca com o imóvel vinculado e a faixa do lead", () => {
  const criteria = criteriaFromLead({ faixa_valor_imovel: "R$ 600 mil a 1 mi" }, apartment);
  assert.equal(criteria.deal, "venda");
  assert.deepEqual(criteria.types, ["Apartamento"]);
  assert.deepEqual(criteria.neighborhoods, ["Asa Norte"]);
  assert.equal(criteria.city, "Brasília");
  assert.equal(criteria.bedroomsMin, 3);
  assert.equal(criteria.parkingMin, 2);
  assert.equal(criteria.priceMin, 600_000);
  assert.equal(criteria.priceMax, 1_000_000);
  assert.equal(criteria.areaMin, 80);
});

test("sem faixa, usa o valor de interesse com 20% para cada lado", () => {
  const criteria = criteriaFromLead({ valor_interesse: 900_000 }, null);
  assert.equal(criteria.priceMin, 720_000);
  assert.equal(criteria.priceMax, 1_080_000);
  assert.deepEqual(criteria.types, []);
});

test("aluguel usa o valor de locação", () => {
  const rental = { ...apartment, tipo_de_negocio: "Aluguel", preco: null, valor_locacao: 3_200 };
  const criteria = criteriaFromLead(null, rental);
  assert.equal(criteria.deal, "locacao");
  assert.equal(criteria.priceMin, 2_600);
  assert.equal(criteria.priceMax, 3_800);
});

test("os filtros da API trazem também os que quase combinam", () => {
  const criteria: PropertySearchCriteria = { ...EMPTY_PROPERTY_CRITERIA, deal: "venda", types: ["Apartamento"], bedroomsMin: 3, priceMin: 700_000, priceMax: 1_000_000 };
  assert.deepEqual(relaxedListFilters(criteria, "Noroeste", true), {
    status: "ativo",
    tipo_de_negocio: "Venda",
    tipo_de_imovel: "Apartamento",
    bairro: "Noroeste",
    quartos_min: "2",
    valor_min: "595000",
    valor_max: "1150000",
  });
  const twoTypes = relaxedListFilters({ ...criteria, types: ["Apartamento", "Cobertura"] });
  assert.equal(twoTypes.tipo_de_imovel, undefined);
});

test("selecionar uma carteira aplica os mesmos filtros do catálogo de imóveis", () => {
  assert.deepEqual(relaxedListFilters({ ...EMPTY_PROPERTY_CRITERIA, catalog: "ready" }), {
    portfolio_type: "ready",
  });
  assert.deepEqual(relaxedListFilters({ ...EMPTY_PROPERTY_CRITERIA, catalog: "third_party", deal: "locacao" }), {
    tipo_de_negocio: "Aluguel", portfolio_type: "third_party",
  });
  assert.deepEqual(relaxedListFilters({ ...EMPTY_PROPERTY_CRITERIA, catalog: "launches" }), {
    tipo_de_negocio: "Lançamento",
  });
  assert.deepEqual(relaxedListFilters({ ...EMPTY_PROPERTY_CRITERIA, catalog: "rentals", deal: "locacao" }), {
    tipo_de_negocio: "rental_catalog",
  });
});

test("busca sem lead começa sem restrição e usa o valor da modalidade de cada imóvel", () => {
  assert.deepEqual(relaxedListFilters(EMPTY_PROPERTY_CRITERIA), {});
  const rental = { ...apartment, tipo_de_negocio: "Temporada", preco: null, valor_locacao: 3_200 };
  const criteria = { ...EMPTY_PROPERTY_CRITERIA, priceMin: 3_000, priceMax: 4_000 };
  assert.equal(scorePropertyMatch(rental, criteria).score, 100);
});

test("nota 100 quando tudo bate e mostra o que não bate", () => {
  const criteria: PropertySearchCriteria = {
    ...EMPTY_PROPERTY_CRITERIA,
    types: ["apartamento"],
    neighborhoods: ["Asa Norte", "Noroeste"],
    bedroomsMin: 3,
    parkingMin: 2,
    priceMin: 700_000,
    priceMax: 1_000_000,
    needs: ["financiamento"],
  };
  assert.equal(scorePropertyMatch(apartment, criteria).score, 100);

  const oneParking = scorePropertyMatch({ ...apartment, vagas: 1 }, criteria);
  assert.ok(oneParking.score! < 100 && oneParking.score! > 90);
  assert.deepEqual(oneParking.checks.find((check) => check.key === "parking"), { key: "parking", label: "1 vaga (pediu 2)", state: "near" });

  const expensive = scorePropertyMatch({ ...apartment, preco: 1_100_000 }, criteria);
  assert.deepEqual(expensive.checks.find((check) => check.key === "price"), { key: "price", label: "R$ 1,1 mi (acima)", state: "near" });

  const elsewhere = scorePropertyMatch({ ...apartment, bairro: "Guará" }, criteria);
  assert.equal(elsewhere.checks.find((check) => check.key === "neighborhood")?.state, "miss");
});

test("sem critério não há nota", () => {
  assert.deepEqual(scorePropertyMatch(apartment, EMPTY_PROPERTY_CRITERIA), { score: null, checks: [] });
});

test("junta as buscas por bairro sem repetir e ordena pela nota", () => {
  const criteria: PropertySearchCriteria = { ...EMPTY_PROPERTY_CRITERIA, bedroomsMin: 3, neighborhoods: ["Asa Norte"] };
  const twoBedrooms = { ...apartment, id: "p2", quartos: 2 };
  const far = { ...apartment, id: "p3", quartos: 1, bairro: "Guará" };
  const ranked = rankPropertyMatches([[twoBedrooms, apartment], [apartment, far]], criteria);
  assert.deepEqual(ranked.map((item) => item.property.id), ["p1", "p2"]);
});

test("preço do m² por bairro usa a mediana", () => {
  const stats = neighborhoodPriceStats([
    apartment,
    { ...apartment, id: "p2", preco: 1_000_000, area_util: 100 },
    { ...apartment, id: "p3", preco: 2_000_000, area_util: 100 },
    { ...apartment, id: "p4", bairro: "Guará", preco: 500_000, area_util: 100 },
    { ...apartment, id: "p5", bairro: "Guará", preco: null },
    { ...apartment, id: "p6", tipo_de_negocio: "Aluguel", valor_locacao: 3_000 },
  ], "venda");
  assert.deepEqual(stats.map((stat) => [stat.name, stat.count, stat.medianPerSquareMeter]), [
    ["Asa Norte", 3, 10_000],
    ["Guará", 1, 5_000],
  ]);
});

test("formata valores curtos e a escala de cor", () => {
  assert.equal(formatShortMoney(890_000), "R$ 890 mil");
  assert.equal(formatShortMoney(1_080_000), "R$ 1,08 mi");
  assert.equal(formatShortMoney(3_200), "R$ 3,2 mil");
  assert.equal(priceTone(5_000, 5_000, 10_000), 0);
  assert.equal(priceTone(10_000, 5_000, 10_000), 4);
  assert.equal(priceTone(7_000, 7_000, 7_000), 2);
});
