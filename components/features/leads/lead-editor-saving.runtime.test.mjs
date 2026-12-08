import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { deferred, evaluateProduction, productionDeclaration, turn } from '../../../hooks/leads/lead-request-runtime-fixture.mjs';
import { createLeadImportScope } from '../../../lib/lead-import-scope.ts';
import { captureLeadRequestIntent } from '../../../lib/lead-request-intent.ts';
import { getGlobalSignOutSessionId } from '../../../lib/auth/global-sign-out.ts';
import { buildLeadEditFields, changedLeadFields, getLeadDraftKey, postCreateQualification, shouldInitializeLeadForm, uploadLeadFiles } from '../../../lib/lead-edit-session.ts';
import { isValidE164Phone } from '../../../lib/phone-utils.ts';
import { buildLeadFormData, isFormEmpty } from './lead-form/lead-form-data.ts';

const sourcePath = process.env.EDITOR_SOURCE || 'components/features/leads/CreateLeadDialog.tsx';
const ast = ts.createSourceFile(sourcePath, readFileSync(sourcePath, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'CreateLeadDialog');
assert.ok(component);
const sectionPath = join(dirname(sourcePath), 'lead-form', 'LeadFormSection.tsx');
const sections = productionDeclaration(sectionPath, node => ts.isVariableDeclaration(node) && node.name.getText() === 'LEAD_FORM_SECTIONS');
const LEAD_FORM_SECTIONS = evaluateProduction(`const ${sections}`, {}, 'LEAD_FORM_SECTIONS');
const declarations = new Map(component.body.statements.filter(ts.isVariableStatement).flatMap(statement =>
  statement.declarationList.declarations.filter(node => ts.isIdentifier(node.name)).map(node => [node.name.text, node])));
const elements = [];
const ownerByElement = new Map();
function visit(node, owner) {
  if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
    elements.push(node);
    ownerByElement.set(node, owner);
  }
  ts.forEachChild(node, child => visit(child, owner));
}
visit(component);
for (const owner of ['LeadContactFields', 'LeadProfileFields', 'LeadQualificationFields', 'LeadInterestFields', 'LeadManagementFields', 'LeadNotesFields']) {
  if (!elements.some(node => node.tagName.getText() === owner)) continue;
  const path = join(dirname(sourcePath), 'lead-form', `${owner}.tsx`);
  visit(ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), owner);
}
const attr = (node, name) => node.attributes.properties.find(property => property.name?.getText() === name);
const attrText = (node, name) => attr(node, name)?.initializer?.getText() || '';
function expression(node, name) {
  const attribute = attr(node, name); assert.ok(attribute, `${node.tagName.getText()}.${name}`);
  return attribute.initializer.expression?.getText() || attribute.initializer.getText();
}
const element = (tag, predicate = () => true) => { const found = elements.find(node => node.tagName.getText() === tag && predicate(node)); assert.ok(found, tag); return found; };
const mountOf = node => ownerByElement.get(node) ? element(ownerByElement.get(node)) : node;

