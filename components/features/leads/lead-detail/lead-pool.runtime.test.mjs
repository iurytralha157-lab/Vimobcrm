import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

// The real question ("pegar este lead?"), the real administrator bar and the
// real card button, with the two server actions replaced by recorders. Nothing
// here contacts an API.
const require = createRequire(import.meta.url);
const { webpack } = require('next/dist/compiled/webpack/webpack.js');
const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const ID = '11111111-1111-4111-8111-111111111111';
const QUEUE = '22222222-2222-4222-8222-222222222222';
let directory, browser, bundle;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'vimob-lead-pool-'));
  const file = (name) => join(directory, name);
  await writeFile(file('loader.cjs'), `const ts=require(${JSON.stringify(require.resolve('typescript'))});module.exports=s=>ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText;`);
  await writeFile(file('hooks.js'), `
    export const useClaimQueuePool=()=>({isPending:window.h.claimPending,mutate:variables=>window.h.claims.push(variables.lead.id)});
    export const useAssignLeadRoundRobin=()=>({isPending:window.h.redistributePending,mutate:leadId=>window.h.redistributions.push(leadId)});
  `);
  await writeFile(file('entry.js'), `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
    import {LeadPoolClaimDialog} from ${JSON.stringify(join(repository, 'components/features/leads/lead-detail/LeadPoolClaimDialog.tsx'))};
    import {LeadPoolAdminBar} from ${JSON.stringify(join(repository, 'components/features/leads/lead-detail/LeadPoolAdminBar.tsx'))};
    import {QueuePoolClaimButton} from ${JSON.stringify(join(repository, 'components/features/leads/QueuePoolClaimButton.tsx'))};
    const pool=(extra={})=>({kind:'unassigned',round_robin_id:${JSON.stringify(QUEUE)},episode_id:${JSON.stringify(ID)},revision:1,state:'pool_waiting',reason:'no_available_members',can_claim:true,...extra});
    window.h={claims:[],redistributions:[],closed:0,pickers:0,cardClicks:0,claimPending:false,redistributePending:false,pool,
      lead:(extra={},poolExtra={})=>({id:${JSON.stringify(ID)},organization_id:'org',assigned_user_id:null,queue_pool:pool(poolExtra),...extra})};
    const root=createRoot(document.getElementById('root'));
    window.h.show=(kind,lead,props={})=>flushSync(()=>root.render(
      kind==='dialog'?React.createElement(LeadPoolClaimDialog,{lead,leadName:'Carla Cliente',onClose:()=>{window.h.closed++}}):
      kind==='bar'?React.createElement(LeadPoolAdminBar,{lead,onChangeAssignee:()=>{window.h.pickers++},...props}):
      React.createElement('div',{onClick:()=>{window.h.cardClicks++}},React.createElement(QueuePoolClaimButton,{lead,compact:true,leadName:'Carla Cliente',...props}))));
  `);
  await new Promise((resolveBuild, rejectBuild) => {
    const compiler = webpack({ mode: 'development', target: 'web', devtool: false, entry: file('entry.js'), output: { path: directory, filename: 'bundle.js' },
      resolve: { extensions: ['.ts', '.tsx', '.js'], modules: [join(repository, 'node_modules'), 'node_modules'], alias: {
        '@/hooks/leads/use-claim-queue-pool': file('hooks.js'), '@/hooks/use-assign-lead-roundrobin': file('hooks.js'), '@': repository } },
      module: { rules: [{ test: /\.tsx?$/, exclude: /node_modules/, use: file('loader.cjs') }] } });
    compiler.run((error, stats) => compiler.close(() => error ? rejectBuild(error) : stats.hasErrors() ? rejectBuild(new Error(stats.toString({ all: false, errors: true }))) : resolveBuild()));
  });
  bundle = await readFile(file('bundle.js'), 'utf8');
  browser = await chromium.launch({ headless: true });
}, { timeout: 180000 });

after(async () => {
  await browser?.close();
  if (directory) {
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + '\\') || resolve(directory).startsWith(resolve(tmpdir()) + '/'));
    assert.ok(basename(directory).startsWith('vimob-lead-pool-'));
    await rm(directory, { recursive: true, force: true });
  }
});

async function open(t) {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.request().isNavigationRequest() ? route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }) : route.abort());
  await page.goto('https://crm.example.test');
  await page.addScriptTag({ content: bundle });
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  return page;
}
const state = page => page.evaluate(() => ({ claims: h.claims, redistributions: h.redistributions, closed: h.closed, pickers: h.pickers, cardClicks: h.cardClicks }));

test('the question names the lead, explains the pool and takes the lead only on confirmation', async t => {
  const page = await open(t);
  await page.evaluate(() => h.show('dialog', h.lead()));
  const dialog = page.getByRole('alertdialog');
  await dialog.getByText('Carla Cliente').waitFor();
  await dialog.getByText('Lead no bolsão · sem responsável').waitFor();
  await dialog.getByText('Este lead está no bolsão. Quer pegar para você e iniciar o atendimento?').waitFor();
  await dialog.getByText('Não havia ninguém disponível na fila quando ele chegou.', { exact: false }).waitFor();
  assert.deepEqual((await state(page)).claims, [], 'opening the question takes nothing');
  await dialog.getByRole('button', { name: 'Agora não' }).click();
  assert.deepEqual(await state(page), { claims: [], redistributions: [], closed: 1, pickers: 0, cardClicks: 0 });

  await page.evaluate(() => h.show('dialog', h.lead()));
  await page.getByRole('alertdialog').getByRole('button', { name: 'Pegar lead' }).click();
  assert.deepEqual((await state(page)).claims, [ID]);
});

