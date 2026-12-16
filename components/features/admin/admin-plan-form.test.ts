import assert from 'node:assert/strict'
import test from 'node:test'

import { ORGANIZATION_ONLY_MODULE_KEYS, SYSTEM_MODULES, isOrganizationOnlyModule } from '@/config/constants'
import { PLAN_MODULES, modulesAfterPlanChange, normalizePlanModules } from './admin-plan-form'

test('a liberação de IA da movimentação é dada organização por organização e nunca vem de um plano', () => {
  assert.equal(SYSTEM_MODULES.some((module) => module.key === 'stage_movement_ai'), true)
  assert.equal(isOrganizationOnlyModule('stage_movement_ai'), true)
  assert.equal(isOrganizationOnlyModule('ai_agent'), false)
  // The plan form does not offer it, and a plan that somehow lists it does not carry it.
  assert.equal(PLAN_MODULES.some((module) => module.key === 'stage_movement_ai'), false)
  assert.equal(PLAN_MODULES.length, SYSTEM_MODULES.length - ORGANIZATION_ONLY_MODULE_KEYS.length)
  assert.deepEqual(normalizePlanModules(['crm', 'stage_movement_ai', 'unknown', 'automations']), ['crm', 'automations'])
})

test('trocar o plano da organização mantém a liberação que é só dela', () => {
  assert.deepEqual(
    modulesAfterPlanChange(['crm', 'whatsapp'], ['crm', 'automations', 'ai_agent', 'stage_movement_ai']),
    ['crm', 'whatsapp', 'stage_movement_ai'],
  )
  assert.deepEqual(modulesAfterPlanChange(['crm', 'whatsapp'], ['crm', 'automations']), ['crm', 'whatsapp'])
  // A plan without modules leaves the organization as it is.
  assert.deepEqual(modulesAfterPlanChange([], ['crm', 'stage_movement_ai']), ['crm', 'stage_movement_ai'])
})

test('o bolsão sem responsável também é liberado organização por organização', () => {
  assert.equal(SYSTEM_MODULES.find((module) => module.key === 'lead_pool')?.label, 'Bolsão sem responsável')
  assert.equal(isOrganizationOnlyModule('lead_pool'), true)
  assert.equal(PLAN_MODULES.some((module) => module.key === 'lead_pool'), false)
  assert.deepEqual(normalizePlanModules(['crm', 'lead_pool']), ['crm'])
  // Changing the plan keeps both releases of the organization.
  assert.deepEqual(
    modulesAfterPlanChange(['crm'], ['crm', 'whatsapp', 'lead_pool', 'stage_movement_ai']),
    ['crm', 'lead_pool', 'stage_movement_ai'],
  )
})
