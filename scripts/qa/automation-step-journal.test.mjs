import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const root = new URL('../../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const runtimeSource = read('supabase/functions/_shared/automation-runtime.ts');
const ast = ts.createSourceFile('automation-runtime.ts', runtimeSource, ts.ScriptTarget.Latest, true);
const sourceOf = (name) => {
  const declaration = ast.statements.find((node) =>
    (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name?.text === name);
  assert.ok(declaration, name);
  return declaration.getText(ast).replace(/^export /, '');
};
const buildRuntime = (names, globals) => {
  const code = ts.transpileModule(names.map(sourceOf).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  const runtime = vm.createContext(globals);
  vm.runInContext(code, runtime);
  return runtime;
};

test('the step journal binds the current lease, tenant, attempt and cursor and masks uncertain responses', async () => {
  const runtime = buildRuntime(['AutomationStepJournalUnconfirmed', 'finalizeStep', 'renewExecutionLease'], {});
  const execution = { id: 'exec-1', organization_id: 'tenant-1', locked_by: 'lease-2', attempt_count: 2 };
  const calls = [];
  const client = { async rpc(name, parameters) { calls.push({ name, parameters }); return { data: true }; } };
  assert.equal(await runtime.renewExecutionLease(client, execution), true);
  assert.equal(await runtime.finalizeStep(client, execution, 'step-1', 'start', { outcome: 'succeeded', next: 'next' }), true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    {
      name: 'renew_automation_step_lease',
      parameters: {
        p_organization_id: 'tenant-1', p_execution_id: 'exec-1', p_lease_token: 'lease-2', p_attempt: 2,
      },
    },
    {
      name: 'finalize_automation_step',
      parameters: {
        p_organization_id: 'tenant-1', p_execution_id: 'exec-1', p_step_id: 'step-1',
        p_node_key: 'start', p_lease_token: 'lease-2', p_attempt: 2, p_outcome: 'succeeded',
        p_next_node_key: 'next', p_output: {}, p_error_code: null,
      },
    },
  ]);
  const lostReply = { async rpc() { return { error: new Error('private provider response') }; } };
  await assert.rejects(runtime.finalizeStep(lostReply, execution, 'step-1', 'start', { outcome: 'succeeded' }),
    { message: 'automation_step_journal_unconfirmed' });
});

test('a lost journal acknowledgement remains fenced instead of writing a second failure', async () => {
  const client = { async rpc() { return { data: [{ id: 'exec-1', attempt_count: 2 }] }; } };
  let failures = 0;
  const runtime = buildRuntime(['AutomationStepJournalUnconfirmed', 'AutomationStepFailureFinalized', 'processExecutions'], {
    adminClient: () => client, workerID: () => 'lease-2', bounded: () => 5,
    runExecution: async () => vm.runInContext('throw new AutomationStepJournalUnconfirmed();', runtime),
    failExecution: async () => { failures += 1; },
  });
  const result = await runtime.processExecutions();
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { claimed: 1, completed: 0, failed: 0, unconfirmed: 1 });
  assert.equal(failures, 0);
});

const runInactivity = async (author) => {
  const rows = {
    leads: [{ id: 'lead', assigned_user_id: author, created_at: '2020-05-01T00:00:00Z' }],
    automations: [{ id: 'flow', created_by: 'original-author', active_flow_version_id: 'version' }],
    automation_flow_versions: [{
      id: 'version', created_by: 'published-author', trigger_config: { filter_user_id: '__me__' }, first_node_key: 'first',
    }],
  };
  const started = [];
  const client = {
    from(table) {
      const query = {
        select(fields) {
          if (table === 'automation_flow_versions') assert.ok(fields.split(',').includes('created_by'));
          return query;
        },
        eq() { return query; },
        not() { return query; },
        is() { return query; },
        order() { return query; },
        limit() { return query; },
        in() { return query; },
        maybeSingle() { return Promise.resolve({ data: rows[table][0] }); },
        then(resolve) { return Promise.resolve({ data: rows[table] }).then(resolve); },
      };
      return query;
    },
    async rpc(name, parameters) {
      assert.equal(name, 'start_automation_execution_from_event');
      started.push(parameters);
      return { data: { status: 'queued' } };
    },
  };
  const runtime = buildRuntime(['triggerMatches', 'processEvent'], { moduleEnabled: async () => true });
  const queued = await runtime.processEvent(client, {
    id: 'event', event_type: 'inactivity', lead_id: 'lead', organization_id: 'tenant',
    payload: { flow_version_id: 'version', last_activity_at: '2020-05-01T00:00:00Z' },
  });
  return { queued, started };
};

test('inactivity resolves __me__ with the published version author and records the source', async () => {
  const old = await runInactivity('original-author');
  assert.equal(old.queued, 0);
  const current = await runInactivity('published-author');
  assert.equal(current.queued, 1);
  assert.equal(current.started[0].p_execution_data.assignee_filter_source, 'published_version');
  assert.match(read('supabase/migrations/20260921115616_add_silent_historical_lead_import.sql'),
    /filter_user_id' = '__me__'\s+and fv\.created_by = l\.assigned_user_id/);
});

const runtimeRoot = process.env.VIMOB_RELEASE_TEST_PGLITE_ROOT;

test('the SQL inactivity producer and Edge agree when the original and published authors differ', {
  skip: !runtimeRoot && 'Set VIMOB_RELEASE_TEST_PGLITE_ROOT to the local PGlite workspace.',
}, async () => {
  const { PGlite } = createRequire(path.resolve(runtimeRoot, 'package.json'))('@electric-sql/pglite');
  const db = new PGlite();
  try {
    const producer = read('supabase/migrations/20260921115616_add_silent_historical_lead_import.sql')
      .match(/create or replace function public\.enqueue_due_automation_inactivity\([\s\S]+?\n\$\$;/)?.[0];
    assert.ok(producer, 'canonical SQL inactivity producer');
    await db.exec(`
      create table public.automations (organization_id uuid, active_flow_version_id uuid, is_active boolean, deleted_at timestamptz);
      create table public.automation_flow_versions (id uuid, trigger_type text, requires_review boolean, trigger_config jsonb, created_by uuid);
      create table public.organization_modules (organization_id uuid, module_name text, is_enabled boolean);
      create table public.leads (
        id uuid, organization_id uuid, assigned_user_id uuid, last_contact_at timestamptz, updated_at timestamptz,
        created_at timestamptz, operational_effects_suppressed boolean
      );
      create table public.automation_event_outbox (
        organization_id uuid, event_type text, aggregate_type text, aggregate_id uuid, lead_id uuid, dedupe_key text unique, payload jsonb
      );`);
    await db.exec(producer);
    const id = (suffix) => 'f1360000-0000-4000-8000-00000000000' + suffix;
    const tenant = id(1), version = id(2), original = id(3), publisher = id(4);
    await db.query("insert into public.automations values ($1,$2,true,null)", [tenant, version]);
    await db.query("insert into public.automation_flow_versions values ($1,'inactivity',false,$2,$3)",
      [version, { inactivity_value: 1, inactivity_unit: 'days', filter_user_id: '__me__' }, publisher]);
    await db.query("insert into public.organization_modules values ($1,'automations',true)", [tenant]);
    await db.query(`insert into public.leads values
      ($1,$2,$3,null,'2020-01-01','2020-01-01',false),
      ($4,$2,$5,null,'2020-01-01','2020-01-01',false)`, [id(5), tenant, original, id(6), publisher]);
    const { rows } = await db.query('select lead_id from public.enqueue_due_automation_inactivity(10)');
    assert.deepEqual(rows, [{ lead_id: id(6) }]);
    assert.equal((await runInactivity('original-author')).queued, 0);
    assert.equal((await runInactivity('published-author')).queued, rows.length);
  } finally {
    await db.close();
  }
});

test('PostgreSQL commits the attempt and cursor together and refuses stale or unrelated ownership', {
  skip: !runtimeRoot && 'Set VIMOB_RELEASE_TEST_PGLITE_ROOT to the local PGlite workspace.',
}, async () => {
  const { PGlite } = createRequire(path.resolve(runtimeRoot, 'package.json'))('@electric-sql/pglite');
  const db = new PGlite();
  const baseline = read('supabase/reconciliation/local-bootstrap/baseline-20261016.sql');
  const apply = (file) => db.exec(read('supabase/migrations/' + file));
  const id = (suffix) => 'f1300000-0000-4000-8000-00000000000' + suffix;
  const org = id(1), other = id(2), execution = id(3), flow = id(4), version = id(5), step = id(6);
  const finalize = (...args) => db.query(
    'select public.finalize_automation_step($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as result', args,
  ).then(({ rows: [row] }) => row.result);
  const recordStep = (next, attempt, node) => db.query(
    `insert into public.automation_execution_steps
      (id, execution_id, organization_id, flow_version_id, node_key,node_type,status,attempt)
      values ($1,$2,$3,$4,$5,'action','running',$6)`, [next, execution, org, version, node, attempt],
  );
  const finish = (position = 'next', overrides = []) => finalize(...[
    org, execution, step, 'start', 'lease-2', 2, 'succeeded', position, { accepted: true }, null,
  ].map((value, index) => overrides[index] ?? value));
  const state = () => db.query(`select e.status as execution_status, e.current_node_key, s.status as step_status
    from public.automation_executions e join public.automation_execution_steps s on s.execution_id=e.id
    where e.id=$1 and s.id=$2`, [execution, step]).then(({ rows: [row] }) => row);

  try {
    await db.exec('create role anon; create role authenticated; create role service_role; create schema private;');
    for (const table of ['automation_executions', 'automation_execution_steps']) {
      const schema = new RegExp('^CREATE TABLE public\\.' + table + ' \\(\\r?\\n[\\s\\S]+?^\\);', 'm').exec(baseline)?.[0];
      assert.ok(schema, table);
      await db.exec(schema);
    }
    await db.exec('grant select, update on public.automation_executions,public.automation_execution_steps to service_role;');
    await apply('20261201152541_finalize_automation_step_atomically.sql');
    await apply('20261201152542_add_automation_coordinator_leases.sql');
    const { rows: [acl] } = await db.query(`select
      has_function_privilege('anon','public.finalize_automation_step(uuid,uuid,uuid,text,text,integer,text,text,jsonb,text)','EXECUTE') as anon_allowed,
      has_function_privilege('service_role','public.finalize_automation_step(uuid,uuid,uuid,text,text,integer,text,text,jsonb,text)','EXECUTE') as service_allowed`);
    assert.deepEqual(acl, { anon_allowed: false, service_allowed: true });

    await db.query(`insert into public.automation_executions
      (id, organization_id, automation_id, flow_version_id,status,current_node_key,locked_at,locked_by,attempt_count)
      values ($1,$2,$3,$4,'running','start',now(),'lease-2',2)`, [execution, org, flow, version]);
    await recordStep(id(7), 1, 'start');
    await recordStep(step, 2, 'start');

    for (const mismatch of [[other], [, , , 'wrong-node'], [, , , , 'lease-1'], [, , , , , 1]]) {
      assert.equal(await finish('next', mismatch), false);
    }
    await db.query("update public.automation_executions set locked_at=now()-interval '16 minutes' where id=$1", [execution]);
    assert.equal(await finish(), false);
    const renewal = () => db.query('select public.renew_automation_step_lease($1,$2,$3,$4) as renewed',
      [org, execution, 'lease-2', 2]).then(({ rows: [row] }) => row.renewed);
    assert.equal(await renewal(), false, 'a stale worker could resurrect its expired lease');
    await db.query("update public.automation_executions set locked_at=now() where id=$1", [execution]);
    assert.equal(await renewal(), true);

    await db.exec("alter table public.automation_executions add check (current_node_key is distinct from 'blocked');");
    await assert.rejects(finish('blocked'), { code: '23514' });
    assert.deepEqual(await state(), { execution_status: 'running', current_node_key: 'start', step_status: 'running' });

    await db.exec('set role service_role;');
    assert.equal(await finish(), true);
    await db.exec('reset role;');
    assert.equal(await finish(), false);
    assert.deepEqual(await state(), { execution_status: 'running', current_node_key: 'next', step_status: 'succeeded' });
    const orphan = await db.query('select status,error_message from public.automation_execution_steps where id=$1', [id(7)]);
    assert.deepEqual(orphan.rows, [{ status: 'cancelled', error_message: 'execution_lease_superseded' }]);

    const terminal = id(8);
    await recordStep(terminal, 2, 'next');
    assert.equal(await finalize(org, execution, terminal, 'next', 'lease-2', 2, 'succeeded', null, {}, null), true);
    assert.deepEqual(await state(), { execution_status: 'completed', current_node_key: null, step_status: 'succeeded' });
  } finally {
    await db.close();
  }
});