// Resolve the real JSX callback or its named handler. Only external boundaries
// and React state setters are synthetic; declarations and edit helpers are real.
function fixture(edit, { withFile = false, holdUpload = false } = {}) {
  const scope = createLeadImportScope(), key = JSON.stringify(['org-a', 'actor-a', 'sid-a', edit ? 'lead-a' : null]); scope.activate(key);
  const initial = { ...Object.fromEntries(['email','feedback','message','cargo','empresa','profissao','renda_familiar','valor_interesse','gender','social_name','birth_date','cpf','rg','cnpj','corporate_name','trade_name','state_registration','lost_reason'].map(name => [name, ''])),
    name: 'Draft', phone: '+5511999990000', source: 'manual', person_type: 'individual', property_id: 'property-a', interest_property_ids: ['property-a'],
    tag_ids: ['tag-a'], assigned_user_id: 'actor-a', team_id: '', pipeline_id: 'pipeline-a', stage_id: 'stage-a', deal_status: 'open', conversation_id: '' };
  const file = { name: 'original.pdf', size: 42, lastModified: 1 }, property = { id: 'property-a', title: 'Synthetic property', preco: 1000 };
  const baseLead = { id: 'lead-a', organization_id: 'org-a', can_operate: true, updated_at: '2026-10-19T10:00:00.000001Z' };
  const state = { formData: structuredClone(initial), files: withFile ? [file] : [], picked: { organizationId: 'org-a', items: [property] },
    activeTab: edit ? 'interest' : 'management', openSections: [], sectionRequest: null, errors: { name: 'Previous' }, isSubmitting: false, recovery: null, reload: false };
  let response = deferred(); const upload = deferred(), requests = [], uploads = [], effects = [];
  const set = key => value => { state[key] = typeof value === 'function' ? value(state[key]) : value; };
  const dependencies = {
    draftSettledRef: { current: false }, saveTimerRef: { current: null }, submissionScope: scope, submissionScopeKey: key, submissionAttemptRef: { current: null }, submissionMountedRef: { current: true },
    accessBlocked: false, accessPending: false, editReadDenied: false, isEditMode: edit, editableLead: edit ? baseLead : null,
    sensitiveProfileError: false, isLoadingEditLead: false, persistedLead: baseLead,
    editBaseLeadRef: { current: baseLead }, editBaseFormRef: { current: { ...initial, name: 'Previous name' } },
    captureLeadRequestIntent, getGlobalSignOutSessionId, buildLeadEditFields, changedLeadFields, postCreateQualification, uploadLeadFiles,
    parseCurrencyInput: value => Number(value) || undefined, formatCurrencyInput: value => String(value),
    user: { id: 'actor-a' }, session: { access_token: `header.${Buffer.from(JSON.stringify({ sub: 'actor-a', session_id: 'sid-a' })).toString('base64url')}.synthetic` },
    activeOrganization: { organizationId: 'org-a' }, draftKey: edit ? null : 'synthetic-draft', canUploadAttachments: true, canViewProperties: true,
    MAX_PENDING_ATTACHMENTS: 10, MAX_ATTACHMENT_BYTES: 25 * 1024 * 1024,
    file, property, properties: [property], allAssignableUsers: [{ id: 'actor-b' }], teams: [{ id: 'team-b', members: [{ user_id: 'actor-b' }] }],
    pipelines: [{ id: 'pipeline-a', is_default: true }], defaultPipelineId: 'pipeline-a', defaultStageId: 'stage-a',
    getEmptyFormData: () => ({ ...initial, name: '' }), isFormEmpty: () => false,
    useCallback: callback => callback, setFormData: set('formData'), setPendingAttachments: set('files'), setPickedProperties: set('picked'),
    setErrors: set('errors'), setActiveTab: set('activeTab'), setIsSubmitting: set('isSubmitting'), setAttachmentRecovery: set('recovery'),
    setOpenSections: set('openSections'), setSectionRequest: set('sectionRequest'),
    setReloadEditOpen: set('reload'),
    setDraftRestored() {}, removeLeadDraft: () => effects.push('draft-removed'),
    validateBasicStep: () => true, validateProfileStep: () => true, validateManagementStep: () => true,
    createLead: { mutateAsync: async body => { requests.push({ mode: 'create', body }); return response.promise; } },
    updateLead: { mutateAsync: async body => { requests.push({ mode: 'edit', body }); return response.promise; } },
    leadAttachmentsAPI: { upload: async (...args) => { uploads.push(args); if (holdUpload) await upload.promise; } },
    onSaved: () => effects.push('saved'), onCreated: () => effects.push('created'), onOpenChange: open => effects.push(open ? 'opened' : 'closed'),
    requiresWonLeadFinancialReview: () => false, toast: Object.fromEntries(['success','warning','error'].map(name => [name, () => effects.push(name)])),
    localStorage: { setItem: () => effects.push('draft-stored') },
  };
  function evaluate(code, extra = {}, mount) {
    // Callback values deliberately capture the current render. Retained callbacks
    // must still consult submissionAttemptRef before React renders busy state.
    const bindings = { ...dependencies, ...state, pendingAttachments: state.files, attachmentRecovery: state.recovery,
      ...extra };
    const resolving = new Set();
    const resolveDependencies = text => {
      const parsed = ts.createSourceFile('callback.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      function walk(node) {
        if (ts.isIdentifier(node)) {
          const name = node.text, declaration = declarations.get(name);
          const prop = mount && attr(mount, name)?.initializer?.expression;
          const initializer = declaration?.initializer ?? prop;
          if (!Object.hasOwn(bindings, name) && initializer && !resolving.has(name)) {
            resolving.add(name);
            resolveDependencies(initializer.getText());
            bindings[name] = evaluateProduction(`const ${name} = ${initializer.getText()}`, bindings, name);
          }
        }
        ts.forEachChild(node, walk);
      }
      walk(parsed);
    };
    resolveDependencies(code); return evaluateProduction('const callback = ' + code, bindings, 'callback');
  }
  const handler = (name, extra) => { const declaration = declarations.get(name); assert.ok(declaration, name); return evaluate(declaration.initializer.getText(ast), extra); };
  const jsx = (tag, name, predicate, extra) => {
    const node = element(tag, predicate);
    return evaluate(expression(node, name), extra, mountOf(node));
  };
  return {
    state, requests, uploads, effects, dependencies, file, property, handler, jsx, evaluate,
    submit: () => handler('handleSubmit')({ preventDefault() {} }),
    resolve: () => { const lead = { ...baseLead, ...initial, name: requests.at(-1)?.body.name || initial.name, updated_at: '2026-10-19T10:01:00.000001Z' }; response.resolve(edit ? lead : { id: lead.id, lead, leadVisible: true }); },
    reject: () => response.reject(new Error('Synthetic rejected')), nextResponse: () => { response = deferred(); },
    allowUploads: () => upload.resolve(), retire: () => scope.activate(JSON.stringify(['org-b', 'actor-b', 'sid-b', 'lead-a'])),
  };
}

