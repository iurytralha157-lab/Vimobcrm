import assert from "node:assert/strict";
import test from "node:test";

import type { OrganizationSite } from "@/hooks/use-organization-site";
import { editSiteDraft, prepareSiteEditorSave, siteToEditorForm } from "./site-editor-draft";

const legacyStats = Array.from({ length: 7 }, (_, index) => ({
  value: String(index + 1),
  label: `Indicador ${index + 1}`,
}));

function fixture(patch: Partial<OrganizationSite> = {}): OrganizationSite {
  return {
    id: "site-teste",
    organization_id: "organizacao-teste",
    site_title: "Imobiliária de teste",
    site_description: "Descrição original",
    about_stats: legacyStats,
    gtm_id: "GTM-TEST",
    google_analytics_id: "G-TEST",
    head_scripts: "Marcação de teste",
    ...patch,
  } as OrganizationSite;
}

test("editar o título não reenvia indicadores, integrações nem os valores padrão exibidos pelo editor", () => {
  const site = fixture();
  const baseline = siteToEditorForm(site);
  assert.deepEqual(baseline.about_stats, legacyStats);

  const draft = editSiteDraft(undefined, baseline, {
    site_title: "Novo título",
    gtm_id: "GTM-OUTRO",
    google_analytics_id: "G-OUTRO",
  });

  assert.deepEqual(prepareSiteEditorSave(site, baseline, draft), {
    status: "ready",
    payload: { site_title: "Novo título" },
  });
});

test("preserva todos os indicadores legados e metadados de outras linhas ao editar um indicador", () => {
  const legacy = [...legacyStats.slice(0, 5), { value: "", label: "Um indicador legado incompleto", original: 42 }];
  const site = fixture({ about_stats: legacy });
  const baseline = siteToEditorForm(site);
  const stats = baseline.about_stats.map((stat, index) => index === 0 ? { ...stat, value: " 25 " } : stat);
  const draft = editSiteDraft(undefined, baseline, { about_stats: stats });

  assert.deepEqual(prepareSiteEditorSave(site, baseline, draft), {
    status: "ready",
    payload: { about_stats: [{ ...legacy[0], value: "25" }, ...legacy.slice(1)] },
  });
});

test("exibe seis espaços editáveis e permite excluir só a linha apagada explicitamente", () => {
  const site = fixture({ about_stats: legacyStats.slice(0, 3) });
  const baseline = siteToEditorForm(site);
  assert.equal(baseline.about_stats.length, 6);
  const draft = editSiteDraft(undefined, baseline, {
    about_stats: baseline.about_stats.map((stat, index) => index === 1 ? { value: "", label: "" } : stat),
  });

  assert.deepEqual(prepareSiteEditorSave(site, baseline, draft), {
    status: "ready",
    payload: { about_stats: [legacyStats[0], legacyStats[2]] },
  });
});

test("mantém o rascunho se uma alteração em um indicador o deixar incompleto", () => {
  const site = fixture();
  const baseline = siteToEditorForm(site);
  const draft = editSiteDraft(undefined, baseline, {
    about_stats: baseline.about_stats.map((stat, index) => index === 1 ? { ...stat, value: "" } : stat),
    site_title: "Título editado",
  });

  const plan = prepareSiteEditorSave(site, baseline, draft);
  assert.equal(plan.status, "invalid");
  if (plan.status === "invalid") assert.match(plan.message, /indicador 2/);
});

test("preserva alterações externas de outros campos e detecta conflito observado no mesmo campo", () => {
  const site = fixture();
  const baseline = siteToEditorForm(site);
  const draft = editSiteDraft(undefined, baseline, { site_title: "Título local" });
  const disjoint = fixture({ site_description: "Descrição de outro editor", about_stats: [...legacyStats, { value: "8", label: "Mais um" }] });
  const sameField = fixture({ site_title: "Título de outro editor" });

  assert.deepEqual(prepareSiteEditorSave(disjoint, siteToEditorForm(disjoint), draft), {
    status: "ready",
    payload: { site_title: "Título local" },
  });
  assert.deepEqual(prepareSiteEditorSave(sameField, siteToEditorForm(sameField), draft), {
    status: "conflict",
    fields: ["site_title"],
  });
});

test("reverter um campo remove a edição e apagar um script explicitamente envia null", () => {
  const site = fixture();
  const baseline = siteToEditorForm(site);
  const original = editSiteDraft(undefined, baseline, { site_title: "Título local" });
  const reverted = editSiteDraft(original, baseline, { site_title: baseline.site_title, head_scripts: "  " });

  assert.deepEqual(prepareSiteEditorSave(site, baseline, reverted), {
    status: "ready",
    payload: { head_scripts: null },
  });
});
