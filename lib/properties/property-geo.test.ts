import assert from "node:assert/strict";
import test from "node:test";
import { areaKey, areaQuery, cityKey, isValidLatLng, missingAreaLookups, resolvePropertyPoint, spreadAround, type LatLng } from "./property-geo";

const asaNorte: LatLng = [-15.76, -47.88];
const brasilia: LatLng = [-15.79, -47.88];
const areas = new Map<string, LatLng>([[areaKey("Asa Norte", "Brasília", "DF"), asaNorte], [cityKey("Brasília", "DF"), brasilia]]);
const condominiums = new Map<string, LatLng>([["c1", [-15.75, -47.89]]]);

test("usa o ponto do imóvel quando existe", () => {
  const point = resolvePropertyPoint({ id: "p1", latitude: -15.7, longitude: -47.9, bairro: "Asa Norte", cidade: "Brasília" }, condominiums, areas);
  assert.deepEqual(point, { point: [-15.7, -47.9], precision: "exact" });
});

test("cai para o condomínio, depois o bairro, depois a cidade", () => {
  assert.equal(resolvePropertyPoint({ id: "p1", condominium_id: "c1" }, condominiums, areas)?.precision, "condominium");
  assert.equal(resolvePropertyPoint({ id: "p1", bairro: "asa norte", cidade: "Brasilia", uf: "df" }, condominiums, areas)?.precision, "neighborhood");
  assert.equal(resolvePropertyPoint({ id: "p1", bairro: "Lago Sul", cidade: "Brasília", uf: "DF" }, condominiums, areas)?.precision, "city");
  assert.equal(resolvePropertyPoint({ id: "p1", bairro: "Centro", cidade: "Goiânia", uf: "GO" }, condominiums, areas), null);
});

test("espalha imóveis do mesmo bairro sempre no mesmo lugar", () => {
  const first = spreadAround(asaNorte, "a");
  assert.deepEqual(first, spreadAround(asaNorte, "a"));
  assert.notDeepEqual(first, spreadAround(asaNorte, "b"));
  assert.ok(Math.abs(first[0] - asaNorte[0]) <= 0.0032 && Math.abs(first[1] - asaNorte[1]) <= 0.0032);
});

test("ignora coordenadas inválidas", () => {
  assert.equal(isValidLatLng(0, 0), false);
  assert.equal(isValidLatLng(91, 10), false);
  assert.equal(isValidLatLng(null, 10), false);
  assert.equal(isValidLatLng(-15.7, -47.9), true);
});

test("lista só os bairros e cidades que faltam", () => {
  const lookups = missingAreaLookups([
    { id: "1", latitude: -15.7, longitude: -47.9, bairro: "Noroeste", cidade: "Brasília", uf: "DF" },
    { id: "2", condominium_id: "c1", bairro: "Sudoeste", cidade: "Brasília", uf: "DF" },
    { id: "3", bairro: "Asa Sul", cidade: "Brasília", uf: "DF" },
    { id: "4", bairro: "Asa Sul", cidade: "Brasília", uf: "DF" },
    { id: "5", bairro: "Centro" },
  ], condominiums);
  assert.deepEqual(lookups.map((lookup) => lookup.query), ["Asa Sul, Brasília, DF, Brasil", "Brasília, DF, Brasil"]);
  assert.equal(areaQuery(null, "Brasília", null), "Brasília, Brasil");
});