const mutations = [
  ['property selection', f => f.jsx('PropertyPickerDialog', 'onSelect'), { id: 'property-b', preco: 2000 }],
  ['property removal', f => f.jsx('button', 'onClick', node => attrText(node, 'aria-label').includes('property.'))],
  ['attachment selection', f => f.handler('handleAttachmentSelection'), [{ name: 'late.pdf', size: 1, lastModified: 2 }]],
  ['attachment removal', f => f.jsx('button', 'onClick', node => attrText(node, 'aria-label').includes('file.name'))],
  ['team selector', f => f.jsx('Select', 'onValueChange', node => attrText(node, 'value').includes('formData.team_id')), 'team-b'],
  ['pipeline selector', f => f.jsx('Select', 'onValueChange', node => attrText(node, 'value').includes('formData.pipeline_id')), 'pipeline-b'],
  ['assignee selector', f => f.jsx('Select', 'onValueChange', node => attrText(node, 'value').includes('formData.assigned_user_id')), 'actor-b'],
  ['status selector', f => f.jsx('Select', 'onValueChange', node => attrText(node, 'value').includes('formData.deal_status')), 'lost'],
  ['stage selector', f => f.jsx('Select', 'onValueChange', node => attrText(node, 'value').includes('formData.stage_id')), 'stage-b'],
  ['tag selection', f => f.jsx('TagSelector', 'onSelectTag'), 'tag-b'],
  ['tag removal', f => f.jsx('TagSelector', 'onRemoveTag'), 'tag-a'],
  ['draft discard', f => f.handler('discardDraft')],
  ['section navigation', f => f.handler('handleStepChange'), 'basic'],
  ['undo all edits', f => f.handler('handleUndoEdits')],
  ['reload confirmation', f => f.jsx('AlertDialogAction', 'onClick')],
  ['reload opening', f => f.jsx('Button', 'onClick', node => node.parent.getText(ast).includes('Recarregar dados atuais'))],
  ['footer cancel', f => f.jsx('Button', 'onClick', node => attrText(node, 'onClick').includes('handleOpenChange(false)'))],
  ['header close', f => f.jsx('button', 'onClick', node => attrText(node, 'aria-label').includes('Fechar'))],
];

