import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

import { initialFormData, type PropertyFormData } from "./property-form-model";

const modulePath = "./property-form-hydration.ts";
const {
  arePropertySnapshotsEqualOutsideMedia,
  resolvePropertyFormRefetch,
  rebasePropertyFormMedia,
} = await import(modulePath);

test("privacidade das fotos rebasa só a mídia, sem esconder conflitos dos demais metadados", () => {
  const before = { title: "Casa", metadata: { financing_mode: "sim", hidden_site_image_urls: [] } };
  const after = { ...before, metadata: { financing_mode: "sim", hidden_site_image_urls: ["hidden.jpg"] } };
  assert.equal(arePropertySnapshotsEqualOutsideMedia(before, after), true);
  assert.equal(arePropertySnapshotsEqualOutsideMedia(before, { ...after, metadata: { ...after.metadata, financing_mode: "não" } }), false);
  const local = { ...initialFormData, title: "Rascunho", preco: "700000" };
  const merged = rebasePropertyFormMedia(local, { ...initialFormData, title: "Servidor", preco: "500000", imagem_principal: "new.jpg", hidden_site_image_urls: ["hidden.jpg"] });
  assert.equal(merged.title, "Rascunho");
  assert.equal(merged.preco, "700000");
  assert.equal(merged.imagem_principal, "new.jpg");
  assert.deepEqual(merged.hidden_site_image_urls, ["hidden.jpg"]);
});

test("refetch concorrente preserva rascunho e a versão-base do CAS", () => {
  assert.deepEqual(
    resolvePropertyFormRefetch({
      hydratedPropertyId: "property-1",
      hydratedUpdatedAt: "2026-09-08T10:00:00Z",
      nextPropertyId: "property-1",
      nextUpdatedAt: "2026-09-08T10:05:00Z",
      hasLocalChanges: true,
      serverChangesAreMediaOnly: false,
    }),
    {
      action: "preserve",
      expectedUpdatedAt: "2026-09-08T10:00:00Z",
    },
  );
});

test("mudança própria apenas de fotos preserva rascunho e rebasa o CAS", () => {
  const baseline = {
    id: "property-1",
    title: "Casa",
    preco: 500_000,
    metadata: { financing_mode: "sim" },
    imagem_principal: "old.jpg",
    fotos: ["old.jpg"],
    updated_at: "2026-09-08T10:00:00Z",
  };
  const afterAssetMutation = {
    ...baseline,
    imagem_principal: "new.jpg",
    fotos: ["new.jpg", "old.jpg"],
    updated_at: "2026-09-08T10:05:00Z",
  };

  assert.equal(
    arePropertySnapshotsEqualOutsideMedia(baseline, afterAssetMutation),
    true,
  );
  assert.deepEqual(
    resolvePropertyFormRefetch({
      hydratedPropertyId: "property-1",
      hydratedUpdatedAt: baseline.updated_at,
      nextPropertyId: "property-1",
      nextUpdatedAt: afterAssetMutation.updated_at,
      hasLocalChanges: true,
      serverChangesAreMediaOnly: true,
    }),
    {
      action: "preserve-and-rebase",
      expectedUpdatedAt: "2026-09-08T10:05:00Z",
    },
  );

  assert.equal(
    arePropertySnapshotsEqualOutsideMedia(baseline, {
      ...afterAssetMutation,
      preco: 550_000,
    }),
    false,
  );
});

test("refetch atualiza a revisão do rascunho ativo e protege a recuperação de outra montagem", async () => {
  const source = readFileSync(new URL("../PropertyFormScreen.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const effectOpening = "  useEffect(() => {\n";
  const start = source.indexOf(effectOpening + "    if (!isEditing) {\n      hydratedPropertyIdRef.current = null;");
  const end = source.indexOf("  }, [property, isEditing,", start);
  assert.ok(start >= 0 && end > start);
  const effect = ts.transpileModule(source.slice(start + effectOpening.length, end), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  const baseline = { id: "property-1", organization_id: "org-1", title: "Casa", preco: 500_000, updated_at: "version-1" };
  const afterPhoto = { ...baseline, imagem_principal: "new.jpg", updated_at: "version-2" };
  const currentDraft = { ...initialFormData, title: "Rascunho", preco: "700000" };

  for (const { property, expectedVersion, expectedPhoto, hydratedPropertyId = baseline.id } of [
    { property: afterPhoto, expectedVersion: "version-2", expectedPhoto: "new.jpg" },
    { property: { ...afterPhoto, preco: 550_000 }, expectedVersion: "version-1", expectedPhoto: "" },
    { property: afterPhoto, expectedVersion: "version-1", expectedPhoto: "", hydratedPropertyId: null },
  ]) {
    let formData = currentDraft;
    const hydratedPropertyUpdatedAtRef = { current: baseline.updated_at };
    const env = {
      isEditing: true,
      isPropertyDraftAccessReady: true,
      property,
      propertyId: baseline.id,
      formScope: { organizationId: baseline.organization_id },
      hydratedPropertyIdRef: { current: hydratedPropertyId },
      hydratedPropertyUpdatedAtRef,
      hydratedPropertySnapshotRef: { current: baseline },
      propertyFormDirtyRef: { current: true },
      hasPropertyEditDraft: () => true,
      getPropertyEditDraftStorage: () => ({}),
      editDraftKey: "saved-live-draft",
      propertyQuery: { isFetchedAfterMount: true },
      editDraftCapabilities: { isFetchedAfterMount: false },
      hasConcurrencyConflict: false,
      canEdit: true,
      propertyModuleEnabled: true,
      recoverPropertyEditDraft: () => assert.fail("A recuperação exige capacidades confirmadas pelo servidor"),
      arePropertySnapshotsEqualOutsideMedia,
      resolvePropertyFormRefetch,
      rebasePropertyFormMedia,
      propertyToFormData: () => ({ ...initialFormData, imagem_principal: property.imagem_principal }),
      setFormDataState: (update: (previous: PropertyFormData) => PropertyFormData) => { formData = update(formData); },
    };
    new Function(...Object.keys(env), effect)(...Object.values(env));
    await Promise.resolve();
    assert.equal(hydratedPropertyUpdatedAtRef.current, expectedVersion);
    assert.equal(formData.title, "Rascunho");
    assert.equal(formData.preco, "700000");
    assert.equal(formData.imagem_principal, expectedPhoto);
  }
});

test("carga inicial, refetch limpo e troca de imóvel continuam reidratando", () => {
  assert.equal(
    resolvePropertyFormRefetch({
      hydratedPropertyId: null,
      hydratedUpdatedAt: null,
      nextPropertyId: "property-1",
      nextUpdatedAt: "version-1",
      hasLocalChanges: false,
      serverChangesAreMediaOnly: false,
    }).action,
    "hydrate",
  );
  assert.equal(
    resolvePropertyFormRefetch({
      hydratedPropertyId: "property-1",
      hydratedUpdatedAt: "version-1",
      nextPropertyId: "property-1",
      nextUpdatedAt: "version-2",
      hasLocalChanges: false,
      serverChangesAreMediaOnly: false,
    }).action,
    "hydrate",
  );
  assert.equal(
    resolvePropertyFormRefetch({
      hydratedPropertyId: "property-1",
      hydratedUpdatedAt: "version-1",
      nextPropertyId: "property-2",
      nextUpdatedAt: "version-2",
      hasLocalChanges: true,
      serverChangesAreMediaOnly: false,
    }).action,
    "hydrate",
  );
});
