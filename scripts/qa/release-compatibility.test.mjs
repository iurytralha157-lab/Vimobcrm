import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';

import {
  captureReleaseCatalog,
  databaseFingerprint,
  RELEASE_CATALOG_CHECKS,
  RELEASE_CATALOG_VERSION,
} from './release-database-catalog.mjs';
import { RELEASE_IMAGE_REPOSITORIES, validateReleaseCompatibility } from './release-compatibility.mjs';

const catalogVersion = RELEASE_CATALOG_VERSION;
const releaseVersion = '20261201140753';
const fingerprint = databaseFingerprint('postgresql://fixture@127.0.0.1/vimob_test?sslmode=disable');
const phaseFixture = () => {
  const capturedAt = new Date().toISOString();
  const target = { environment: 'fixture', projectRef: 'synthetictestproject', databaseFingerprint: fingerprint };
  const release = (letter) => {
    const sha = letter.repeat(40);
    const images = Object.fromEntries(Object.entries(RELEASE_IMAGE_REPOSITORIES)
      .map(([component, repo]) => [component, repo + ':' + sha + '@sha256:' + letter.repeat(64)]));
    return { sha, images };
  };
  const previous = release('a');
  const candidate = release('b');
  const edge = Object.fromEntries(['automation-runner', 'get-worker-config', 'public-site-ssr']
    .map((slug) => [slug, { revision: 'matrix-1', sha256: 'c'.repeat(64), verifyJWT: false, routable: true }]));
  const flags = {
    API_BACKGROUND_WORKERS_ENABLED: true,
    AUTOMATION_RUNTIME_WORKER_ENABLED: true,
    META_WEBHOOK_WORKER_ENABLED: false,
  };
  const contract = {
    version: 1, target, previous, candidate,
    database: { role: 'release_api_test', requiredMigrations: [releaseVersion], cronJobs: ['fixture-job'] },
    edge, flags,
  };
  const observed = structuredClone({
    version: 1, target, capturedAt, images: { previous: previous.images, candidate: candidate.images },
    catalog: {
      version: catalogVersion, role: contract.database.role, fingerprint, capturedAt, readOnly: true,
      checks: RELEASE_CATALOG_CHECKS.map(({ id }) => ({ id, passed: true })),
      ledger: { available: true, versions: [releaseVersion] }, scheduledJobs: ['fixture-job'],
    },
    edge, flags,
  });
  const options = {
    environment: target.environment,
    'expected-sha': candidate.sha,
    ...Object.fromEntries(Object.entries(candidate.images).map(([name, value]) => [name + '-image', value])),
  };
  return { contract, observed, options };
};

const gate = ({ contract, observed, options }) => validateReleaseCompatibility(contract, observed, options);

test('keeps database connection fingerprints free of passwords and binds endpoint and login', () => {
  assert.equal(databaseFingerprint('postgresql://fixture:password@127.0.0.1:5432/vimob_test?sslmode=disable'), fingerprint);
  assert.notEqual(databaseFingerprint('postgresql://other@127.0.0.1:5432/vimob_test?sslmode=disable'), fingerprint);
  assert.notEqual(databaseFingerprint('postgresql://fixture@127.0.0.1:5432/vimob_test?sslmode=verify-full'), fingerprint);
  assert.throws(() => databaseFingerprint('postgresql://fixture@127.0.0.1/vimob_test?host=other'));
});

test('checks the same expanded compatible catalog, Edge and flags against the previous and candidate image pins', () => {
  assert.deepEqual(gate(phaseFixture()), { ok: true, failures: [] });
});

for (const [label, edit, diagnostic] of [
  ['checkout targets another environment', (f) => { f.options.environment = 'other'; }, /intended target/],
  ['database endpoint differs', (f) => { f.observed.catalog.fingerprint = 'b'.repeat(64); }, /different endpoint/],
  ['catalog role differs', (f) => { f.observed.catalog.role = 'other'; }, /approved API database role/],
  ['catalog is stale', (f) => { f.observed.catalog.capturedAt = '2026-01-01T00:00:00Z'; }, /recent read-only/],
  ['catalog proof is missing', (f) => { delete f.observed.catalog.checks; }, /property_asset_upload_intents/],
  ['catalog result is ambiguous', (f) => { f.observed.catalog.checks.push(f.observed.catalog.checks[0]); }, /property_asset_upload_intents/],
  ['a release-specific dependency is missing', (f) => {
    f.contract.database.additionalChecks = [{ kind: 'routine', object: 'public.candidate_rpc(uuid)' }];
  }, /routine public\.candidate_rpc/],
  ['a release-specific dependency is malformed', (f) => {
    f.contract.database.additionalChecks = [{ kind: 'query', object: 'select false' }];
  }, /Invalid additional PostgreSQL dependencies/],
  ['ledger is unavailable while the catalog is compatible', (f) => { f.observed.catalog.ledger.available = false; }, /ledger unavailable/],
  ['ledger version is missing', (f) => { f.observed.catalog.ledger.versions.length = 0; }, /Required version absent/],
  ['an active Cron job is absent', (f) => { f.observed.catalog.scheduledJobs.length = 0; }, /absent or inactive/],
  ['an old image digest differs', (f) => { f.observed.images.previous.web = f.contract.candidate.images.web; }, /previous web/],
  ['the Edge source differs', (f) => { f.observed.edge['automation-runner'].sha256 = 'd'.repeat(64); }, /Edge contract differs for automation-runner/],
  ['the runtime flag is absent', (f) => { delete f.observed.flags.AUTOMATION_RUNTIME_WORKER_ENABLED; }, /AUTOMATION_RUNTIME_WORKER_ENABLED/],
  ['a release-specific API flag is absent', (f) => { f.contract.flags.ADDITIONAL_WORKER_ENABLED = true; }, /ADDITIONAL_WORKER_ENABLED/],
]) {
  test('blocks promotion when ' + label, () => {
    const fixture = phaseFixture();
    edit(fixture);
    const result = gate(fixture);
    assert.equal(result.ok, false);
    assert.match(result.failures.join('\n'), diagnostic);
  });
}

