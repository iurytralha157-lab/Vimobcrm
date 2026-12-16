import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

// Runs the real AppLayout, organization selection and notification-tap bridge
// against a synthetic session and router. It covers what a tap on a
// notification must do: open the destination in the organization that sent it,
// without the organization selector and without ending on the home page.
const require = createRequire(import.meta.url);
const { webpack } = require('next/dist/compiled/webpack/webpack.js');
const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ORG_A = '33333333-3333-4333-8333-333333333333';
const ORG_B = '55555555-5555-4555-8555-555555555555';
const ORG_C = '77777777-7777-4777-8777-777777777777';
const LEAD = '11111111-1111-4111-8111-111111111111';
const NOTICE = '44444444-4444-4444-8444-444444444444';
const DESTINATION = `/crm/pipelines?lead=${LEAD}`;
const LINK = `${DESTINATION}&organization=${ORG_B}&notification=${NOTICE}`;
let directory, browser, bundle;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'vimob-notification-destination-'));
  const file = (name) => join(directory, name);
  await writeFile(file('loader.cjs'), `const ts=require(${JSON.stringify(require.resolve('typescript'))});module.exports=s=>ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText;`);
  await writeFile(file('store.js'), `
    import {useSyncExternalStore} from 'react';
    const listeners=new Set();let version=0;
    export const notify=()=>{version++;listeners.forEach(listener=>listener())};
    export const useVersion=()=>useSyncExternalStore(listener=>{listeners.add(listener);return()=>listeners.delete(listener)},()=>version);
  `);
  await writeFile(file('auth.js'), `import {useVersion} from './store.js';export const useAuth=()=>{useVersion();return window.h.auth};`);
  await writeFile(file('navigation.js'), `
    import {useMemo} from 'react';import {useVersion,notify} from './store.js';
    const go=(kind,path)=>{window.h.history.push([kind,path]);window.h.location=path;notify()};
    const router={push:path=>go('push',path),replace:path=>go('replace',path)};
    export const useRouter=()=>router;
    export const usePathname=()=>{useVersion();return window.h.location.split(/[?#]/)[0]};
    export const useSearchParams=()=>{useVersion();const query=(window.h.location.split('#')[0].split('?')[1])||'';return useMemo(()=>new URLSearchParams(query),[query])};
  `);
  await writeFile(file('stubs.js'), `
    import React from 'react';
    const Nothing=()=>null;
    export const AppSidebar=Nothing,MobileBottomNav=Nothing,FloatingChat=Nothing,FloatingChatButton=Nothing,OnlineUsersPanel=Nothing,
      WhatsAppRealtimeBus=Nothing,LeadRealtimeBus=Nothing,WebPushPrompt=Nothing,SetupGuideDialog=Nothing,SetupGuideTour=Nothing,
      AccessValidationNotice=Nothing,NoOrganizationEmptyState=()=>React.createElement('div',null,'Sem organização');
    export const AppHeader=()=>React.createElement('header',null,'Cabeçalho');
    export const VimobLoader=({label})=>React.createElement('div',{role:'status'},label);
    export const useIsMobile=()=>false,usePushNotifications=()=>{},usePhoneReminder=()=>{},useWhatsAppSound=()=>{},useAuditFeed=()=>{};
    export const useSystemSettings=()=>({data:null}),useOrganizationModules=()=>({isLoading:false}),useUserPermissions=()=>({isLoading:false});
    export const useTheme=()=>({resolvedTheme:'light'});
    export default function Image({alt}){return React.createElement('span',null,alt)}
    export const Avatar=({children})=>React.createElement('span',null,children),AvatarFallback=({children})=>React.createElement('span',null,children),AvatarImage=Nothing;
    export const toast={error:message=>window.h.toasts.push(message),success:()=>{}};
    export const notificationsAPI={markRead:id=>{window.h.read.push(id);return window.h.readFails?Promise.reject(new Error('offline')):Promise.resolve()}};
    export const isTenantContextForOrganization=(organizationId,context)=>Boolean(context&&context.organizationId===organizationId);
    export const getTenantEnabledModules=context=>context.modules||[];export const getTenantPermissions=context=>context.permissions||[];
    export const PushNotifications={addListener:async(event,callback)=>{const item={event,callback,removed:false};window.h.listeners.push(item);
      const waiting=window.h.retained.splice(0);waiting.forEach(data=>callback({actionId:'tap',notification:{data}}));
      return {remove:async()=>{item.removed=true}}}};
  `);
  await writeFile(file('entry.js'), `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
    import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
    import {AppLayout} from ${JSON.stringify(join(repository, 'components/shared/layout/AppLayout.tsx'))};
    import SelectOrganization from ${JSON.stringify(join(repository, 'components/features/auth/screens/SelectOrganizationScreen.tsx'))};
    import {NativeNotificationTapBridge} from ${JSON.stringify(join(repository, 'components/features/notifications/NativeNotificationTapBridge.tsx'))};
    import {clearPendingNotificationDestination,readPendingNotificationDestination} from ${JSON.stringify(join(repository, 'lib/pending-notification-destination.ts'))};
    import {usePathname} from './navigation.js';import {notify} from './store.js';
    const organizations=${JSON.stringify([ORG_A, ORG_B])}.map((id,index)=>({organization_id:id,organization_name:'Organização '+(index+1),member_role:'user',is_active:true,last_access_at:null}));
    window.h={location:'/inicio',history:[],toasts:[],read:[],readFails:false,listeners:[],retained:[],switches:[],switchFails:false,native:true,
      auth:null,pending:()=>readPendingNotificationDestination(window.h.auth.user?window.h.auth.user.id:null),
      session(active,options={}){const ready=Boolean(active);this.auth={
        user:options.signedOut?null:{id:'user-a'},profile:options.signedOut?null:{id:'user-a'},loading:false,authInitialized:true,
        organizationsLoaded:true,organizationsError:null,isInitializingOrg:false,isSuperAdmin:Boolean(options.superAdmin),impersonating:null,
        userOrganizations:organizations,refreshOrganizations:async()=>{},signOut:async()=>{},
        activeOrganization:ready?{status:'ready',organizationId:active}:{status:'missing',organizationId:null,reason:'selection'},
        organization:ready?{id:active}:null,
        tenantContext:ready?{organizationId:active,memberRole:'user',modules:['whatsapp'],permissions:active===${JSON.stringify(ORG_A)}?[]:['whatsapp_view']}:null,
        switchOrganization:async id=>{window.h.switches.push(id);window.h.auth={...window.h.auth,isInitializingOrg:true};notify();
          await new Promise(resolve=>setTimeout(resolve,15));
          if(window.h.switchFails){window.h.auth={...window.h.auth,isInitializingOrg:false};notify();throw new Error('switch failed')}
          window.h.session(id,options);notify()},
      };},
      tap(data){const live=this.listeners.filter(item=>!item.removed&&item.event==='pushNotificationActionPerformed');
        if(live.length===0){this.retained.push(data);return}live.forEach(item=>item.callback({actionId:'tap',notification:{data}}))},
      reset(){clearPendingNotificationDestination()},
    };
    window.Capacitor={isNativePlatform:()=>window.h.native};
    function Screen(){const pathname=usePathname();
      if(pathname==='/select-organization')return React.createElement(SelectOrganization);
      if(pathname==='/login')return React.createElement('div',null,'Tela de login');
      return React.createElement(AppLayout,{title:'Tela'},React.createElement('p',null,'Conteúdo de '+pathname+' em '+window.h.auth.activeOrganization.organizationId));}
    const client=new QueryClient({defaultOptions:{queries:{retry:false}}});const root=createRoot(document.getElementById('root'));
    window.h.mount=()=>flushSync(()=>root.render(React.createElement(QueryClientProvider,{client},React.createElement(NativeNotificationTapBridge),React.createElement(Screen))));
  `);
  const stubs = file('stubs.js');
  const alias = {
    '@/contexts/AuthContext': file('auth.js'), 'next/navigation': file('navigation.js'), 'next/image': stubs, 'next-themes': stubs, sonner: stubs,
    '@capacitor/push-notifications': stubs, '@/lib/api/notifications': stubs, '@/lib/access/tenant-navigation': stubs,
    '@/hooks/use-mobile': stubs, '@/hooks/use-push-notifications': stubs, '@/hooks/use-phone-reminder': stubs, '@/hooks/use-whatsapp-sound': stubs,
    '@/hooks/use-audit-feed': stubs, '@/hooks/use-system-settings': stubs, '@/hooks/use-organization-modules': stubs, '@/hooks/use-user-permissions': stubs,
    '@/components/features/chat/FloatingChat': stubs, '@/components/features/chat/FloatingChatButton': stubs, '@/components/features/presence': stubs,
    '@/contexts/WhatsAppRealtimeBus': stubs, '@/contexts/LeadRealtimeBus': stubs, '@/components/features/pwa/WebPushPrompt': stubs,
    '@/components/features/setup-guide': stubs, '@/components/shared/loading': stubs, '@/components/ui/avatar': stubs,
    [join(repository, 'components/shared/layout/AppSidebar')]: stubs, [join(repository, 'components/shared/layout/AppHeader')]: stubs,
    [join(repository, 'components/shared/layout/MobileBottomNav')]: stubs, [join(repository, 'components/shared/layout/AccessValidationNotice')]: stubs,
    [join(repository, 'components/features/auth/screens/NoOrganizationEmptyState')]: stubs,
    '@': repository,
  };
  await new Promise((resolveBuild, rejectBuild) => {
    const compiler = webpack({ mode: 'development', target: 'web', devtool: false, entry: file('entry.js'), output: { path: directory, filename: 'bundle.js' },
      resolve: { extensions: ['.ts', '.tsx', '.js'], modules: [join(repository, 'node_modules'), 'node_modules'], alias },
      module: { parser: { javascript: { dynamicImportMode: 'eager' } }, rules: [{ test: /\.tsx?$/, exclude: /node_modules/, use: file('loader.cjs') }] } });
    compiler.run((error, stats) => compiler.close(() => error ? rejectBuild(error) : stats.hasErrors() ? rejectBuild(new Error(stats.toString({ all: false, errors: true }))) : resolveBuild()));
  });
  bundle = await readFile(file('bundle.js'), 'utf8');
  browser = await chromium.launch({ headless: true });
}, { timeout: 120000 });

