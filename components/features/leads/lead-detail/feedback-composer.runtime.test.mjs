import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { chromium } from '@playwright/test';

// The real feedback field of the lead card (LeadDetailActions + LeadFeedbackComposer) and the
// real lead history (LeadHistoryTimeline) in a browser. The colleagues who can be mentioned,
// the microphone, the browser dictation and the signed address of a file are synthetic:
// no service, database, authentication or external request.
const require = createRequire(import.meta.url);
const { webpack } = require('next/dist/compiled/webpack/webpack.js');
const ts = require('typescript');
const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const LEAD = '33333333-3333-4333-8333-333333333333';
let directory, browser, bundle;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'vimob-feedback-composer-'));
  const aliases = {};
  async function mock(name, source) {
    const file = join(directory, `mock-${Object.keys(aliases).length}.js`);
    await writeFile(file, source);
    aliases[`${name}$`] = file;
    return file;
  }
  const iconNames = new Set();
  for (const file of ['LeadDetailActions.tsx', 'LeadFeedbackComposer.tsx', 'LeadFeedbackHistoryExtras.tsx', 'LeadHistoryTimeline.tsx']) {
    const path = `components/features/leads/lead-detail/${file}`;
    const parsed = ts.createSourceFile(path, await readFile(join(repository, path), 'utf8'), ts.ScriptTarget.Latest, true);
    for (const statement of parsed.statements) {
      if (ts.isImportDeclaration(statement) && statement.moduleSpecifier.text === 'lucide-react') {
        for (const element of statement.importClause?.namedBindings?.elements || []) iconNames.add((element.propertyName || element.name).text);
      }
    }
  }
  await mock('lucide-react', `import React from'react';${[...iconNames].map(name => `export const ${name}=props=>React.createElement('svg',{...props,'aria-hidden':true});`).join('')}`);
  await mock('sonner', `const push=kind=>message=>window.h.toasts.push({kind,message});export const toast={error:push('error'),success:push('success'),warning:push('warning')};`);
  await mock('@/lib/client-id', `let next=0;export const createUUID=()=>'00000000-0000-4000-8000-'+String(++next).padStart(12,'0');`);
  await mock('@/components/features/leads/LeadCadencePanel', 'export const LeadCadencePanel=()=>null;');
  await mock('@/hooks/leads/use-lead-mention-candidates', `export const useLeadMentionCandidates=(leadId,enabled)=>{const h=window.h;if(enabled)h.candidateReads.add(leadId);
    return{data:enabled&&!h.candidatesPending&&!h.candidatesError?h.candidates:undefined,isPending:!enabled||Boolean(h.candidatesPending),isError:enabled&&Boolean(h.candidatesError),refetch:async()=>{h.candidatesError=false;h.retries++;h.rerender()}}};`);
  await mock('@/hooks/use-lead-attachments', `export const useLeadAttachmentAccess=(attachment,open)=>{const h=window.h;const state=h.access[attachment.id]||{};
    if(open&&!h.opened.includes(attachment.id))h.opened.push(attachment.id);
    return{authorizedAttachment:open&&state.url?{...attachment,file_url:state.url}:null,isFetching:Boolean(open&&state.fetching),isError:Boolean(open&&state.error),isSuccess:Boolean(open&&!state.error&&!state.fetching),refetch:async()=>{h.accessRetries++;h.access[attachment.id]={url:state.retryUrl};h.rerender()}}};`);
  const nothing = await mock('synthetic-empty-card', 'export const LeadNextActionCard=()=>null;export const LeadAgendaCard=()=>null;');
  const loader = join(directory, 'tsx-loader.cjs');
  await writeFile(loader, `const ts=require(${JSON.stringify(require.resolve('typescript'))});module.exports=s=>ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText;`);
  const entry = join(directory, 'entry.js');
  await writeFile(entry, `import React from'react';import{createRoot}from'react-dom/client';
    import{LeadDetailActions}from'@/components/features/leads/lead-detail/LeadDetailActions';
    import{LeadHistoryTimeline}from'@/components/features/leads/lead-detail/LeadHistoryTimeline';
    const h=window.h={mode:'composer',mobile:false,value:'',kind:'note',attachments:[],mentions:[],saves:[],toasts:[],canProgress:true,pending:false,uploading:false,
      candidates:[],candidateReads:new Set(),retries:0,events:[],access:{},opened:[],accessRetries:0,recognitions:[],recorders:[],micRequests:0};
    const describe=file=>({name:file.name,type:file.type,size:file.size});
    h.snapshot=()=>({value:h.value,kind:h.kind,mentions:h.mentions,attachments:h.attachments.map(item=>({kind:item.kind,duration:item.durationSeconds,...describe(item.file)}))});
    function Harness(){const[,force]=React.useReducer(count=>count+1,0);h.rerender=force;
      if(h.mode==='history')return React.createElement(LeadHistoryTimeline,{leadId:${JSON.stringify(LEAD)},events:h.events,loading:false,error:false,onRetry(){},hasOlder:false,loadingOlder:false,onLoadOlder(){},now:Date.parse('2026-12-15T18:00:00Z'),mobile:h.mobile,whatsappConversation:null});
      return React.createElement(LeadDetailActions,{mobile:h.mobile,now:Date.parse('2026-12-15T18:00:00Z'),
        schedule:{visible:false,manageable:false,events:[],locale:undefined,timeZone:null,error:false,pending:false,hasNextPage:false,fetchingNextPage:false,onFetchMore(){},onRefetch(){},onEditEvent(){},onResolveEvent(){}},
        cadence:{state:null,isLoading:false,error:null,canOperate:true,onComplete(){}},
        feedback:{value:h.value,kind:h.kind,canProgress:h.canProgress,pending:h.pending,uploading:h.uploading,
          onChange:value=>{h.value=value;force()},onKindChange:kind=>{h.kind=kind;force()},onSave:()=>{h.saves.push(h.snapshot())},
          leadId:${JSON.stringify(LEAD)},organizationId:'11111111-1111-4111-8111-111111111111',actorId:'44444444-4444-4444-8444-444444444444',
          attachments:h.attachments,onAttachmentsChange:change=>{h.attachments=change(h.attachments);force()},
          mentions:h.mentions,onMentionsChange:change=>{h.mentions=change(h.mentions);force()},leadFirstName:'Carla'}})}
    const root=createRoot(document.getElementById('root'));h.render=()=>root.render(React.createElement(Harness));`);
  await new Promise((done, reject) => {
    const compiler = webpack({ mode: 'development', target: 'web', entry, output: { path: directory, filename: 'feedback.js' },
      resolve: { extensions: ['.ts', '.tsx', '.js'], modules: [join(repository, 'node_modules'), 'node_modules'], alias: { ...aliases, '@': repository } },
      // The two cards above the feedback field are not part of this suite.
      plugins: [new webpack.NormalModuleReplacementPlugin(/^\.\/Lead(NextAction|Agenda)Card$/, nothing)],
      module: { rules: [{ test: /\.tsx?$/, exclude: /node_modules/, use: loader }] } });
    compiler.run((error, stats) => compiler.close(() => error ? reject(error) : stats.hasErrors() ? reject(Error(stats.toString({ all: false, errors: true }))) : done()));
  });
  bundle = await readFile(join(directory, 'feedback.js'), 'utf8');
  browser = await chromium.launch({ headless: true });
}, { timeout: 180_000 });

