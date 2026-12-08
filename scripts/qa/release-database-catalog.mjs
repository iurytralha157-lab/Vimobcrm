import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const RELEASE_CATALOG_VERSION = 1;

// Both the outgoing and candidate builds must be able to use this expanded
// catalog. These dependencies cover the repository's two recorded incidents.
const ASSET_INTENTS = 'public.property_asset_upload_intents';
const ASSET_CLEANUP = 'public.property_asset_storage_cleanup_queue';
const CLAIM_AUTOMATION_EVENTS = 'public.claim_automation_events(text,integer)';

export const RELEASE_CATALOG_CHECKS = [
  { kind: 'table', object: ASSET_INTENTS },
  { kind: 'table', object: ASSET_CLEANUP },
  { kind: 'column', object: ASSET_INTENTS, argument: 'storage_path', expectedType: 'text' },
  { kind: 'column', object: ASSET_INTENTS, argument: 'mime_type', expectedType: 'text' },
  { kind: 'column', object: ASSET_CLEANUP, argument: 'storage_path', expectedType: 'text' },
  { kind: 'table grant', object: ASSET_INTENTS, argument: 'SELECT' },
  { kind: 'table grant', object: ASSET_INTENTS, argument: 'INSERT' },
  { kind: 'table grant', object: ASSET_INTENTS, argument: 'UPDATE' },
  { kind: 'table grant', object: ASSET_CLEANUP, argument: 'SELECT' },
  { kind: 'table grant', object: ASSET_CLEANUP, argument: 'UPDATE' },
  { kind: 'routine', object: CLAIM_AUTOMATION_EVENTS },
  { kind: 'routine grant', object: CLAIM_AUTOMATION_EVENTS, argument: 'service_role EXECUTE' },
  { kind: 'column', object: 'auth.sessions', argument: 'not_after', expectedType: 'timestamptz' },
  { kind: 'table grant', object: 'auth.sessions', argument: 'SELECT' },
].map((check) => ({
  ...check,
  id: [check.kind, check.object, check.argument, check.expectedType].filter(Boolean).join(' '),
}));

const checkId = ({ kind, object, argument, expectedType }) =>
  [kind, object, argument, expectedType].filter(Boolean).join(' ');

export function releaseCatalogChecks(additions = []) {
  if (!Array.isArray(additions)) throw new Error('Additional catalog checks must be a list.');
  const checks = [...RELEASE_CATALOG_CHECKS];
  const identifiers = new Set(checks.map(({ id }) => id));
  for (const check of additions) {
    const { kind, object, argument, expectedType } = check ?? {};
    const qualifiedName = typeof object === 'string' && /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(object);
    const routineName = typeof object === 'string' && /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*\([a-z0-9_.,\[\] ]*\)$/.test(object);
    const valid = (kind === 'table' && qualifiedName && !argument && !expectedType)
      || (kind === 'column' && qualifiedName && typeof argument === 'string' && /^[a-z_][a-z0-9_]*$/.test(argument)
          && typeof expectedType === 'string' && /^[a-z0-9_.\[\] ]+$/.test(expectedType))
      || (kind === 'table grant' && qualifiedName && typeof argument === 'string'
          && /^(?:SELECT|INSERT|UPDATE|DELETE)$/.test(argument) && !expectedType)
      || (kind === 'routine' && routineName && !argument && !expectedType)
      || (kind === 'routine grant' && routineName
          && ['api EXECUTE', 'service_role EXECUTE'].includes(argument) && !expectedType);
    if (!valid) throw new Error('Invalid additional catalog dependency.');
    const id = checkId(check);
    if (identifiers.has(id)) throw new Error('Duplicate catalog dependency.');
    identifiers.add(id);
    checks.push({ id, kind, object, argument, expectedType });
  }
  return checks;
}

const checkSql = `
  with relation as (
    select c.oid, c.relkind, c.relnamespace
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = pg_catalog.split_part($2, '.', 1) and c.relname = pg_catalog.split_part($2, '.', 2)
  )
  select
    case $1::text
      when 'table' then exists (
        select 1 from relation where relkind in ('r', 'p')
      )
      when 'column' then exists (
        select 1 from pg_catalog.pg_attribute
        join relation on relation.oid = attrelid
        where attname = $3
          and attnum > 0 and not attisdropped
          and atttypid = pg_catalog.to_regtype($4)
      )
      when 'table grant' then exists (
        select 1 from relation
        where pg_catalog.has_schema_privilege(relnamespace, 'USAGE')
          and pg_catalog.has_table_privilege(oid, $3)
      )
      when 'routine' then exists (
        select 1 from pg_catalog.pg_proc
        where oid = pg_catalog.to_regprocedure($2)
          and prokind = 'f'
      )
      when 'routine grant' then exists (
        select 1 from pg_catalog.pg_proc p
        cross join pg_catalog.pg_roles r
        where p.oid = pg_catalog.to_regprocedure($2)
          and r.rolname = case $3 when 'api EXECUTE' then current_user::text else 'service_role' end
          and pg_catalog.has_schema_privilege(r.oid, p.pronamespace, 'USAGE')
          and pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE')
      )
    end as passed
`;

