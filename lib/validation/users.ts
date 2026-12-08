import { nullableString } from "@/lib/validation/shared-schema-values";

import { z } from 'zod'
import { apiEnvelopeSchema, nonNegativeIntegerSchema, timestampSchema, uuidSchema } from './common'

export const userRoleSchema = z.enum(['super_admin', 'admin', 'manager', 'user'])

export const MAX_ORGANIZATION_INVITATIONS_PER_BATCH = 10

export const organizationInvitationRoleSchema = z.enum(['admin', 'manager', 'user'])

export const organizationInvitationInputSchema = z.object({
  email: z.string().trim().min(1, 'Informe o e-mail').email('Informe um e-mail válido').max(254),
  role: organizationInvitationRoleSchema,
}).strict()

export const organizationInvitationRoleInputSchema = z.object({
  role: organizationInvitationRoleSchema,
}).strict()

export const organizationInvitationBatchSchema = z
  .array(organizationInvitationInputSchema)
  .min(1, 'Adicione ao menos um convite')
  .max(
    MAX_ORGANIZATION_INVITATIONS_PER_BATCH,
    `Envie no máximo ${MAX_ORGANIZATION_INVITATIONS_PER_BATCH} convites por vez`,
  )
  .superRefine((invitations, context) => {
    const seenEmails = new Set<string>()

    invitations.forEach((invitation, index) => {
      const normalizedEmail = invitation.email.toLowerCase()
      if (seenEmails.has(normalizedEmail)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, 'email'],
          message: 'Este e-mail está repetido na lista',
        })
        return
      }

      seenEmails.add(normalizedEmail)
    })
  })

export const updateUserInputSchema = z.object({
  id: uuidSchema,
  role: z.enum(['admin', 'manager', 'user']).optional(),
  is_active: z.boolean().optional(),
}).strict().refine(
  (input) => input.role !== undefined || input.is_active !== undefined,
  'Informe ao menos uma alteracao',
)

export const deleteUserInputSchema = z.object({
  userId: uuidSchema,
  transferLeadsToUserId: uuidSchema.nullish(),
  transferPropertiesToUserId: uuidSchema.nullish(),
}).strict()

export const apiUserSchema = z.object({
  id: uuidSchema,
  organization_id: uuidSchema.nullable(),
  home_organization_id: uuidSchema.nullable().optional(),
  name: z.string().min(1),
  email: z.string().email(),
  role: z.string().min(1),
  avatar_url: z.string().nullable(),
  is_active: z.boolean(),
  whatsapp: z.string().nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
}).passthrough()

export const apiUserOrganizationSchema = z.object({
  organization_id: uuidSchema,
  organization_name: z.string().min(1),
  organization_logo: z.string().nullable(),
  member_role: z.string().min(1),
  is_active: z.boolean(),
  joined_at: timestampSchema,
  last_accessed_at: timestampSchema.nullable(),
}).passthrough()

export const apiUserListResponseSchema = apiEnvelopeSchema(z.array(apiUserSchema))
export const apiOrganizationUserOptionsResponseSchema = apiEnvelopeSchema(z.array(
  apiUserSchema.pick({ id: true, name: true, avatar_url: true, role: true, is_active: true }).strip(),
))
export const MAX_IMPORT_ASSIGNEE_EMAILS = 100
export const importAssigneeEmailSchema = z.string().trim().toLowerCase().max(254).email()
export const resolveImportAssigneesInputSchema = z.object({
  emails: z.array(importAssigneeEmailSchema).min(1).max(MAX_IMPORT_ASSIGNEE_EMAILS),
}).strict()
export const apiResolveImportAssigneesResponseSchema = apiEnvelopeSchema(z.array(uuidSchema.nullable()))
export const apiUserOrganizationListResponseSchema = apiEnvelopeSchema(z.array(apiUserOrganizationSchema))

export const apiUpdateUserResponseSchema = z.object({
  success: z.boolean(),
  user: apiUserSchema,
}).passthrough()

export const apiDeleteUserImpactSchema = z.object({
  leads: nonNegativeIntegerSchema,
  properties: nonNegativeIntegerSchema,
  whatsapp_sessions: nonNegativeIntegerSchema,
  teams: nonNegativeIntegerSchema,
  custom_roles: nonNegativeIntegerSchema,
  permission_overrides: nonNegativeIntegerSchema,
  round_robin_entries: nonNegativeIntegerSchema,
}).passthrough()

export const apiDeleteUserImpactResponseSchema = apiEnvelopeSchema(apiDeleteUserImpactSchema)
export const apiDeleteUserResponseSchema = z.object({
  success: z.boolean(),
  impact: apiDeleteUserImpactSchema,
}).passthrough()


const userSummarySchema = z
  .object({
    id: uuidSchema,
    name: nullableString,
    avatar_url: nullableString,
  })
  .passthrough();
export const apiUserSummaryListResponseSchema = apiEnvelopeSchema(
  z.array(userSummarySchema),
);