after(async () => {
  await browser?.close();
  if (directory) {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith('vimob-feedback-composer-'));
    await rm(directory, { recursive: true, force: true });
  }
});

const team = [
  { id: 'b1000000-0000-4000-8000-000000000001', name: 'Bruno Corretor', avatar_url: null },
  { id: 'b1000000-0000-4000-8000-000000000002', name: 'Marta Admin', avatar_url: null },
  { id: 'b1000000-0000-4000-8000-000000000003', name: 'Márcio Líder', avatar_url: null },
];

// A microphone that records a few synthetic bytes and a browser that dictates what the test says.
const device = ({ recorder = true, dictation = true } = {}) => `(() => {
  const h = () => window.h;
  if (${recorder}) {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => {
      h().micRequests += 1;
      if (h().denyMicrophone) throw new DOMException('denied', 'NotAllowedError');
      return { getTracks: () => [{ stop() { h().tracksStopped = (h().tracksStopped || 0) + 1; } }] };
    } } });
    window.MediaRecorder = class {
      static isTypeSupported(mime) { return mime === 'audio/webm;codecs=opus'; }
      constructor(stream, options) { this.mimeType = options.mimeType; this.state = 'inactive'; h().recorders.push(this); }
      start() { this.state = 'recording'; }
      stop() { if (this.state === 'inactive') return; this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob([new Uint8Array([26, 69, 223, 163, 1, 2, 3, 4])], { type: this.mimeType }) }); this.onstop?.(); }
    };
  } else { delete window.MediaRecorder; }
  if (${dictation}) {
    // The browser of the test has its own speech service; the synthetic one answers under both names.
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      constructor() { this.starts = 0; this.stopped = false; h().recognitions.push(this); }
      start() { this.starts += 1; if (h().dictationRefused) { setTimeout(() => this.onerror?.({ error: 'not-allowed' })); } }
      stop() { this.stopped = true; }
      abort() { this.stopped = true; }
    };
  } else { for (const name of ['SpeechRecognition', 'webkitSpeechRecognition']) { delete window[name]; Object.defineProperty(window, name, { configurable: true, value: undefined }); } }
})();`;

