import assert from 'node:assert/strict';
import test from 'node:test';

const source = './whatsapp-quick-reply-variables.ts';
const { buildQuickReplyVariables, hasQuickReplyVariables, resolveQuickReplyContent } = await import(source) as typeof import('./whatsapp-quick-reply-variables');

const variables = buildQuickReplyVariables({
  leadName: '  Maria Clara Souza ', leadPhone: '+55 61 99999-0000', leadEmail: '', showProperty: true, propertyName: 'Apto 302 - Asa Sul',
  userName: 'André', organizationName: 'Moni Imóveis',
  customFields: [{ key: 'placa', label: 'Placa', value: 'ABC-1D23' }, { key: 'nome', label: 'Nome duplicado', value: 'x' }, { key: 'modelo', label: 'Modelo', value: null }],
});

test('a mensagem salva sai preenchida com os dados do lead', () => {
  const { text, missing } = resolveQuickReplyContent('Olá {{primeiro_nome}}, aqui é {{ meu_nome }} da {{empresa}}. Sobre o {{imovel}} e a placa {{placa}}.', variables);
  assert.equal(text, 'Olá Maria, aqui é André da Moni Imóveis. Sobre o Apto 302 - Asa Sul e a placa ABC-1D23.');
  assert.deepEqual(missing, []);
});

test('campo sem dado continua escrito e é avisado uma vez', () => {
  const { text, missing } = resolveQuickReplyContent('E-mail {{email}} / {{email}} / {{modelo}} / {{desconhecido}}', variables);
  assert.equal(text, 'E-mail {{email}} / {{email}} / {{modelo}} / {{desconhecido}}');
  assert.deepEqual(missing, ['E-mail do lead', 'Modelo']);
});

test('nomes das automações também valem e campo personalizado não troca o padrão', () => {
  assert.equal(resolveQuickReplyContent('{{lead.name}} · {{LEAD.PHONE}} · {{nome}}', variables).text, 'Maria Clara Souza · +55 61 99999-0000 · Maria Clara Souza');
  assert.equal(variables.filter((variable) => variable.token === 'nome').length, 1);
});

test('conta sem o módulo de imóveis não oferece o campo e texto sem contexto não muda', () => {
  const plain = buildQuickReplyVariables({ leadName: 'Ana', showProperty: false });
  assert.equal(plain.some((variable) => variable.token === 'imovel'), false);
  assert.equal(resolveQuickReplyContent('Oi {{nome}}', []).text, 'Oi {{nome}}');
  assert.equal(hasQuickReplyVariables('Oi {{nome}}'), true);
  assert.equal(hasQuickReplyVariables('Oi { nome }'), false);
});
