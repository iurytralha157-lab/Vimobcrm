import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLabel } from './presentation';

test('the history tells the passage of a lead through the pool in plain words', () => {
  assert.equal(buildLabel('lead_pool_entered', { reason: 'no_available_members', round_robin_name: 'Santa Angela' }), 'Lead no bolsão: ninguém disponível em "Santa Angela"');
  assert.equal(buildLabel('lead_pool_entered', { reason: 'no_available_members' }), 'Lead no bolsão: ninguém disponível na fila');
  assert.equal(buildLabel('lead_pool_entered', { reason: 'no_matching_queue' }), 'Lead no bolsão: nenhuma fila atende este lead');
  assert.equal(buildLabel('lead_pool_claimed', { to_user_name: 'Bruno Corretor' }), 'Lead pego no bolsão por Bruno Corretor');
  assert.equal(buildLabel('lead_pool_claimed', {}), 'Lead pego no bolsão');
  assert.equal(buildLabel('lead_pool_assigned', { to_user_name: 'Bia Corretora', actor_name: 'Marta Admin' }), 'Lead do bolsão passado para Bia Corretora por Marta Admin');
  assert.equal(buildLabel('lead_pool_assigned', { to_user_name: 'Bia Corretora' }), 'Lead do bolsão passado para Bia Corretora');
  assert.equal(buildLabel('lead_pool_assigned', {}), 'Lead do bolsão passado para um responsável');
});