for (const edit of [true, false]) {
  const mode = edit ? 'edit' : 'create';
  for (const [field, value] of Object.entries({ name: 'New draft', phone: '+5511888880000', email: 'new@example.invalid', feedback: 'New notes', cpf: '123', valor_interesse: '999', tag_ids: ['tag-b'], lost_reason: 'New reason' })) {
    test(`${mode}: retained updateField cannot change ${field} while saving`, async () => {
      const f = fixture(edit), update = f.handler('updateField'), pending = f.submit(); await turn();
      const before = structuredClone(f.state); update(field, value);
      assert.deepEqual(f.state, before); f.resolve(); await pending;
      assert.equal(f.requests.length, 1); assert.equal(f.requests[0].body.name, 'Draft'); assert.ok(f.effects.includes('closed'));
    });
  }
  for (const [name, capture, argument] of mutations) test(`${mode}: queued ${name} callback cannot mutate a submitted draft`, async () => {
    const f = fixture(edit, { withFile: true }), callback = capture(f), pending = f.submit(); await turn();
    const before = structuredClone(f.state), beforeEffects = [...f.effects];
    callback(argument);
    assert.deepEqual(f.state, before); assert.deepEqual(f.effects, beforeEffects); f.resolve(); await pending;
  });

  test(`${mode}: double submit from one render dispatches once`, async () => {
    const f = fixture(edit), submit = f.handler('handleSubmit'), event = { preventDefault() {} };
    const first = submit(event); await submit(event); assert.equal(f.requests.length, 1);
    f.resolve(); await first; assert.equal(f.state.isSubmitting, false);
  });

  test(`${mode}: valid edits made before submission are included in the saved snapshot`, async () => {
    const f = fixture(edit); f.handler('updateField')('name', 'Valid before save');
    const pending = f.submit(); assert.equal(f.requests[0].body.name, 'Valid before save'); f.resolve(); await pending;
    assert.ok(f.effects.includes('saved')); assert.ok(f.effects.includes('closed'));
  });

  test(`${mode}: form capture blocks mutations while busy but permits Tab, Escape and resumed editing`, async () => {
    const f = fixture(edit), callbacks = Object.fromEntries(['onPointerDownCapture','onClickCapture','onChangeCapture','onKeyDownCapture'].map(name => [name, f.jsx('form', name)]));
    const pending = f.submit(); await turn();
    for (const [name, type, key] of [['onPointerDownCapture','pointerdown'],['onClickCapture','click'],['onChangeCapture','change'],['onKeyDownCapture','keydown','a'],['onKeyDownCapture','keydown','Enter'],['onKeyDownCapture','keydown','Tab'],['onKeyDownCapture','keydown','Escape']]) {
      let prevented = 0, stopped = 0;
      callbacks[name]({ type, key, preventDefault: () => prevented++, stopPropagation: () => stopped++ });
      const allowed = key === 'Tab' || key === 'Escape'; assert.equal(prevented, allowed ? 0 : 1); assert.equal(stopped, allowed ? 0 : 1);
    }
    f.reject(); await pending; let blocked = false;
    callbacks.onClickCapture({ type: 'click', preventDefault: () => { blocked = true; }, stopPropagation() {} });
    assert.equal(blocked, false);
  });

  test(`${mode}: stale Enter handler cannot navigate during save`, async () => {
    const f = fixture(edit), keydown = f.handler('handleFormKeyDown', { activeTab: 'basic' }), pending = f.submit(); await turn();
    const tab = f.state.activeTab; let prevented = false;
    keydown({ key: 'Enter', defaultPrevented: false, preventDefault() { prevented = true; }, target: { tagName: 'INPUT', closest: () => null } });
    assert.equal(f.state.activeTab, tab); assert.equal(prevented, true); assert.equal(f.requests.length, 1); f.resolve(); await pending;
  });

  test(`${mode}: stale close handler cannot discard the in-flight form`, async () => {
    const f = fixture(edit), close = f.handler('handleOpenChange'), pending = f.submit(); await turn();
    close(false); assert.deepEqual(f.effects, []); f.resolve(); await pending;
  });

  test(`${mode}: rejection keeps valid draft and files, unlocks editing and permits retry`, async () => {
    const f = fixture(edit, { withFile: true }), before = structuredClone(f.state.formData), pending = f.submit(); await turn();
    f.reject(); await pending;
    assert.equal(f.state.isSubmitting, false); assert.equal(f.dependencies.submissionAttemptRef.current, null);
    assert.deepEqual(f.state.formData, before); assert.equal(f.state.files[0], f.file); assert.deepEqual(f.effects, []);
    f.handler('updateField')('name', 'Retry draft'); assert.equal(f.state.formData.name, 'Retry draft');
    f.nextResponse(); const retry = f.submit(); assert.equal(f.requests[1].body.name, 'Retry draft'); f.resolve(); await retry;
    assert.equal(f.requests.length, 2); assert.ok(f.effects.includes('closed'));
  });

  test(`${mode}: attachment upload holds the same lock until upload completion`, async () => {
    const f = fixture(edit, { withFile: true, holdUpload: true }), update = f.handler('updateField'), pending = f.submit(); f.resolve(); await turn();
    assert.equal(f.uploads.length, 1); assert.equal(f.state.isSubmitting, true); update('name', 'During upload');
    assert.equal(f.state.formData.name, 'Draft'); f.allowUploads(); await pending; assert.equal(f.state.isSubmitting, false);
  });

  test(`${mode}: retired session suppresses success effects; a created lead still drops its own stored draft`, async () => {
    const f = fixture(edit, { withFile: true }), before = structuredClone(f.state.formData), pending = f.submit(); await turn();
    f.retire(); f.resolve(); await pending;
    // The lead already exists on the server, so keeping its draft would offer the same lead again.
    assert.deepEqual(f.state.formData, before); assert.equal(f.state.files[0], f.file); assert.deepEqual(f.effects, edit ? [] : ['draft-removed']);
    assert.equal(f.state.isSubmitting, false); assert.equal(f.uploads.length, 0);
  });
}

