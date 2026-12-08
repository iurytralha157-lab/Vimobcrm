import { z } from 'zod'

import { vimobAPIRequest } from './vimob-client'

const leadTransferOptionsSchema = z.object({
  data: z.object({
    queues: z.array(z.object({ id: z.string().uuid(), name: z.string() })),
    memberships: z.array(z.object({ user_id: z.string().uuid(), team_id: z.string().uuid() })),
  }),
})

export type LeadTransferOptions = z.infer<typeof leadTransferOptionsSchema>['data']

/** Active queues (names only) and team memberships, for anyone who can operate leads. */
export async function getLeadTransferOptions(organizationId: string, signal?: AbortSignal): Promise<LeadTransferOptions> {
  const response = await vimobAPIRequest<unknown>('/v1/leads/transfer-options', { organizationId, signal })
  return leadTransferOptionsSchema.parse(response).data
}