async function open(state = {}, features = {}) {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  await page.route('**/*', route => route.abort());
  await page.setContent('<html><body><div id="root"></div></body></html>');
  await page.addScriptTag({ content: bundle });
  await page.addScriptTag({ content: device(features) });
  await page.evaluate((state) => { Object.assign(window.h, state); window.h.render(); }, { candidates: team, ...state });
  return page;
}
const field = page => page.getByLabel('Feedback do atendimento', { exact: true });
const save = page => page.getByRole('button', { name: /Registrar feedback|Registrando|Enviando anexos/ });
const snapshot = page => page.evaluate(() => window.h.snapshot());
const speak = (page, text, final = true) => page.evaluate(({ text, final }) => {
  const recognition = window.h.recognitions.at(-1);
  recognition.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: final })] });
}, { text, final });
const png = name => ({ name, mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]) });

test('typing @ offers who can open the lead; the chosen name goes into the text and is not offered twice', async () => {
  const page = await open();
  try {
    await field(page).fill('Fale com ');
    assert.equal(await page.getByRole('listbox').count(), 0);
    assert.deepEqual(await page.evaluate(() => [...window.h.candidateReads]), [], 'the people are read only when a mention starts');
    await field(page).pressSequentially('@');
    const list = page.getByRole('listbox', { name: 'Pessoas que podem ser mencionadas' });
    assert.deepEqual(await list.getByRole('option').allTextContents(), ['BBruno Corretor', 'MMárcio Líder', 'MMarta Admin']);
    // Accents and case do not matter, and what is typed narrows the list.
    await field(page).pressSequentially('mar');
    assert.deepEqual(await list.getByRole('option').allTextContents(), ['MMárcio Líder', 'MMarta Admin']);
    await page.keyboard.press('ArrowDown');
    assert.equal(await list.getByRole('option', { name: 'Marta Admin' }).getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Enter');
    assert.equal(await field(page).inputValue(), 'Fale com @Marta Admin ');
    assert.equal(await page.getByRole('listbox').count(), 0);
    assert.deepEqual((await snapshot(page)).mentions, [{ id: team[1].id, name: 'Marta Admin' }]);
    // The caret stays after the name: the person keeps writing.
    await field(page).pressSequentially('e @');
    assert.deepEqual(await list.getByRole('option').allTextContents(), ['BBruno Corretor', 'MMárcio Líder'], 'who is already mentioned is not offered again');
    await list.getByRole('option', { name: 'Bruno Corretor' }).click();
    assert.equal(await field(page).inputValue(), 'Fale com @Marta Admin e @Bruno Corretor ');
    assert.equal(await field(page).evaluate(element => document.activeElement === element), true, 'choosing with the mouse keeps the field focused');
    // An e-mail address is not a mention.
    await field(page).pressSequentially('contato@imob');
    assert.equal(await page.getByRole('listbox').count(), 0);
  } finally { await page.close(); }
});

test('the @ button starts a mention, Escape closes the list, and loading, failure and nobody are said in words', async () => {
  const page = await open({ candidatesPending: true });
  try {
    await field(page).fill('Avise');
    await page.getByRole('button', { name: 'Mencionar alguém' }).click();
    assert.equal(await field(page).inputValue(), 'Avise @');
    await page.getByText('Carregando quem pode ser mencionado…').waitFor();
    await page.evaluate(() => { window.h.candidatesPending = false; window.h.candidatesError = true; window.h.rerender(); });
    await page.getByRole('alert').filter({ hasText: 'Não foi possível carregar as pessoas.' }).waitFor();
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await page.getByRole('option', { name: 'Bruno Corretor' }).waitFor();
    assert.equal(await page.evaluate(() => window.h.retries), 1);
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('listbox').count(), 0);
    assert.equal(await field(page).inputValue(), 'Avise @', 'Escape closes the list and keeps what was typed');
    await field(page).pressSequentially('zeca');
    await page.getByText('Ninguém com acesso a este lead tem esse nome.').waitFor();
    await page.evaluate(() => { window.h.candidates = []; window.h.rerender(); });
    await page.getByText('Só você tem acesso a este lead: não há quem mencionar.').waitFor();
  } finally { await page.close(); }
});

