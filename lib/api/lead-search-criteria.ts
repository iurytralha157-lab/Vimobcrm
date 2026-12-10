import { z } from 'zod'

import { vimobAPIRequest } from './vimob-client'

const criteriaSchema = z.object({
  tipo: z.string().catch(''),
  cidade: z.string().catch(''),
  bairro: z.string().catch(''),
  valor_max: z.number().catch(0),
  quartos: z.number().catch(0),
  suites: z.number().catch(0),
  banheiros: z.number().catch(0),
  vagas: z.number().catch(0),
})
const responseSchema = z.object({ data: z.object({ criteria: criteriaSchema }) })

/** What the lead is looking for; also the filter of the stock suggestions in the card. */
export type LeadSearchCriteria = z.infer<typeof criteriaSchema>

export const EMPTY_LEAD_SEARCH_CRITERIA: LeadSearchCriteria = {
  tipo: '', cidade: '', bairro: '', valor_max: 0, quartos: 0, suites: 0, banheiros: 0, vagas: 0,
}

export function hasLeadSearchCriteria(criteria: LeadSearchCriteria) {
  return Boolean(criteria.tipo.trim() || criteria.cidade.trim() || criteria.bairro.trim() || criteria.valor_max
    || criteria.quartos || criteria.suites || criteria.banheiros || criteria.vagas)
}

export async function getLeadSearchCriteria(organizationId: string, leadId: string, signal?: AbortSignal): Promise<LeadSearchCriteria> {
  const response = await vimobAPIRequest<unknown>(`/v1/leads/${encodeURIComponent(leadId)}/search-criteria`, { organizationId, signal })
  return responseSchema.parse(response).data.criteria
}

/** Replaces the saved criteria of the lead. */
export async function saveLeadSearchCriteria(organizationId: string, leadId: string, criteria: LeadSearchCriteria): Promise<LeadSearchCriteria> {
  const response = await vimobAPIRequest<unknown>(`/v1/leads/${encodeURIComponent(leadId)}/search-criteria`, {
    method: 'PUT', organizationId, body: { criteria },
  })
  return responseSchema.parse(response).data.criteria
}
