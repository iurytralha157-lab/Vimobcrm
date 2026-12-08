import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { getPublicTrackingPolicy } from "./public-tracking-origin";

test("external tracking requires a verified custom hostname outside the CRM", () => {
  for (const domain of [
    undefined,
    "",
    "vimobcrm.com.br",
    "APP.VIMOBCRM.COM.BR",
    "homologacao.vimobcrm.com.br",
    "crm.fixture.example",
    "localhost",
    "site.localhost",
    "127.0.0.1",
    "agency.example:8443",
    "https://agency.example",
    "agency.example/path",
  ]) {
    assert.equal(getPublicTrackingPolicy({
      domain,
      verified: true,
      appUrl: "https://crm.fixture.example",
      approvedHosts: domain,
    }), null, domain);
  }

  assert.equal(getPublicTrackingPolicy({ domain: "agency.example", verified: false }), null);
  assert.equal(getPublicTrackingPolicy({ domain: "agency.example" }), null);
  assert.equal(getPublicTrackingPolicy({
    domain: "agency.example",
    verified: true,
    appUrl: "malformed fixture",
  }), null);
});

test("verification enables typed tags, while GTM and custom scripts require an exact approval", () => {
  for (const approvedHosts of [undefined, "", "*.agency.example", "www.agency.example", "https://agency.example"]) {
    assert.deepEqual(getPublicTrackingPolicy({ domain: "agency.example", verified: true, approvedHosts }), {
      origin: "https://agency.example",
      allowManagedScripts: false,
    });
  }

  assert.deepEqual(getPublicTrackingPolicy({
    domain: "Agency.Example",
    verified: true,
    approvedHosts: "other.example, AGENCY.EXAMPLE ",
  }), {
    origin: "https://agency.example",
    allowManagedScripts: true,
  });
});

test("both site layouts route tags through the server policy and actual browser origin", () => {
  const readSource = (name: string) => readFileSync(
    `components/features/public-site/${name}`,
    "utf8",
  );
  for (const file of ["PublicSiteShell.tsx", "editorial/EditorialShell.tsx"]) {
    assert.match(readSource(file), /<PublicSiteScripts site=\{site\}/);
    assert.doesNotMatch(readSource(file), /<PublicTrackingScripts/);
  }

  const server = readSource("PublicSiteScripts.tsx");
  assert.match(server, /if \(!policy\) return null/);
  for (const field of ["head_scripts", "body_scripts", "gtm_id"]) {
    assert.ok(server.includes(`policy.allowManagedScripts ? site.${field} : null`));
  }
  assert.match(server, /trackingOrigin=\{policy\.origin\}/);

  const browser = readSource("PublicTrackingScripts.tsx");
  assert.match(browser, /useEffect\(\(\) => \{[\s\S]*?if \(window\.location\.origin !== trackingOrigin\) return;[\s\S]*?if \(!consentAccepted\) return;[\s\S]*?injectMarkup\(/);
});
