import { releaseCatalogChecks, RELEASE_CATALOG_VERSION } from './release-database-catalog.mjs';

const SHA = /^[a-f0-9]{40}$/;
const HEX_DIGEST = /^[a-f0-9]{64}$/;
const VERSION = /^\d{14}$/;
const EDGE_SLUGS = ['automation-runner', 'get-worker-config', 'public-site-ssr'];
const FLAGS = ['API_BACKGROUND_WORKERS_ENABLED', 'AUTOMATION_RUNTIME_WORKER_ENABLED', 'META_WEBHOOK_WORKER_ENABLED'];
export const RELEASE_IMAGE_REPOSITORIES = Object.freeze({
  web: 'ghcr.io/iurytralha157-lab/vimob-crm-web',
  api: 'ghcr.io/iurytralha157-lab/vimob-crm-api',
  bridge: 'ghcr.io/iurytralha157-lab/vimob-crm-api',
});
const MAX_EVIDENCE_AGE_MS = 30 * 60_000;
const MAX_CLOCK_SKEW_MS = 2 * 60_000;

export function validateReleaseCompatibility(contract, observations, options, now = Date.now()) {
  const failures = [];
  const require = (condition, message) => { if (!condition) failures.push(message); };

  const target = contract?.target;
  require(contract?.version === 1 && observations?.version === 1, 'Release contract and observations must use version 1.');
  require(typeof options.environment === 'string' && options.environment === target?.environment,
    'Release contract environment differs from the intended target.');
  require(/^[a-z0-9]{20}$/.test(target?.projectRef ?? '') && HEX_DIGEST.test(target?.databaseFingerprint ?? ''),
    'Release contract is missing a reviewed project ref or database endpoint fingerprint.');
  for (const property of ['environment', 'projectRef', 'databaseFingerprint']) {
    require(observations?.target?.[property] === target?.[property], 'Observed target disagrees on ' + property + '.');
  }

  const fresh = (timestamp) => {
    const captured = Date.parse(timestamp);
    return Number.isFinite(captured) && now - captured <= MAX_EVIDENCE_AGE_MS && captured - now <= MAX_CLOCK_SKEW_MS;
  };
  require(fresh(observations?.capturedAt), 'Infrastructure observations are missing, stale or future-dated.');
  require(contract?.candidate?.sha === options['expected-sha'] && contract?.previous?.sha !== contract?.candidate?.sha,
    'Release contract must bind the approved candidate and a distinct previous SHA.');
  for (const slot of ['previous', 'candidate']) {
    const release = contract?.[slot];
    require(SHA.test(release?.sha ?? ''), 'Missing full ' + slot + ' release SHA.');
    for (const [component, repository] of Object.entries(RELEASE_IMAGE_REPOSITORIES)) {
      const reference = release?.images?.[component] ?? '';
      const prefix = repository + ':' + release?.sha + '@sha256:';
      require(typeof reference === 'string' && reference.startsWith(prefix) && HEX_DIGEST.test(reference.slice(prefix.length)),
        'Missing exact digest-pinned ' + slot + ' ' + component + ' image.');
      require(observations?.images?.[slot]?.[component] === reference, 'Observed image differs for ' + slot + ' ' + component + '.');
      if (slot === 'candidate') {
        require(options[component + '-image'] === reference, 'Planned image differs from the release contract for ' + component + '.');
      }
    }
    require(release?.images?.api === release?.images?.bridge, 'Webhook bridge must use the ' + slot + ' API image.');
  }

  const db = contract?.database;
  const catalog = observations?.catalog;
  require(catalog?.version === RELEASE_CATALOG_VERSION && catalog?.readOnly === true && fresh(catalog?.capturedAt),
    'A recent read-only PostgreSQL catalog observation is required.');
  require(typeof db?.role === 'string' && db.role.length > 0 && catalog?.role === db.role,
    'PostgreSQL catalog was not read as the approved API database role.');
  require(catalog?.fingerprint === target?.databaseFingerprint, 'PostgreSQL catalog was read from a different endpoint.');
  const checks = Array.isArray(catalog?.checks) ? catalog.checks : [];
  let dependencies = [];
  try {
    dependencies = releaseCatalogChecks(db?.additionalChecks);
  } catch {
    failures.push('Invalid additional PostgreSQL dependencies in the approved release contract.');
  }
  for (const { id } of dependencies) {
    const found = checks.filter((entry) => entry?.id === id);
    require(found.length === 1 && found[0].passed === true, 'PostgreSQL dependency missing or unconfirmed: ' + id);
  }
  require(catalog?.ledger?.available === true, 'PostgreSQL migration ledger unavailable; review its state separately from the catalog.');
  const versions = Array.isArray(db?.requiredMigrations) ? db.requiredMigrations : [];
  require(versions.length > 0 && versions.every((version) => VERSION.test(version)),
    'Provide the reviewed migration versions required by this release.');
  const observedVersions = new Set(Array.isArray(catalog?.ledger?.versions) ? catalog.ledger.versions : []);
  for (const version of versions.filter((value) => VERSION.test(value))) {
    require(observedVersions.has(version), 'Required version absent from the migration ledger: ' + version);
  }

  const cronJobs = Array.isArray(db?.cronJobs) ? db.cronJobs : [];
  require(Array.isArray(db?.cronJobs) && cronJobs.every((job) => typeof job === 'string' && /^[a-z0-9_-]{1,120}$/i.test(job)),
    'Declare the Cron jobs required by the release. Use [] when none are required.');
  const scheduledJobs = new Set(Array.isArray(catalog?.scheduledJobs) ? catalog.scheduledJobs : []);
  for (const job of cronJobs.filter((value) => typeof value === 'string' && /^[a-z0-9_-]{1,120}$/i.test(value))) {
    require(scheduledJobs.has(job), 'Required Cron job is absent or inactive: ' + job);
  }

  const extraEdges = Object.keys(contract?.edge ?? {});
  require(extraEdges.every((slug) => /^[a-z0-9-]{1,100}$/.test(slug)), 'Invalid Edge name in the release contract.');
  for (const slug of new Set([...EDGE_SLUGS, ...extraEdges.filter((value) => /^[a-z0-9-]{1,100}$/.test(value))])) {
    const expected = contract?.edge?.[slug];
    const actual = observations?.edge?.[slug];
    require(typeof expected?.revision === 'string' && expected.revision.length > 0
      && HEX_DIGEST.test(expected?.sha256 ?? '') && typeof expected?.verifyJWT === 'boolean',
    'Missing approved Edge revision, digest or JWT policy for ' + slug + '.');
    require(actual?.revision === expected?.revision && actual?.sha256 === expected?.sha256
      && actual?.verifyJWT === expected?.verifyJWT && actual?.routable === true, 'Deployed Edge contract differs for ' + slug + '.');
  }
  const extraFlags = Object.keys(contract?.flags ?? {});
  require(extraFlags.every((flag) => /^[A-Z0-9_]{1,100}$/.test(flag)), 'Invalid flag name in the release contract.');
  for (const flag of new Set([...FLAGS, ...extraFlags.filter((value) => /^[A-Z0-9_]{1,100}$/.test(value))])) {
    require(typeof contract?.flags?.[flag] === 'boolean' && observations?.flags?.[flag] === contract.flags[flag],
      'Missing or unexpected effective API flag: ' + flag);
  }

  return { ok: failures.length === 0, failures };
}
