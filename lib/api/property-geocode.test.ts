import assert from "node:assert/strict";
import test from "node:test";
import { cachedAreaCenter, geocodeArea, parseGeocodeResponse } from "./property-geocode";

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
}

test("lê a resposta e recusa pontos fora do Brasil", () => {
  assert.deepEqual(parseGeocodeResponse([{ lat: "-15.76", lon: "-47.88" }]), [-15.76, -47.88]);
  assert.equal(parseGeocodeResponse([{ lat: "48.85", lon: "2.35" }]), null);
  assert.equal(parseGeocodeResponse([]), null);
  assert.equal(parseGeocodeResponse({}), null);
});

test("consulta só o nome da área e guarda a resposta", async () => {
  const storage = memoryStorage();
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify([{ lat: "-15.76", lon: "-47.88" }]), { status: 200 });
  };
  const lookup = { key: "asa norte|brasilia|df", query: "Asa Norte, Brasília, DF, Brasil" };
  assert.deepEqual(await geocodeArea(lookup, { fetcher, storage }), [-15.76, -47.88]);
  assert.deepEqual(await geocodeArea(lookup, { fetcher, storage }), [-15.76, -47.88]);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /countrycodes=br&q=Asa%20Norte%2C%20Bras%C3%ADlia%2C%20DF%2C%20Brasil$/);
  assert.deepEqual(cachedAreaCenter(lookup.key, storage)?.point, [-15.76, -47.88]);
});

test("guarda também quando não acha, para não repetir a consulta", async () => {
  const storage = memoryStorage();
  const fetcher = async () => new Response("[]", { status: 200 });
  const lookup = { key: "x|y|z", query: "X, Y, Z, Brasil" };
  assert.equal(await geocodeArea(lookup, { fetcher, storage }), null);
  assert.deepEqual(cachedAreaCenter(lookup.key, storage), { at: cachedAreaCenter(lookup.key, storage)!.at, point: null });
});