test('images are chosen or pasted, shown before saving, refused when they are not pictures and limited to six', async () => {
  const page = await open();
  try {
    assert.equal(await save(page).isDisabled(), true, 'nothing written and nothing attached is nothing to register');
    const picker = page.locator('input[type="file"]');
    assert.equal(await picker.getAttribute('accept'), 'image/jpeg,image/png,image/webp,image/gif');
    await picker.setInputFiles([png('planta.png'), { name: 'contrato.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') }]);
    const chips = page.getByRole('list', { name: 'Anexos deste feedback' }).getByRole('listitem');
    assert.deepEqual(await chips.allTextContents(), ['planta.png1 KB']);
    assert.deepEqual(await page.evaluate(() => window.h.toasts), [{ kind: 'error', message: 'Use uma imagem JPG, PNG, WebP ou GIF.' }]);
    assert.match(await chips.first().locator('img').getAttribute('src'), /^blob:/, 'the picture is previewed from this browser');
    // An image alone is a feedback.
    assert.equal(await save(page).isDisabled(), false);
    // A copied picture pasted in the field becomes an attachment; the text is not touched.
    await field(page).fill('Segue a planta');
    await field(page).evaluate((element) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'print.png', { type: 'image/png' }));
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    assert.deepEqual((await snapshot(page)).attachments.map(item => item.name), ['planta.png', 'print.png']);
    assert.equal(await field(page).inputValue(), 'Segue a planta');
    await page.getByRole('button', { name: 'Tirar planta.png' }).click();
    assert.deepEqual((await snapshot(page)).attachments.map(item => item.name), ['print.png']);
    await picker.setInputFiles(['a', 'b', 'c', 'd', 'e', 'f'].map(letter => png(`${letter}.png`)));
    assert.equal((await snapshot(page)).attachments.length, 6);
    assert.equal(await page.evaluate(() => window.h.toasts.at(-1).message), 'Cada feedback leva até 6 anexos.');
    assert.equal(await page.getByRole('button', { name: 'Anexar imagem' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Gravar áudio' }).isDisabled(), true);
    await save(page).click();
    assert.deepEqual(await page.evaluate(() => ({ value: window.h.saves[0].value, files: window.h.saves[0].attachments.length })), { value: 'Segue a planta', files: 6 });
  } finally { await page.close(); }
});

test('recording an audio writes what is said in the field and attaches the audio when it stops', async () => {
  const page = await open();
  try {
    await field(page).fill('Ligação feita.');
    await page.getByRole('button', { name: 'Gravar áudio' }).click();
    const status = page.getByRole('status');
    await status.getByText(/^Gravando 0:0\d$/).waitFor();
    await status.getByText('O que você falar também é escrito no campo.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Gravar áudio' }).isDisabled(), true, 'one recording at a time');
    await speak(page, 'cliente quer', false);
    await status.getByText('Ouvindo: cliente quer').waitFor();
    assert.equal(await field(page).inputValue(), 'Ligação feita.', 'only a finished stretch of speech is written');
    await speak(page, 'cliente quer visitar no sábado');
    assert.equal(await field(page).inputValue(), 'Ligação feita. cliente quer visitar no sábado');
    await page.getByRole('button', { name: 'Parar e anexar' }).click();
    const chip = page.getByRole('list', { name: 'Anexos deste feedback' }).getByRole('listitem');
    await chip.getByText(/^Áudio 0:0\d$/).waitFor();
    assert.equal(await page.getByRole('status').count(), 0);
    const state = await snapshot(page);
    assert.equal(state.attachments.length, 1);
    assert.deepEqual({ kind: state.attachments[0].kind, type: state.attachments[0].type, size: state.attachments[0].size }, { kind: 'audio', type: 'audio/webm', size: 8 });
    assert.match(state.attachments[0].name, /^audio-feedback-\d{8}-\d{6}\.webm$/);
    assert.deepEqual(await page.evaluate(() => ({ microphone: window.h.micRequests, listeners: window.h.recognitions.length, stopped: window.h.recognitions[0].stopped, tracks: window.h.tracksStopped })),
      { microphone: 1, listeners: 1, stopped: true, tracks: 1 }, 'the microphone and the dictation are released');
    // The recorded audio can be heard before registering, and taken off.
    await chip.getByRole('button', { name: 'Ouvir o áudio gravado' }).waitFor();
    assert.match(await chip.locator('audio').getAttribute('src'), /^blob:/);
    await save(page).click();
    assert.deepEqual(await page.evaluate(() => window.h.saves[0].value), 'Ligação feita. cliente quer visitar no sábado');
    await page.getByRole('button', { name: 'Tirar o áudio' }).click();
    assert.equal((await snapshot(page)).attachments.length, 0);
  } finally { await page.close(); }
});

