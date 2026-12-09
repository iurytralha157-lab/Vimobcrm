import assert from 'node:assert/strict';
import { test } from 'node:test';

const source = './use-controlled-text.ts';
const { reconcileControlledText, startControlledText, typeControlledText } = await import(source) as typeof import('./use-controlled-text');

test('keeps what was typed while the store is late, and ignores its stale echoes', () => {
  let state = startControlledText('');
  state = typeControlledText(state, 'a');
  state = typeControlledText(state, 'ab');
  assert.equal(reconcileControlledText(state, '').text, 'ab');
  state = reconcileControlledText(state, 'a');
  assert.equal(state.text, 'ab', 'a stale echo must not undo newer typing');
  state = reconcileControlledText(state, 'ab');
  assert.deepEqual(state, { text: 'ab', source: 'ab', pending: [] });
});

test('takes a change the store makes by itself, such as clearing after a save', () => {
  let state = reconcileControlledText(typeControlledText(startControlledText(''), 'feito'), 'feito');
  state = reconcileControlledText(state, '');
  assert.equal(state.text, '');
  assert.equal(reconcileControlledText(state, 'outro lead').text, 'outro lead');
});

test('typing and erasing back to the stored text leaves no echo waiting', () => {
  let state = typeControlledText(typeControlledText(startControlledText(''), 'a'), '');
  state = reconcileControlledText(state, '');
  assert.deepEqual(state.pending, []);
  assert.equal(reconcileControlledText(state, 'a').text, 'a', 'a later store change equal to an old keystroke is still taken');
});

test('an unchanged store returns the same state, so rendering does not loop', () => {
  const state = startControlledText('igual');
  assert.equal(reconcileControlledText(state, 'igual'), state);
});
