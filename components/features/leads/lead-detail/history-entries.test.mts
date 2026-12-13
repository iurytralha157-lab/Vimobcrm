import assert from 'node:assert/strict';
import test from 'node:test';

const source = './history-entries.ts';
const { buildHistoryEntries } = await import(source) as typeof import('./history-entries');

const at = (seconds: number) => new Date(Date.UTC(2026, 10, 18, 15, 52, seconds)).toISOString();
const actor = { id: 'user-1', name: 'André' };
let sequence = 0;
const event = (label: string, overrides: Record<string, unknown> = {}) => ({
  id: `event-${sequence += 1}`, type: 'stage_changed', label, timestamp: at(0), actor, source: 'activity', ...overrides,
}) as Parameters<typeof buildHistoryEntries>[0][number];

test('uma ação do mesmo autor no mesmo momento vira um registro só', () => {
  const entries = buildHistoryEntries([
    event('Movido: Base → Contactados', { content: 'Lead "X" movido de etapa' }),
    event('Movido: Contactados → Qualificados', { content: 'Lead "X" movido de etapa', timestamp: at(2) }),
    event('Tag "Quente" adicionada', { type: 'tag_added', timestamp: at(3) }),
    event('Tag "Investidor" adicionada', { type: 'tag_added', timestamp: at(3) }),
    event('Status: Aberto → Ganho', { type: 'status_changed', content: 'Lead "X" marcado como GANHO', timestamp: at(4) }),
    event('Status: Aberto → Ganho', { type: 'status_changed', content: 'Status: open → won', timestamp: at(4) }),
  ]);
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0].lines.map((line) => [line.label, line.detail]), [
    ['Movido: Base → Qualificados', 'Passou por Contactados'],
    ['Tags adicionadas: Quente, Investidor', undefined],
    ['Status: Aberto → Ganho', undefined],
  ]);
});

test('autor diferente, mais de um minuto depois ou anotação ficam em registros separados', () => {
  const entries = buildHistoryEntries([
    event('Movido: Base → Contactados'),
    event('Movido: Contactados → Base', { timestamp: at(30), actor: { id: 'user-2', name: 'Bia' } }),
    event('Nota adicionada', { type: 'note', content: 'Ligar amanhã', timestamp: at(31), actor: { id: 'user-2', name: 'Bia' } }),
    event('Tag "Quente" adicionada', { type: 'tag_added', timestamp: at(32), actor: { id: 'user-2', name: 'Bia' } }),
    event('Tag "Frio" adicionada', { type: 'tag_added', timestamp: at(32 + 61 + 60), actor: { id: 'user-2', name: 'Bia' } }),
  ]);
  assert.deepEqual(entries.map((entry) => entry.lines.map((line) => line.label)), [
    ['Movido: Base → Contactados'],
    ['Movido: Contactados → Base'],
    ['Nota adicionada'],
    ['Tag "Quente" adicionada'],
    ['Tag "Frio" adicionada'],
  ]);
  assert.equal(entries[2].lines[0].detail, 'Ligar amanhã');
});

test('movimentos que não se encadeiam continuam em linhas próprias', () => {
  const [entry] = buildHistoryEntries([
    event('Movido: Base → Contactados'),
    event('Movido: Qualificados → Proposta', { timestamp: at(1) }),
  ]);
  assert.deepEqual(entry.lines.map((line) => line.label), ['Movido: Base → Contactados', 'Movido: Qualificados → Proposta']);
});