test('a discarded recording attaches nothing, a refused microphone is explained, and a browser that cannot dictate still records', async () => {
  const page = await open({ dictationRefused: true });
  try {
    await page.getByRole('button', { name: 'Gravar áudio' }).click();
    await page.getByRole('status').getByText('Este navegador não conseguiu transcrever agora. O áudio vai anexado mesmo assim.').waitFor();
    await page.getByRole('button', { name: 'Descartar' }).click();
    assert.equal(await page.getByRole('status').count(), 0);
    assert.equal((await snapshot(page)).attachments.length, 0);
    assert.equal(await save(page).isDisabled(), true);
    await page.evaluate(() => { window.h.denyMicrophone = true; });
    await page.getByRole('button', { name: 'Gravar áudio' }).click();
    await page.waitForFunction(() => window.h.toasts.length === 1);
    assert.equal(await page.evaluate(() => window.h.toasts[0].message), 'Não foi possível usar o microfone. Permita o microfone para este site no navegador e tente de novo.');
    assert.equal(await page.getByRole('status').count(), 0);
  } finally { await page.close(); }
  const silent = await open({}, { dictation: false });
  try {
    await silent.getByRole('button', { name: 'Gravar áudio' }).click();
    await silent.getByRole('status').getByText('O áudio vai anexado ao feedback.').waitFor();
    await silent.getByRole('button', { name: 'Parar e anexar' }).click();
    await silent.getByRole('list', { name: 'Anexos deste feedback' }).getByText(/^Áudio/).waitFor();
    assert.equal(await field(silent).inputValue(), '');
  } finally { await silent.close(); }
  // Without a way to record, the button does not exist: nothing on the screen is for show.
  const deaf = await open({}, { recorder: false });
  try {
    await deaf.getByRole('button', { name: 'Anexar imagem' }).waitFor();
    assert.equal(await deaf.getByRole('button', { name: 'Gravar áudio' }).count(), 0);
  } finally { await deaf.close(); }
});