after(async () => {
  await browser?.close();
  if (directory) {
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + '\\') || resolve(directory).startsWith(resolve(tmpdir()) + '/'));
    assert.ok(basename(directory).startsWith('vimob-notification-destination-'));
    await rm(directory, { recursive: true, force: true });
  }
});

async function open(t, { location = '/inicio', active = ORG_A, options = {}, prepare } = {}) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.request().isNavigationRequest() ? route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }) : route.abort());
  await page.goto('https://crm.example.test');
  await page.addScriptTag({ content: bundle });
  await page.evaluate(({ location, active, options }) => { h.reset(); h.location = location; h.session(active, options); }, { location, active, options });
  if (prepare) await page.evaluate(prepare);
  await page.evaluate(() => h.mount());
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  return page;
}
const state = page => page.evaluate(() => ({ location: h.location, history: h.history, switches: h.switches, toasts: h.toasts, read: h.read, active: h.auth.activeOrganization.organizationId, pending: h.pending() }));
const visited = (snapshot, prefix) => snapshot.history.some(([, path]) => path.startsWith(prefix));
const tapData = { type: 'lead', lead_id: LEAD, target_url: DESTINATION, organization_id: ORG_B, notification_id: NOTICE };

test('a tap with the app open switches to the organization that sent the notice and opens the lead', async t => {
  const page = await open(t);
  await page.getByText(`Conteúdo de /inicio em ${ORG_A}`).waitFor();
  await page.evaluate(data => h.tap(data), tapData);
  await page.getByText(`Conteúdo de /crm/pipelines em ${ORG_B}`).waitFor();
  await page.waitForFunction(destination => h.location === destination, DESTINATION);
  const snapshot = await state(page);
  assert.deepEqual(snapshot.switches, [ORG_B]);
  assert.deepEqual(snapshot.read, [NOTICE]);
  assert.equal(visited(snapshot, '/select-organization'), false);
  assert.deepEqual(snapshot.toasts, []);
  assert.equal(snapshot.pending, null);
});