export function databaseFingerprint(connectionString) {
  let connection;
  try {
    connection = new URL(connectionString);
  } catch {
    throw new Error('Invalid PostgreSQL connection URI.');
  }
  if (!['postgresql:', 'postgres:'].includes(connection.protocol)
      || !connection.hostname || !connection.username || connection.pathname.length <= 1
      || connection.hash || connection.searchParams.getAll('sslmode').length > 1
      || [...connection.searchParams].some(([key]) => key !== 'sslmode')) {
    throw new Error('Use an explicit PostgreSQL URI with host, database, role and optional sslmode.');
  }
  const tuple = [
    connection.hostname, connection.port || '5432',
    decodeURIComponent(connection.pathname.slice(1)), decodeURIComponent(connection.username),
    connection.searchParams.get('sslmode') || 'default',
  ];
  return createHash('sha256').update(JSON.stringify(tuple)).digest('hex');
}

async function readableRelation(client, relation) {
  const { rows } = await client.query(
    `select exists (
      select 1 from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = pg_catalog.split_part($1, '.', 1) and c.relname = pg_catalog.split_part($1, '.', 2)
        and pg_catalog.has_schema_privilege(n.oid, 'USAGE')
        and pg_catalog.has_table_privilege(c.oid, 'SELECT')
    ) as readable`,
    [relation],
  );
  return rows[0]?.readable === true;
}

export async function captureReleaseCatalog(client, { fingerprint, role, requiredMigrations, cronJobs, additionalChecks }) {
  if (!Array.isArray(requiredMigrations) || !Array.isArray(cronJobs)) {
    throw new Error('The catalog requires reviewed lists of migration versions and Cron jobs.');
  }
  await client.query('begin isolation level repeatable read read only');
  try {
    await client.query("set local statement_timeout = '5s'");
    await client.query('set local search_path = pg_catalog');
    const { rows: [identity] } = await client.query(
      `select current_user as role, clock_timestamp() as captured_at,
        current_setting('transaction_read_only') = 'on' as read_only`,
    );
    if (identity?.read_only !== true || identity.role !== role) {
      throw new Error('Catalog readback requires the declared runtime role in a read-only transaction.');
    }
    const checks = [];
    for (const { id, kind, object, argument = null, expectedType = null } of releaseCatalogChecks(additionalChecks)) {
      const { rows } = await client.query(checkSql, [kind, object, argument, expectedType]);
      checks.push({ id, passed: rows[0]?.passed === true });
    }

    const ledgerAvailable = await readableRelation(client, 'supabase_migrations.schema_migrations');
    const versions = ledgerAvailable ? (await client.query(
      `select version::text from supabase_migrations.schema_migrations
        where version::text = any($1::text[]) order by version`, [requiredMigrations],
    )).rows.map(({ version }) => version) : [];

    const scheduledJobs = [];
    if (cronJobs.length && await readableRelation(client, 'cron.job')) {
      const { rows } = await client.query(
        `select distinct jobname from cron.job
          where active and database = current_database() and jobname = any($1::text[]) order by jobname`, [cronJobs],
      );
      scheduledJobs.push(...rows.map(({ jobname }) => jobname));
    }

    return {
      version: RELEASE_CATALOG_VERSION,
      fingerprint,
      role: identity.role,
      capturedAt: new Date(identity.captured_at).toISOString(),
      readOnly: true,
      checks,
      ledger: { available: ledgerAvailable, versions },
      scheduledJobs,
    };
  } finally {
    await client.query('rollback');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let client;
  try {
    const [, , contractPath] = process.argv;
    if (!contractPath || process.argv.length !== 3) {
      throw new Error('Use node scripts/qa/release-database-catalog.mjs <approved-contract.json>.');
    }
    const connectionString = process.env.VIMOB_RELEASE_DATABASE_URL ?? '';
    const fingerprint = databaseFingerprint(connectionString);
    if (contractPath === '--fingerprint') {
      process.stdout.write(fingerprint + '\n');
    } else {
      const contract = JSON.parse(await readFile(contractPath, 'utf8'));
      if (contract.version !== 1 || fingerprint !== contract.target?.databaseFingerprint) {
        throw new Error('PostgreSQL connection does not match the approved target.');
      }
      const { Client } = (await import('pg')).default;
      client = new Client({ connectionString, connectionTimeoutMillis: 5000, query_timeout: 7000,
        application_name: 'vimob-release-catalog-readonly' });
      await client.connect();
      const catalog = await captureReleaseCatalog(client, { ...contract.database, fingerprint });
      process.stdout.write(JSON.stringify(catalog, null, 2) + '\n');
    }
  } catch (error) {
    // Connection and driver messages may contain DSNs or runtime details.
    const sqlState = /^[0-9A-Z]{5}$/.test(error.code ?? '') ? ' (SQLSTATE ' + error.code + ')' : '';
    process.stderr.write('Release catalog readback failed' + sqlState
      + '. Check the approved contract, environment credential, connection and read permissions.\n');
    process.exitCode = 1;
  } finally {
    if (client) await client.end();
  }
}
