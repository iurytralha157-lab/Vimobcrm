import { z } from 'zod'

import { vimobAPIRequest } from './vimob-client'

const definitionSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  type: z.enum(['text', 'number', 'currency', 'date', 'phone']).catch('text'),
  position: z.number(),
})
const definitionsSchema = z.object({ data: z.array(definitionSchema) })
const valuesSchema = z.object({ data: z.object({ values: z.record(z.string(), z.string()) }) })

export type LeadCustomFieldDefinition = z.infer<typeof definitionSchema>
export type LeadCustomFieldValues = Record<string, string>

/** The custom lead fields this organization uses (empty for most real estate accounts). */
export async function listLeadCustomFieldDefinitions(organizationId: string, signal?: AbortSignal): Promise<LeadCustomFieldDefinition[]> {
  const response = await vimobAPIRequest<unknown>('/v1/lead-custom-fields', { organizationId, signal })
  return definitionsSchema.parse(response).data
}

export async function getLeadCustomFieldValues(organizationId: string, leadId: string, signal?: AbortSignal): Promise<LeadCustomFieldValues> {
  const response = await vimobAPIRequest<unknown>(`/v1/leads/${encodeURIComponent(leadId)}/custom-fields`, { organizationId, signal })
  return valuesSchema.parse(response).data.values
}

/** Merges the sent keys: an empty text clears the field, keys left out keep their value. */
export async function saveLeadCustomFieldValues(organizationId: string, leadId: string, values: LeadCustomFieldValues): Promise<LeadCustomFieldValues> {
  const response = await vimobAPIRequest<unknown>(`/v1/leads/${encodeURIComponent(leadId)}/custom-fields`, {
    method: 'PUT', organizationId, body: { values },
  })
  return valuesSchema.parse(response).data.values
}