test('after the link is used, changing organization by hand on the same page is not undone', async t => {
  const page = await open(t);
  await page.evaluate(data => h.tap(data), tapData);
  await page.getByText(`Conteúdo de /crm/pipelines em ${ORG_B}`).waitFor();
  await page.waitForFunction(destination => h.location === destination, DESTINATION);
  await page.evaluate(organization => h.auth.switchOrganization(organization), ORG_A);
  await page.getByText(`Conteúdo de /crm/pipelines em ${ORG_A}`).waitFor();
  await page.waitForTimeout(150);
  assert.deepEqual((await state(page)).switches, [ORG_B, ORG_A]);
});

test('a link opened with no organization chosen yet opens its organization without asking', async t => {
  const page = await open(t, { location: LINK, active: null });
  await page.getByText(`Conteúdo de /crm/pipelines em ${ORG_B}`).waitFor();
  await page.waitForFunction(destination => h.location === destination, DESTINATION);
  const snapshot = await state(page);
  assert.deepEqual(snapshot.switches, [ORG_B]);
  assert.equal(visited(snapshot, '/select-organization'), false);
});

test('a tap that opened the app before the organization was chosen still arrives, through the selection screen', async t => {
  // The tap is waiting in the system when the app starts on its home address.
  const page = await open(t, { active: null, prepare: `h.retained.push(${JSON.stringify(tapData)})` });
  await page.getByText(`Conteúdo de /crm/pipelines em ${ORG_B}`).waitFor();
  await page.waitForFunction(destination => h.location === destination, DESTINATION);
  const snapshot = await state(page);
  assert.deepEqual(snapshot.switches, [ORG_B]);
  assert.deepEqual(snapshot.read, [NOTICE]);
  assert.equal(snapshot.history.some(([, path]) => path === '/inicio'), false, 'never ends on the home page');
  assert.equal(snapshot.pending, null);
});

