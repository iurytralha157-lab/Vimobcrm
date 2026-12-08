import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(path, dependencies, globals = {}) {
  const source = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  vm.runInNewContext(compiled, {
    module: loaded,
    exports: loaded.exports,
    require: (key) => {
      assert.ok(Object.hasOwn(dependencies, key), `Unexpected dependency ${key}`);
      return dependencies[key];
    },
    Response,
    URL,
    ...globals,
  }, { filename: path });
  return loaded.exports;
}

const siteFixture = {
  organization_id: "10000000-0000-4000-8000-000000000001",
  is_active: true,
  domain_verified: true,
  subdomain: "imobiliaria-fixture",
  custom_domain: "imobiliaria.fixture.example",
};

function loadResolver(lookup) {
  return load("lib/api/public-site-server.ts", {
    "server-only": {},
    "next/headers": { headers: async () => new Headers() },
    "@/lib/api/vimob-server-url": {
      getVimobServerAPIBaseURL: () => "https://api.fixture.invalid",
    },
    "@/lib/validation": {
      publicDomainSchema: { safeParse: (data) => ({ success: Boolean(data), data }) },
    },
  }, {
    fetch: async (input, options) => {
      const url = new URL(input);
      assert.equal(url.origin, "https://api.fixture.invalid");
      assert.equal(url.pathname, "/v1/public/site/resolve");
      assert.equal(options.next.revalidate, 0);
      return Response.json(await lookup(url.searchParams.get("domain")));
    },
  }).resolvePublicSite;
}

test("publication must be confirmed even when a previous request warmed the site", async () => {
  let state = "published";
  const resolve = loadResolver(() => {
    if (state === "outage") throw new Error("synthetic upstream outage");
    return state === "published"
      ? { found: true, site_config: siteFixture }
      : { found: false };
  });

  assert.equal((await resolve(siteFixture.custom_domain)).status, "found");
  state = "outage";
  assert.equal((await resolve(siteFixture.custom_domain)).status, "unavailable");
  state = "unpublished";
  assert.equal((await resolve(siteFixture.custom_domain)).status, "not-found");
  state = "outage";
  assert.equal((await resolve(siteFixture.custom_domain)).status, "unavailable");
});

test("domain queries require an active site verified for the matched address", async () => {
  for (const site of [
    { ...siteFixture, is_active: false },
    { ...siteFixture, domain_verified: false },
    { ...siteFixture, custom_domain: "nova.fixture.example" },
  ]) {
    const resolve = loadResolver(() => ({ found: true, site_config: site }));
    assert.equal((await resolve(siteFixture.custom_domain)).status, "not-found");
  }
});

test("custom hosts preserve the www fallback and slugs use only the slug lookup", async () => {
  const seen = [];
  const resolve = loadResolver((domain) => {
    seen.push(domain);
    return domain === siteFixture.custom_domain || domain === siteFixture.subdomain
      ? { found: true, site_config: siteFixture }
      : { found: false };
  });

  assert.equal((await resolve(`www.${siteFixture.custom_domain}`)).status, "found");
  assert.deepEqual(seen.splice(0), [`www.${siteFixture.custom_domain}`, siteFixture.custom_domain]);
  assert.equal((await resolve(siteFixture.subdomain)).status, "found");
  assert.deepEqual(seen.splice(0), [siteFixture.subdomain]);
  assert.equal((await resolve(`www.${siteFixture.subdomain}`)).status, "not-found");
  assert.deepEqual(seen, [`www.${siteFixture.subdomain}`]);
});

test("robots and sitemap recheck publication and omit the catalog during maintenance", async () => {
  let resolution = { status: "found", site: { ...siteFixture, maintenance_mode: false } };
  let inventoryReads = 0;
  const dependencies = {
    "@/lib/api/public-site-server": {
      resolvePublicSiteFromRequest: async () => resolution,
      getPublicProperties: async () => {
        inventoryReads += 1;
        return { properties: [{ id: "synthetic-property" }], totalPages: 1 };
      },
    },
  };
  const robots = load("app/robots.txt/route.ts", dependencies).GET;
  const sitemap = load("app/sitemap.xml/route.ts", dependencies).GET;

  const active = await sitemap();
  assert.equal(active.status, 200);
  assert.equal(active.headers.get("cache-control"), "no-store");
  assert.match(await active.text(), /imoveis\/synthetic-property/);
  assert.match(await (await robots()).text(), /Allow: \//);
  assert.equal(inventoryReads, 1);

  resolution.site.maintenance_mode = true;
  for (const route of [robots, sitemap]) {
    const response = await route();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.doesNotMatch(await response.text(), /synthetic-property|Sitemap:/);
  }

  resolution = { status: "not-found" };
  assert.equal((await sitemap()).status, 404);
  resolution = { status: "unavailable" };
  assert.equal((await sitemap()).status, 503);
  assert.equal((await robots()).status, 503);
  assert.equal(inventoryReads, 1);
});
