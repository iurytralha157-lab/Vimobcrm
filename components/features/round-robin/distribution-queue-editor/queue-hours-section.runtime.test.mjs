import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

// The real "Horário da fila" section in its two modes. Nothing contacts an API.
const require = createRequire(import.meta.url);
const { webpack } = require('next/dist/compiled/webpack/webpack.js');
const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
let directory, browser, bundle;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'vimob-queue-hours-'));
  const file = (name) => join(directory, name);
  await writeFile(file('loader.cjs'), `const ts=require(${JSON.stringify(require.resolve('typescript'))});module.exports=s=>ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText;`);
  await writeFile(file('entry.js'), `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
    import {DistributionQueueScheduleSection} from ${JSON.stringify(join(repository, 'components/features/round-robin/distribution-queue-editor/DistributionQueueScheduleSection.tsx'))};
    window.h={schedule:undefined,changes:0,cleared:0,poolSwitches:0};
    const root=createRoot(document.getElementById('root'));
    window.h.show=(props)=>{window.h.props=props;flushSync(()=>root.render(React.createElement(DistributionQueueScheduleSection,{
      schedule:window.h.schedule,available:true,
      onChange:(schedule)=>{window.h.schedule=schedule;window.h.changes++;window.h.show(window.h.props);},
      onClear:()=>{window.h.schedule=undefined;window.h.cleared++;window.h.show(window.h.props);},
      ...props,...(props.mode==='calendar'?{onPoolNotificationsChange:()=>{window.h.poolSwitches++;}}:{})})));};
  `);
  await new Promise((resolveBuild, rejectBuild) => {
    const compiler = webpack({ mode: 'development', target: 'web', devtool: false, entry: file('entry.js'), output: { path: directory, filename: 'bundle.js' },
      resolve: { extensions: ['.ts', '.tsx', '.js'], modules: [join(repository, 'node_modules'), 'node_modules'], alias: { '@': repository } },
      module: { rules: [{ test: /\.tsx?$/, exclude: /node_modules/, use: file('loader.cjs') }] } });
    compiler.run((error, stats) => compiler.close(() => error ? rejectBuild(error) : stats.hasErrors() ? rejectBuild(new Error(stats.toString({ all: false, errors: true }))) : resolveBuild()));
  });
  bundle = await readFile(file('bundle.js'), 'utf8');
  browser = await chromium.launch({ headless: true });
}, { timeout: 180000 });

after(async () => {
  await browser?.close();
  if (directory) {
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + '/') || resolve(directory).startsWith(resolve(tmpdir()) + '\\'));
    assert.ok(basename(directory).startsWith('vimob-queue-hours-'));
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

test('queue hours: the week is defined day by day, with the push note and without the WhatsApp switch of the calendar', async t => {
  const page = await open(t);
  await page.evaluate(() => h.show({ mode: 'hours' }));
  await page.getByRole('button', { name: 'Definir horário da fila' }).click();
  assert.equal(await page.evaluate(() => h.schedule?.days.length), 7, 'starts as a week with nothing chosen for the operator');
  await page.locator('[data-queue-hours-pool-note]').getByText('só por push', { exact: false }).waitFor();
  assert.equal(await page.getByText('Avisar participantes e líderes por WhatsApp').count(), 0);
  assert.equal(await page.getByRole('alert').count(), 1, 'an empty draft cannot be saved yet');

  await page.getByLabel('Fuso horário').fill('America/Sao_Paulo');
  await page.getByText('Ligue ao menos um dia.', { exact: false }).waitFor();
  await page.getByRole('switch', { name: 'Distribuir em Segunda-feira' }).click();
  await page.getByLabel('Início em Segunda-feira').fill('08:00');
  await page.getByLabel('Fim em Segunda-feira').fill('18:00');
  const monday = await page.evaluate(() => h.schedule.days[1]);
  assert.deepEqual(monday, { day_of_week: 1, is_active: true, is_all_day: false, start_time: '08:00', end_time: '18:00' });
  assert.equal(await page.getByRole('alert').count(), 0, 'a complete week with one open day has nothing to fix');

  await page.getByRole('switch', { name: 'Distribuir 24h em Segunda-feira' }).click();
  assert.deepEqual(await page.evaluate(() => h.schedule.days[1]), { day_of_week: 1, is_active: true, is_all_day: true, start_time: null, end_time: null });

  await page.getByRole('button', { name: 'Continuar sem escala' }).click();
  assert.deepEqual(await page.evaluate(() => ({ schedule: h.schedule ?? null, cleared: h.cleared })), { schedule: null, cleared: 1 }, 'the hours can always be removed');
});

test('queue hours: a shift that ends on the next day is told as such', async t => {
  const page = await open(t);
  await page.evaluate(() => { h.schedule = { version: 1, timezone: 'America/Sao_Paulo', days: Array.from({ length: 7 }, (_, d) => d === 4
    ? { day_of_week: d, is_active: true, is_all_day: false, start_time: '22:00', end_time: '02:00' }
    : { day_of_week: d, is_active: false, is_all_day: false, start_time: null, end_time: null }) }; h.show({ mode: 'hours' }); });
  await page.getByText('Termina no dia seguinte.').waitFor();
  assert.equal(await page.getByRole('alert').count(), 0);
});

test('the calendar mode is unchanged: it keeps its WhatsApp switch and has no push note', async t => {
  const page = await open(t);
  await page.evaluate(() => h.show({ mode: 'calendar' }));
  await page.getByRole('button', { name: 'Definir horário da fila' }).click();
  await page.getByText('Avisar participantes e líderes por WhatsApp').waitFor();
  assert.equal(await page.locator('[data-queue-hours-pool-note]').count(), 0);
  await page.getByText('Todos os dias estão fechados', { exact: false }).waitFor();
  assert.equal(await page.getByText('Ligue ao menos um dia.', { exact: false }).count(), 0, 'a calendar may be closed all week');
});

test('without either schedule available the section says so and offers nothing', async t => {
  const page = await open(t);
  await page.evaluate(() => h.show({ mode: 'calendar', available: false }));
  await page.getByText('A escala semanal ainda não está disponível neste ambiente.').waitFor();
  assert.equal(await page.getByRole('button').count(), 0);
});