test('a stale redirect to the selection screen returns to the tapped destination, not to the home page', async t => {
  const page = await open(t, { location: '/select-organization?redirectTo=%2Finicio', active: null, prepare: `h.retained.push(${JSON.stringify(tapData)})` });
  // The bridge pushes the destination; force the stale selection address back.
  await page.evaluate(() => { h.location = '/select-organization?redirectTo=%2Finicio'; h.history.push(['stale', h.location]); });
  await page.evaluate(() => h.mount());
  await page.getByText(`Conteúdo de /crm/pipelines em ${ORG_B}`).waitFor();
  const snapshot = await state(page);
  assert.equal(snapshot.active, ORG_B);
  assert.equal(snapshot.history.some(([kind, path]) => kind !== 'stale' && path === '/inicio'), false);
});

test('a tap while signed out goes to the destination address so sign-in can return to it, and is remembered', async t => {
  const page = await open(t, { location: '/login', active: null, options: { signedOut: true }, prepare: `h.retained.push(${JSON.stringify(tapData)})` });
  await page.waitForFunction(link => h.history.some(([kind, path]) => kind === 'push' && path === link), LINK);
  const pending = await page.evaluate(() => h.pending());
  assert.equal(pending.path, LINK);
  assert.equal(pending.userId, null);
});

test('a link to an organization the person left explains it and stays in the notification center', async t => {
  const page = await open(t, { location: `${DESTINATION}&organization=${ORG_C}` });
  await page.getByText(`Conteúdo de /notifications em ${ORG_A}`).waitFor();
  const snapshot = await state(page);
  assert.deepEqual(snapshot.switches, []);
  assert.deepEqual(snapshot.toasts, ['Você não faz mais parte da organização que enviou este aviso.']);
  assert.equal(visited(snapshot, '/inicio'), false);
});

test('when the organization cannot be opened the person is told and nothing loops', async t => {
  const page = await open(t, { location: LINK, prepare: 'h.switchFails=true' });
  await page.getByText(`Conteúdo de /notifications em ${ORG_A}`).waitFor();
  await page.waitForTimeout(150);
  const snapshot = await state(page);
  assert.deepEqual(snapshot.switches, [ORG_B]);
  assert.deepEqual(snapshot.toasts, ['Não foi possível abrir a organização deste aviso. Tente de novo.']);
  assert.equal(snapshot.location, '/notifications');
});

test('a notice of the organization already open is marked as read once and the link is cleaned', async t => {
  const page = await open(t, { location: `/agenda?event=e1&organization=${ORG_A}&notification=${NOTICE}`, prepare: 'h.readFails=true' });
  await page.getByText(`Conteúdo de /agenda em ${ORG_A}`).waitFor();
  await page.waitForFunction(() => h.location === '/agenda?event=e1');
  await page.waitForTimeout(100);
  const snapshot = await state(page);
  assert.deepEqual(snapshot.read, [NOTICE]);
  assert.deepEqual(snapshot.switches, []);
});

test('WhatsApp of another organization opens the conversation there; without permission here it stays in the center', async t => {
  const conversation = '22222222-2222-4222-8222-222222222222';
  const whatsapp = { type: 'whatsapp', lead_id: LEAD, conversation_id: conversation, target_url: `/crm/conversas?conversation=${conversation}&lead=${LEAD}` };
  const other = await open(t);
  await other.getByText(`Conteúdo de /inicio em ${ORG_A}`).waitFor();
  await other.evaluate(data => h.tap(data), { ...whatsapp, organization_id: ORG_B });
  await other.getByText(`Conteúdo de /crm/conversas em ${ORG_B}`).waitFor();

  const same = await open(t);
  await same.getByText(`Conteúdo de /inicio em ${ORG_A}`).waitFor();
  await same.evaluate(data => h.tap(data), { ...whatsapp, organization_id: ORG_A });
  await same.getByText(`Conteúdo de /notifications em ${ORG_A}`).waitFor();
});

test('in the browser (not the installed app) no tap listener is registered', async t => {
  const page = await open(t, { prepare: 'h.native=false' });
  await page.getByText(`Conteúdo de /inicio em ${ORG_A}`).waitFor();
  assert.equal(await page.evaluate(() => h.listeners.length), 0);
});