test('the native form content is inside a disabled fieldset while saving', () => {
  const fieldset = element('fieldset');
  const f = fixture(true); assert.equal(f.evaluate(expression(fieldset, 'disabled'), { isSubmitting: true }), true);
  assert.equal(f.evaluate(expression(fieldset, 'disabled'), { isSubmitting: false }), false);
  const hasAncestor = (node, predicate) => {
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (predicate(parent)) return true;
    }
    return false;
  };
  const inFieldset = node => hasAncestor(node, parent => ts.isJsxElement(parent) && parent.openingElement === fieldset);
  const managementDeclaration = declarations.get('managementSection');
  const managementUses = [];
  function collectManagementUses(node) {
    if (ts.isIdentifier(node) && node.text === 'managementSection' && node !== managementDeclaration?.name) {
      managementUses.push(node);
    }
    ts.forEachChild(node, collectManagementUses);
  }
  collectManagementUses(component);
  const managementInFieldset = managementUses.length > 0 && managementUses.every(use =>
    hasAncestor(use, ts.isJsxExpression) && inFieldset(use));
  const nativeFields = elements.filter(node => ['Input', 'Textarea', 'InternationalPhoneInput'].includes(node.tagName.getText()));
  assert.ok(nativeFields.length > 0);
  for (const node of nativeFields) {
    const mount = mountOf(node);
    const covered = inFieldset(mount) || (managementInFieldset && hasAncestor(mount, parent => parent === managementDeclaration));
    assert.ok(covered, node.getText().slice(0, 90));
  }
});

test('create: optional sections open before contact is filled and only an explicit valid submit creates the lead', async () => {
  const f = fixture(false);
  f.state.formData = buildLeadFormData({
    currentUserProfileId: 'actor-a',
    defaultPipelineId: 'pipeline-a',
    defaultStageId: 'stage-a',
  });
  f.state.activeTab = 'basic';
  let openSections = [];
  let sectionRequest = null;
  const optionalNavigation = {
    LEAD_FORM_SECTIONS,
    setOpenSections: update => { openSections = typeof update === 'function' ? update(openSections) : update; },
    setSectionRequest: request => { sectionRequest = request; },
  };
  for (const id of ['profile', 'qualification', 'interest', 'notes']) {
    const shortcut = f.jsx('button', 'onClick', node => attrText(node, 'onClick').includes('handleStepChange(section.id)'), {
      ...optionalNavigation,
      section: { id },
    });
    shortcut();
    assert.equal(f.state.activeTab, id);
    assert.equal(sectionRequest.id, id);
    assert.ok(openSections.includes(id));
  }

  f.handler('updateField')('is_own_resource', false);
  f.handler('updateField')('feedback', 'Optional information');
  const qualificationSection = () => f.handler('sectionProps', {
    ...optionalNavigation, openSections, mobile: true, fieldIdPrefix: 'synthetic',
    leadFormSectionDomId: (prefix, id) => `${prefix}-section-${id}`, summaries: {},
  })('qualification');
  assert.equal(qualificationSection().collapsed, false);
  qualificationSection().onToggle();
  assert.equal(qualificationSection().collapsed, true);
  qualificationSection().onToggle();
  assert.equal(qualificationSection().collapsed, false);
  assert.equal(f.state.formData.is_own_resource, false);

  const submitButton = element('Button', node => attrText(node, 'data-tour').includes('lead-form-submit'));
  const submitDisabled = expression(submitButton, 'disabled');
  assert.equal(f.evaluate(submitDisabled, { isValidE164Phone }), false);
  assert.deepEqual(f.requests, []);

  const omitBasicErrors = productionDeclaration(sourcePath, node => ts.isFunctionDeclaration(node) && node.name?.text === 'omitBasicErrors');
  const submit = () => f.handler('handleSubmit', {
    validateBasicStep: f.handler('validateBasicStep', {
      ...optionalNavigation,
      omitBasicErrors: evaluateProduction(omitBasicErrors, {}, 'omitBasicErrors'),
      isValidE164Phone, fieldIdPrefix: 'synthetic',
    }),
  })({ preventDefault() {} });
  await submit();
  assert.equal(f.state.activeTab, 'basic');
  assert.equal(sectionRequest.fieldId, 'synthetic-lead-name');
  assert.ok(f.state.errors.name);
  assert.ok(f.state.errors.contact);
  assert.deepEqual(f.requests, []);

  f.handler('updateField')('name', 'Synthetic contact');
  f.handler('updateField')('phone', '+5511999990000');
  assert.equal(f.evaluate(submitDisabled, { isValidE164Phone }), false);
  assert.deepEqual(f.requests, []);

  const pending = submit();
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].body.is_own_resource, false);
  assert.equal(f.requests[0].body.feedback, 'Optional information');
  f.resolve();
  await pending;
  assert.ok(f.effects.includes('created'));
});