const runtimeRoot = process.env.VIMOB_RELEASE_TEST_PGLITE_ROOT;

test('PostgreSQL catalog rejects a missing table, column, RPC or effective grant', {
  skip: !runtimeRoot && 'Set VIMOB_RELEASE_TEST_PGLITE_ROOT to the local PGlite package workspace.',
}, async () => {
  const { PGlite } = createRequire(path.resolve(runtimeRoot, 'package.json'))('@electric-sql/pglite');
  const db = new PGlite();
  try {
    await db.exec(`
      create role release_api_test;
      create role service_role;
      create schema auth;
      create table auth.sessions (not_after timestamptz);
      grant usage on schema auth to release_api_test;
      grant select on auth.sessions to release_api_test;
      create table public.property_asset_upload_intents (storage_path text, mime_type text);
      create table public.property_asset_storage_cleanup_queue (storage_path text);
      grant select, insert, update on public.property_asset_upload_intents to release_api_test;
      grant select, update on public.property_asset_storage_cleanup_queue to release_api_test;
      create function public.claim_automation_events(text,integer) returns text language sql as 'select null::text';
      revoke all on function public.claim_automation_events(text,integer) from public;
      grant execute on function public.claim_automation_events(text,integer) to service_role;
      create schema private;
      grant usage on schema private to release_api_test;
      create function private.candidate_rpc(text) returns text language sql as 'select null::text';
      revoke all on function private.candidate_rpc(text) from public;
      grant execute on function private.candidate_rpc(text) to release_api_test;
      create schema supabase_migrations;
      create table supabase_migrations.schema_migrations (version text);
      insert into supabase_migrations.schema_migrations values ('20261201140753');
      grant usage on schema supabase_migrations to release_api_test;
      grant select on supabase_migrations.schema_migrations to release_api_test;
      create schema cron;
      create table cron.job (jobname name, active boolean, database name);
      insert into cron.job values ('fixture-job', true, current_database());
      grant usage on schema cron to release_api_test;
      grant select on cron.job to release_api_test;
    `);

    const check = async () => {
      const fixture = phaseFixture();
      fixture.contract.database.additionalChecks = [
        { kind: 'routine grant', object: 'private.candidate_rpc(text)', argument: 'api EXECUTE' },
      ];
      await db.exec('set role release_api_test');
      try {
        fixture.observed.catalog = await captureReleaseCatalog(db, { fingerprint, ...fixture.contract.database });
      } finally {
        await db.exec('reset role');
      }
      return gate(fixture);
    };
    assert.deepEqual(await check(), { ok: true, failures: [] });

    await db.exec('alter table public.property_asset_upload_intents drop column mime_type');
    const missingColumn = await check();
    assert.equal(missingColumn.ok, false);
    assert.match(missingColumn.failures.join('\n'), /column public\.property_asset_upload_intents mime_type text/);

    await db.exec('revoke update on public.property_asset_upload_intents from release_api_test');
    await db.exec('revoke execute on function public.claim_automation_events(text,integer) from service_role');
    await db.exec('revoke execute on function private.candidate_rpc(text) from release_api_test');
    const missingPrivilege = await check();
    assert.equal(missingPrivilege.ok, false);
    assert.match(missingPrivilege.failures.join('\n'), /routine grant public\.claim_automation_events\(text,integer\) service_role EXECUTE/);
    assert.match(missingPrivilege.failures.join('\n'), /routine grant private\.candidate_rpc\(text\) api EXECUTE/);
    assert.match(missingPrivilege.failures.join('\n'), /table grant public\.property_asset_upload_intents UPDATE/);

    await db.exec(`
      drop table public.property_asset_storage_cleanup_queue;
      drop function public.claim_automation_events(text,integer);
      drop table supabase_migrations.schema_migrations;
    `);
    const missingObjects = await check();
    assert.equal(missingObjects.ok, false);
    const details = missingObjects.failures.join('\n');
    assert.match(details, /table public\.property_asset_storage_cleanup_queue/);
    assert.match(details, /missing or unconfirmed: routine public\.claim_automation_events\(text,integer\)/);
    assert.match(details, /ledger unavailable/);
  } finally {
    await db.close();
  }
});
