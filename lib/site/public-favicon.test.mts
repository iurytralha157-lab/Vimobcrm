import assert from "node:assert/strict";
import { test } from "node:test";
import { getSiteFaviconStorageURL, readSiteFavicon } from "./public-favicon";

const project = "https://storage.fixture.invalid";
const organization = "00000000-0000-4000-8000-000000000001";
const otherOrganization = "00000000-0000-4000-8000-000000000002";
const prefix = `${project}/storage/v1/object/public`;
const current = `${prefix}/logos/organizations/${organization}/sites/favicon-ABCD.png`;
const currentURL = new URL(current);
const icon = new Uint8Array(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRkcAAAAASUVORK5CYII=",
  "base64",
));

test("uses the tenant's configured Storage origin for current and legacy icons", () => {
  const legacy = `${prefix}/site-images/organizations/${organization}/site/favicon.ico`;
  assert.equal(getSiteFaviconStorageURL(current, organization, project)?.href, current);
  assert.equal(getSiteFaviconStorageURL(legacy, organization, project)?.href, legacy);
  assert.equal(getSiteFaviconStorageURL(current, organization), null);
  for (const url of [
    current.replace(organization, otherOrganization),
    current.replace(project, "https://other.fixture.invalid"),
    current.replace(project, "http://storage.fixture.invalid"),
    current.replace(project, `${project}:8443`),
    current.replace("/sites/", "/teams/"),
    current.replace(".png", ".svg"),
    `${current}?download=1`,
  ]) assert.equal(getSiteFaviconStorageURL(url, organization, project), null);
});

test("serves current raster bytes with no cache or MIME guessing", async () => {
  const response = await readSiteFavicon(currentURL, async (url, options) => {
    assert.equal(String(url), current);
    assert.equal(options?.redirect, "manual");
    assert.equal(options.cache, "no-store");
    return new Response(icon, { headers: { "Content-Type": "image/png" } });
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), icon);
});

test("does not follow upstream redirects or serve a removed or mislabeled icon", async () => {
  const missing = await readSiteFavicon(null, async () => assert.fail("Storage should not be contacted"));
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("cache-control"), "no-store");
  const redirect = await readSiteFavicon(currentURL, async () => new Response(null, { status: 302 }));
  assert.equal(redirect.status, 502);
  const unavailable = await readSiteFavicon(currentURL, async () => new Response(null, { status: 404 }));
  assert.equal(unavailable.status, 404);
  const mismatched = await readSiteFavicon(currentURL, async () => new Response(icon, { headers: { "Content-Type": "image/gif" } }));
  assert.equal(mismatched.status, 415);
});

test("cancels an oversized Storage response even without content length", async () => {
  let cancelled = false;
  const response = await readSiteFavicon(currentURL, async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(1 << 20));
      controller.enqueue(Uint8Array.of(0));
    },
    cancel() { cancelled = true; },
  }), { headers: { "Content-Type": "image/png" } }));
  assert.equal(response.status, 413);
  assert.equal(cancelled, true);
});
