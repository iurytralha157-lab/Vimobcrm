import assert from "node:assert/strict";
import test from "node:test";

import { customDateFilterSchema, describeCustomDateFilter, resolveCustomDateFilter } from "./custom-date-filter";

const now = new Date(2026, 11, 18, 10, 30);
const field = "data_ultima_alteracao";

test("períodos relativos viram dias locais", () => {
  assert.deepEqual(resolveCustomDateFilter({ field, preset: "today", from: null, to: null }, now),
    { customDateField: field, customDateFrom: "2026-12-18", customDateTo: "2026-12-18" });
  assert.deepEqual(resolveCustomDateFilter({ field, preset: "last30days", from: null, to: null }, now),
    { customDateField: field, customDateFrom: "2026-11-19", customDateTo: "2026-12-18" });
  assert.deepEqual(resolveCustomDateFilter({ field, preset: "olderThan90days", from: null, to: null }, now),
    { customDateField: field, customDateTo: "2026-09-18" });
});

test("datas escolhidas aceitam só início, só fim ou as duas", () => {
  assert.deepEqual(resolveCustomDateFilter({ field, preset: "custom", from: "2026-11-01", to: null }, now),
    { customDateField: field, customDateFrom: "2026-11-01" });
  assert.equal(resolveCustomDateFilter({ field, preset: "custom", from: null, to: null }, now), null);
  assert.equal(resolveCustomDateFilter({ field, preset: "custom", from: "2026-12-01", to: "2026-11-01" }, now), null);
  assert.equal(describeCustomDateFilter({ field, preset: "custom", from: "2026-11-01", to: "2026-11-30" }), "01/11/2026 a 30/11/2026");
});

test("o filtro salvo recusa campo e data inválidos", () => {
  assert.equal(customDateFilterSchema.safeParse({ field: "Data;drop", preset: "today" }).success, false);
  assert.equal(customDateFilterSchema.safeParse({ field, preset: "custom", from: "2026-02-30" }).success, false);
  assert.equal(customDateFilterSchema.safeParse({ field, preset: "custom", from: "2026-02-28" }).success, true);
});
