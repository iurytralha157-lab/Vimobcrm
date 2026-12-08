import assert from "node:assert/strict";
import test from "node:test";
import { PropertyCepRequests } from "@/lib/properties/property-cep-request";
import { PropertyFormSubmission } from "@/lib/properties/property-form-submission";
import { propertyUpdateInputSchema } from "@/lib/validation/properties";
import { propertySchemaIssuesToForm } from "@/components/features/properties/property-form/property-form-schema-issues";
import { initialFormData } from "@/components/features/properties/property-form/property-form-model";
import { selectPropertyOwner } from "@/components/features/properties/property-form/property-owner-selection";
import { VimobAPIError } from "@/lib/api/vimob-error";
import { claimPropertyCatalogSeed, propertyCatalogNeedsDefaults, seedPropertyCatalogWithRetry } from "@/lib/properties/property-catalog-seed";

test("semeadura de catálogo exige consulta concluída, válida e vazia", () => {
  const read = { data: [], isSuccess: true, isFetching: false, isPlaceholderData: false };
  assert.equal(propertyCatalogNeedsDefaults(read), true);
  for (const state of [
    { ...read, isSuccess: false },
    { ...read, isFetching: true },
    { ...read, isPlaceholderData: true },
    { ...read, data: undefined },
    { ...read, data: [{ name: "Piscina" }] },
  ]) {
    assert.equal(propertyCatalogNeedsDefaults(state), false);
  }
});

test("semeadura de catálogo resiste a renders repetidos e separa organização, sessão e tipo", () => {
  const scope = { actorId: "actor-a", organizationId: "org-a", sessionId: "session-a" };
  let seedCalls = 0;
  for (let render = 0; render < 300; render++) {
    if (claimPropertyCatalogSeed(scope, "features")) seedCalls++;
    if (claimPropertyCatalogSeed(scope, "proximities")) seedCalls++;
  }
  assert.equal(seedCalls, 2);

  assert.equal(claimPropertyCatalogSeed({ ...scope, organizationId: "org-b" }, "features"), true);
  assert.equal(claimPropertyCatalogSeed(scope, "features"), false);
  assert.equal(claimPropertyCatalogSeed({ ...scope, sessionId: "session-b" }, "features"), true);
  assert.equal(claimPropertyCatalogSeed({ ...scope, sessionId: "session-b" }, "features"), false);
  assert.equal(claimPropertyCatalogSeed({ ...scope, actorId: "actor-b", sessionId: "session-c" }, "features"), true);
});

test("semeadura de catálogo tenta uma única vez após falha transitória e nunca sobrepõe envios", async () => {
  let calls = 0;
  let inFlight = 0;
  const transient = new VimobAPIError("Indisponibilidade sintética", { code: "api_unavailable", status: 503 });
  await assert.rejects(seedPropertyCatalogWithRetry(async () => {
    calls++;
    assert.equal(inFlight++, 0);
    try {
      await Promise.resolve();
      throw transient;
    } finally {
      inFlight--;
    }
  }, () => true), (error) => error === transient);
  assert.equal(calls, 2);
  assert.equal(inFlight, 0);
});

test("semeadura de catálogo não repete erro de permissão nem faz novo envio após troca de escopo", async () => {
  for (const [status, code, active] of [
    [403, "api_unavailable", true],
    [429, "api_timeout", true],
    [503, "api_error", false],
  ] as const) {
    let calls = 0;
    const failure = new VimobAPIError("Falha sintética", { code, status });
    await assert.rejects(seedPropertyCatalogWithRetry(async () => {
      calls++;
      throw failure;
    }, () => active), (error) => error === failure);
    assert.equal(calls, 1);
  }
});

test("mudança manual impede resposta de CEP atrasada mesmo quando o transporte resolve após abort", async () => {
  const requests = new PropertyCepRequests();
  const pending = requests.begin();
  let resolve!: (value: string) => void;
  const lookup = new Promise<string>((finish) => { resolve = finish; });
  let selectedUF = "RJ";
  const apply = lookup.then((uf) => {
    if (requests.isCurrent(pending)) selectedUF = uf;
  });
  requests.invalidate();
  resolve("SP");
  await apply;
  assert.equal(selectedUF, "RJ");
  assert.equal(pending.controller.signal.aborted, true);
});

test("uma falha antiga não encerra a reconsulta atual do mesmo CEP", () => {
  const requests = new PropertyCepRequests();
  const previous = requests.begin();
  const current = requests.begin();
  assert.equal(requests.owns(previous), false);
  requests.finish(previous);
  assert.equal(requests.isCurrent(current), true);
});

test("o guard do envio bloqueia callbacks atrasados e duplo clique até confirmação completa", () => {
  const submission = new PropertyFormSubmission();
  const first = submission.begin();
  assert.notEqual(first, null);
  assert.equal(submission.canEdit(), false);
  assert.equal(submission.begin(), null);
  submission.finish(first!);
  assert.equal(submission.canEdit(), true);
  const second = submission.begin();
  submission.finish(first!);
  assert.equal(submission.canEdit(), false);
  submission.finish(second!);
  assert.equal(submission.canEdit(), true);
});

test("proprietário B não herda contatos de A; modo manual limpa apenas os dados do proprietário", () => {
  const first = selectPropertyOwner({ ...initialFormData, title: "Casa" }, { id: "owner-a", name: "A", cellphone: "111" });
  const second = selectPropertyOwner(first, { id: "owner-b", name: "B", email: "b@example.test" });
  assert.equal(second.owner_cellphone, "");
  assert.equal(second.owner_email, "b@example.test");
  const manual = selectPropertyOwner(second, null);
  assert.equal(manual.owner_name, "");
  assert.equal(manual.owner_cellphone, "");
  assert.equal(manual.owner_email, "");
  assert.equal(manual.title, "Casa");
  assert.equal(first.owner_cellphone, "111");
});

test("suítes negativas rejeitadas pelo schema geram foco e mensagem no campo correto", () => {
  const parsed = propertyUpdateInputSchema.safeParse({
    title: "Casa", suites: -1, expected_updated_at: "2026-10-12T12:00:00Z",
  });
  assert.equal(parsed.success, false);
  if (parsed.success) return;
  assert.deepEqual(propertySchemaIssuesToForm(parsed.error.issues), [{
    label: "Suítes", tab: "characteristics", fieldId: "property-suites",
    message: parsed.error.issues[0]?.message,
  }]);
});