test('on a phone the tools show their names and the recording leaves the dictation to the keyboard', async () => {
  const page = await open({ mobile: true });
  try {
    assert.deepEqual(await page.getByRole('group', { name: 'Incluir no feedback' }).getByRole('button').allTextContents(), ['Mencionar', 'Imagem', 'Áudio']);
    await page.getByRole('button', { name: 'Gravar áudio' }).click();
    await page.getByRole('status').getByText('O áudio vai anexado ao feedback.').waitFor();
    assert.equal(await page.evaluate(() => window.h.recognitions.length), 0, 'two listeners on one microphone are not started on a phone');
    await page.getByRole('button', { name: 'Parar e anexar' }).click();
    await page.getByRole('list', { name: 'Anexos deste feedback' }).getByText(/^Áudio/).waitFor();
  } finally { await page.close(); }
});

test('while the feedback is being sent or the person cannot write, the tools wait and the button says what is happening', async () => {
  const page = await open({ value: 'Texto pronto' });
  try {
    await page.locator('input[type="file"]').setInputFiles([png('planta.png')]);
    await page.evaluate(() => { window.h.pending = true; window.h.uploading = true; window.h.rerender(); });
    await page.getByRole('button', { name: 'Enviando anexos…' }).waitFor();
    for (const name of ['Mencionar alguém', 'Anexar imagem', 'Gravar áudio', 'Tirar planta.png', 'Enviando anexos…']) {
      assert.equal(await page.getByRole('button', { name }).isDisabled(), true, name);
    }
    await page.evaluate(() => { window.h.uploading = false; window.h.rerender(); });
    await page.getByRole('button', { name: 'Registrando…' }).waitFor();
    await page.evaluate(() => { window.h.pending = false; window.h.canProgress = false; window.h.rerender(); });
    assert.equal(await field(page).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Gravar áudio' }).isDisabled(), true);
    assert.equal(await save(page).isDisabled(), true);
  } finally { await page.close(); }
});

const actor = { id: '44444444-4444-4444-8444-444444444444', name: 'Ana Gestora' };
const at = minute => `2026-12-15T15:${String(minute).padStart(2, '0')}:00Z`;
const historyEvents = [
  { id: 'doc-1', type: 'note', label: 'Documento anexado: planta.png', content: 'Documento anexado: planta.png', timestamp: at(1), actor, source: 'activity', metadata: { attachment_id: 'a1', file_name: 'planta.png', file_type: 'image' } },
  { id: 'doc-2', type: 'note', label: 'Documento anexado: audio-feedback.webm', content: 'Documento anexado: audio-feedback.webm', timestamp: at(1), actor, source: 'activity', metadata: { attachment_id: 'a2', file_name: 'audio-feedback.webm', file_type: 'audio' } },
  { id: 'feedback-1', type: 'note', label: 'Anotação', content: 'Cliente quer a planta. @Bruno Corretor pode enviar?', timestamp: at(2), actor, source: 'activity',
    metadata: { kind: 'feedback', feedback_kind: 'note', attachments: [{ id: 'a1', file_name: 'planta.png', file_type: 'image' }, { id: 'a2', file_name: 'audio-feedback.webm', file_type: 'audio' }], mentions: [{ user_id: team[0].id, name: 'Bruno Corretor' }] } },
  { id: 'doc-3', type: 'note', label: 'Documento anexado: contrato.pdf', content: 'Documento anexado: contrato.pdf', timestamp: at(3), actor, source: 'activity', metadata: { attachment_id: 'a3', file_name: 'contrato.pdf', file_type: 'document' } },
  { id: 'doc-4', type: 'note', label: 'Documento anexado: voz.webm', content: 'Documento anexado: voz.webm', timestamp: at(4), actor, source: 'activity', metadata: { attachment_id: 'a4', file_name: 'voz.webm', file_type: 'audio' } },
  { id: 'feedback-2', type: 'note', label: 'Anotação', content: 'Áudio gravado', timestamp: at(5), actor, source: 'activity',
    metadata: { kind: 'feedback', feedback_kind: 'note', content_generated: true, attachments: [{ id: 'a4', file_name: 'voz.webm', file_type: 'audio' }] } },
];

test('the history shows a feedback with its mention and its files once, and opens each file only when asked', async () => {
  const page = await open({ mode: 'history', events: historyEvents, access: { a1: { url: 'https://files.example.test/planta.png' }, a2: { error: true, retryUrl: 'https://files.example.test/audio.webm' }, a4: { fetching: true } } });
  try {
    await page.getByText('Cliente quer a planta.').waitFor();
    const rows = await page.locator('[data-tour="lead-detail-history"] section > div > ul > li').evaluateAll(items => items.map(item => item.querySelector('p')?.textContent));
    // The two files of the first feedback and the audio of the second are not listed again as documents.
    assert.deepEqual(rows, ['Anotação', 'Documento anexado: contrato.pdf', 'Anotação']);
    assert.deepEqual(await page.locator('[data-feedback-mention]').allTextContents(), ['@Bruno Corretor']);
    assert.equal(await page.locator('p', { hasText: /^Áudio gravado$/ }).count(), 0, 'a text written by the CRM is not shown as if the person had typed it');
    const files = page.getByRole('list', { name: 'Anexos do feedback' });
    assert.deepEqual(await files.first().getByRole('listitem').evaluateAll(items => items.map(item => [item.dataset.feedbackHistoryAttachment, item.querySelector('span[title]').textContent])),
      [['image', 'planta.png'], ['audio', 'Áudio gravado']]);
    assert.deepEqual(await page.evaluate(() => window.h.opened), [], 'no address is asked for before someone opens a file');
    await page.getByRole('button', { name: 'Ver imagem planta.png' }).click();
    assert.equal(await page.getByRole('img', { name: 'Imagem anexada ao feedback: planta.png' }).getAttribute('src'), 'https://files.example.test/planta.png');
    assert.equal(await page.getByRole('link', { name: 'Abrir em outra aba' }).getAttribute('href'), 'https://files.example.test/planta.png');
    // A file that cannot be opened says so and can be tried again.
    await page.getByRole('button', { name: 'Ouvir áudio audio-feedback.webm' }).click();
    await page.getByRole('alert').filter({ hasText: 'Não foi possível abrir este anexo agora. Ele continua nos Arquivos do lead.' }).waitFor();
    await page.getByRole('button', { name: 'Ouvir áudio audio-feedback.webm' }).click();
    assert.equal(await page.locator('audio').getAttribute('src'), 'https://files.example.test/audio.webm');
    assert.equal(await page.getByRole('alert').count(), 0);
    await page.getByRole('button', { name: 'Ouvir áudio voz.webm' }).click();
    assert.equal(await page.getByRole('button', { name: 'Ouvir áudio voz.webm' }).textContent(), 'Abrindo…');
    assert.deepEqual(await page.evaluate(() => [window.h.opened, window.h.accessRetries]), [['a1', 'a2', 'a4'], 1]);
  } finally { await page.close(); }
});
