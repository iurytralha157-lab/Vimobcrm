import assert from "node:assert/strict";
import test from "node:test";

import { findSiteAddressError, getSavedSitePublication, getSiteAddressSaveError } from "./site-editor-publication";

const savedSite = {
  is_active: true,
  maintenance_mode: false,
  subdomain: "imobiliaria-teste",
  custom_domain: "imobiliaria.example",
  domain_verified: true,
};

test("the saved publication points to the saved verified domain only", () => {
  assert.deepEqual(getSavedSitePublication(savedSite), {
    label: "No ar",
    tone: "ok",
    url: "https://imobiliaria.example",
  });
  const pending = getSavedSitePublication({ ...savedSite, domain_verified: false });
  assert.match(pending.url ?? "", /\/sites\/imobiliaria-teste$/);
});

test("the saved status distinguishes unpublished, maintenance and active without an address", () => {
  assert.deepEqual(getSavedSitePublication({ ...savedSite, is_active: false }), {
    label: "Fora do ar", tone: "g", url: null,
  });
  assert.equal(getSavedSitePublication({ ...savedSite, maintenance_mode: true }).label, "Em manutenção");
  assert.deepEqual(getSavedSitePublication({ ...savedSite, subdomain: "-", domain_verified: false }), {
    label: "Sem endereço publicado", tone: "o", url: null,
  });
});

test("publishing requires a valid slug or the same verified custom domain", () => {
  const customOnly = { ...savedSite, subdomain: null };
  assert.equal(findSiteAddressError(customOnly, { is_active: true }), null);
  assert.equal(findSiteAddressError(customOnly, { custom_domain: "outra.example" })?.field, "subdomain");
  assert.equal(findSiteAddressError(customOnly, { custom_domain: "outra.example", subdomain: "nova-imobiliaria" }), null);
  assert.equal(findSiteAddressError(customOnly, { custom_domain: null, is_active: false }), null);
});

test("invalid address edits receive field-specific messages even if the site is not published", () => {
  const unpublished = { ...savedSite, is_active: false };
  assert.equal(findSiteAddressError(unpublished, { subdomain: "a-" })?.field, "subdomain");
  assert.equal(findSiteAddressError(unpublished, { custom_domain: "https://imobiliaria.example/" })?.field, "custom_domain");
});

test("an existing active site without an address can still save unrelated settings", () => {
  const unresolved = { ...savedSite, subdomain: null, domain_verified: false };
  assert.equal(findSiteAddressError(unresolved, {}), null);
  assert.equal(findSiteAddressError(unresolved, { maintenance_mode: true }), null);
  assert.equal(findSiteAddressError(unresolved, { subdomain: null })?.field, "subdomain");
});

test("address errors returned by the API identify the field that needs attention", () => {
  assert.equal(getSiteAddressSaveError("site_publication_address_required")?.field, "subdomain");
  assert.equal(getSiteAddressSaveError("site_slug_in_use")?.field, "subdomain");
  assert.equal(getSiteAddressSaveError("site_domain_in_use")?.field, "custom_domain");
  assert.equal(getSiteAddressSaveError("site_storage_failed"), null);
});