test('create: a draft with only optional data survives the initial empty render and effect replay', () => {
  const closed = fixture(false);
  const emptyForm = () => buildLeadFormData({ defaultPipelineId: 'pipeline-a', defaultStageId: 'stage-a' });
  const draftKey = getLeadDraftKey('actor-a', 'org-a', 'pipeline-a', 'stage-a');
  const storage = new Map();
  const localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  closed.state.formData = emptyForm();
  closed.state.activeTab = 'qualification';
  closed.handler('updateField')('procura_financiamento', false);
  closed.handler('handleOpenChange', { draftKey, isFormEmpty, localStorage })(false);
  const draft = JSON.parse(storage.get(draftKey));
  assert.equal(draft.formData.procura_financiamento, false);
  assert.equal(draft.formData.name, '');
  assert.equal(draft.activeTab, 'qualification');

  const reopened = fixture(false);
  reopened.state.formData = emptyForm();
  reopened.state.activeTab = 'basic';
  let hydratedFormIdentity = null;
  let draftRestored = false;
  let removedDrafts = 0;
  let openSections = [];
  const effects = component.body.statements.flatMap(statement => {
    const call = ts.isExpressionStatement(statement) && statement.expression;
    return call && ts.isCallExpression(call) && call.expression.getText() === 'useEffect' ? [call.arguments[0].getText()] : [];
  }).filter(code => /localStorage\.(?:getItem|setItem)/.test(code));
  assert.equal(effects.length, 2);
  const dependencies = {
    open: true, draftKey, isFormEmpty, localStorage, LEAD_FORM_SECTIONS, shouldInitializeLeadForm,
    setHydratedFormIdentity: identity => { hydratedFormIdentity = identity; },
    setDraftRestored: value => { draftRestored = value; },
    setOpenSections: sections => { openSections = sections; }, setSectionRequest() {},
    removeLeadDraft: key => { removedDrafts++; storage.delete(key); },
    initializedFormRef: { current: null }, saveTimerRef: { current: null }, draftSettledRef: { current: false },
    getEmptyFormData: emptyForm, leadSummary: null, contactPhone: '', contactName: '', conversationId: '',
  };
  const initialEffects = effects.map(code => reopened.evaluate(code, { ...dependencies, hydratedFormIdentity }));
  for (const effect of initialEffects) effect();
  for (const effect of initialEffects) effect();

  assert.ok(hydratedFormIdentity);
  assert.equal(removedDrafts, 0);
  assert.deepEqual(JSON.parse(storage.get(draftKey)), draft);
  assert.equal(draftRestored, true);
  assert.equal(reopened.state.formData.procura_financiamento, false);
  assert.equal(reopened.state.activeTab, 'qualification');
  assert.deepEqual(openSections, ['qualification']);
  assert.deepEqual(reopened.requests, []);
});

for (const tag of ['PropertyPickerDialog', 'TagSelector', 'LeadSourceSelect', 'Select']) test(`${tag} exposes a busy disabled state for portal controls`, () => {
  const f = fixture(false);
  const controls = elements.filter(node => node.tagName.getText() === tag);
  assert.ok(controls.length > 0);
  for (const node of controls) {
    assert.equal(f.evaluate(expression(node, 'disabled'), { isSubmitting: true }, mountOf(node)), true);
  }
});