test('a lead that no queue serves tells why it is waiting', async t => {
  const page = await open(t);
  await page.evaluate(() => h.show('dialog', h.lead({}, { round_robin_id: null, reason: 'no_matching_queue' })));
  await page.getByRole('alertdialog').getByText('Nenhuma fila de distribuição atende este lead.', { exact: false }).waitFor();
});

test('while the lead is being taken the question cannot be answered twice nor dismissed', async t => {
  const page = await open(t);
  await page.evaluate(() => { h.claimPending = true; h.show('dialog', h.lead()); });
  const dialog = page.getByRole('alertdialog');
  const taking = dialog.getByRole('button', { name: 'Pegando…' });
  assert.equal(await taking.isDisabled(), true);
  assert.equal(await dialog.getByRole('button', { name: 'Agora não' }).isDisabled(), true);
  await page.keyboard.press('Escape');
  assert.equal((await state(page)).closed, 0, 'Escape does not abandon a claim in flight');
});

test('a person whose access cannot take leads is told so and offered no action', async t => {
  const page = await open(t);
  await page.evaluate(() => h.show('dialog', h.lead({}, { can_claim: false })));
  const dialog = page.getByRole('alertdialog');
  await dialog.getByText('o seu acesso não permite pegar leads', { exact: false }).waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Pegar lead' }).count(), 0);
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  assert.equal((await state(page)).closed, 1);
});

test('the administrator bar offers exactly the three actions that give the lead an owner', async t => {
  const page = await open(t);
  await page.evaluate(() => h.show('bar', h.lead({}, { can_assign: true })));
  const bar = page.locator('[data-lead-pool-admin]');
  await bar.getByText('Lead no bolsão · sem responsável').waitFor();
  await bar.getByText('O card fica só para leitura até alguém ser o responsável.', { exact: false }).waitFor();
  assert.deepEqual(await bar.getByRole('button').allTextContents(), ['Pegar para mim', 'Mudar responsável', 'Distribuir pela fila']);
  await bar.getByRole('button', { name: 'Pegar para mim' }).click();
  await bar.getByRole('button', { name: 'Mudar responsável' }).click();
  await bar.getByRole('button', { name: 'Distribuir pela fila' }).click();
  assert.deepEqual(await state(page), { claims: [ID], redistributions: [ID], closed: 0, pickers: 1, cardClicks: 0 });
});

test('a lead without a queue has no queue to try again, and every button waits while one action runs', async t => {
  const page = await open(t);
  await page.evaluate(() => h.show('bar', h.lead({}, { can_assign: true, round_robin_id: null, reason: 'no_matching_queue' })));
  const bar = page.locator('[data-lead-pool-admin]');
  assert.deepEqual(await bar.getByRole('button').allTextContents(), ['Pegar para mim', 'Mudar responsável']);

  await page.evaluate(() => { h.redistributePending = true; h.show('bar', h.lead({}, { can_assign: true })); });
  for (const button of await bar.getByRole('button').all()) assert.equal(await button.isDisabled(), true);
  await bar.getByRole('button', { name: 'Distribuindo…' }).waitFor();

  await page.evaluate(() => { h.redistributePending = false; h.show('bar', h.lead({}, { can_assign: true }), { changingAssignee: true }); });
  await bar.getByRole('button', { name: 'Passando…' }).waitFor();
  for (const button of await bar.getByRole('button').all()) assert.equal(await button.isDisabled(), true);
});

test('the bar never appears for who cannot hand the lead over, nor for the pool of a queue with a calendar', async t => {
  const page = await open(t);
  for (const lead of ['h.lead()', "h.lead({}, { can_assign: true, kind: undefined })", "h.lead({ assigned_user_id: 'someone' }, { can_assign: true })"]) {
    await page.evaluate(`h.show('bar', ${lead})`);
    assert.equal(await page.locator('[data-lead-pool-admin]').count(), 0, lead);
  }
});

test('on the card, a pooled lead shows its tag and asks before handing the lead over', async t => {
  const page = await open(t);
  await page.evaluate(() => h.show('button', h.lead()));
  await page.locator('[data-lead-pool-tag]').getByText('Bolsão').waitFor();
  await page.getByRole('button', { name: 'Pegar lead' }).click();
  let snapshot = await state(page);
  assert.deepEqual(snapshot.claims, [], 'the card button asks first');
  assert.equal(snapshot.cardClicks, 0, 'and does not open the card underneath');
  const dialog = page.getByRole('alertdialog');
  await dialog.getByText('Este lead está no bolsão. Quer pegar para você e iniciar o atendimento?').waitFor();
  await dialog.getByRole('button', { name: 'Pegar lead' }).click();
  snapshot = await state(page);
  assert.deepEqual(snapshot.claims, [ID]);
});

test('on the card, who cannot take the lead sees only the tag; the other pool keeps "Assumir lead"', async t => {
  const page = await open(t);
  await page.evaluate(() => h.show('button', h.lead({}, { can_claim: false })));
  await page.locator('[data-lead-pool-tag]').waitFor();
  assert.equal(await page.getByRole('button').count(), 0);

  await page.evaluate(() => h.show('button', h.lead({}, { kind: undefined })));
  assert.equal(await page.locator('[data-lead-pool-tag]').count(), 0);
  await page.getByRole('button', { name: 'Assumir lead' }).click();
  assert.deepEqual((await state(page)).claims, [ID], 'the pool of a queue with a calendar claims at once, as before');

  await page.evaluate(() => h.show('button', h.lead({ assigned_user_id: 'someone' })));
  assert.equal(await page.locator('[data-lead-pool-tag]').count(), 0);
  assert.equal(await page.getByRole('button').count(), 0);
});
