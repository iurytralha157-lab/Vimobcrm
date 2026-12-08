import {
  apiDeleteUserImpactResponseSchema,
  apiDeleteUserResponseSchema,
  apiOrganizationUserOptionsResponseSchema,
  apiResolveImportAssigneesResponseSchema,
  apiUpdateUserResponseSchema,
  apiUserListResponseSchema,
  apiUserOrganizationListResponseSchema,
  deleteUserInputSchema,
  parseDomainInput,
  resolveImportAssigneesInputSchema,
  updateUserInputSchema,
  uuidSchema,
  validateDomainResponse,
} from '@/lib/validation';
import { vimobAPIRequest } from './vimob-client';

type Envelope<T> = {
  data: T;
};

export type User = {
  id: string;
  organization_id: string | null;
  home_organization_id?: string | null;
  name: string;
  email: string;
  role: 'super_admin' | 'admin' | 'manager' | 'user' | string;
  avatar_url: string | null;
  is_active: boolean;
  whatsapp: string | null;
  created_at: string;
  updated_at: string;
};

export type UpdateUserInput = Partial<Pick<User, 'role' | 'is_active'>> & {
  id: string;
};

export type OrganizationUserOption = Pick<User, 'id' | 'name' | 'avatar_url' | 'role' | 'is_active'>;

export type DeleteUserImpact = {
  leads: number;
  properties: number;
  whatsapp_sessions: number;
  teams: number;
  custom_roles: number;
  permission_overrides: number;
  round_robin_entries: number;
};

export type DeleteUserInput = {
  userId: string;
  transferLeadsToUserId?: string | null;
  transferPropertiesToUserId?: string | null;
};

export type DeleteUserResult = {
  success: boolean;
  impact: DeleteUserImpact;
};

export type UserOrganization = {
  organization_id: string;
  organization_name: string;
  organization_logo: string | null;
  member_role: string;
  is_active: boolean;
  joined_at: string;
  last_accessed_at: string | null;
};

export type OrganizationUsersScope = 'active' | 'management' | 'filters';
type OrganizationUsersResult<Scope extends OrganizationUsersScope> =
  Scope extends 'management' ? User[] : OrganizationUserOption[];

export const usersAPI = {
  async listUserOrganizations() {
    const response = await vimobAPIRequest<Envelope<UserOrganization[]>>('/v1/user-organizations');
    validateDomainResponse(apiUserOrganizationListResponseSchema, response, 'users.organizations');
    return response.data;
  },

  async listUsers<Scope extends OrganizationUsersScope = 'active'>(
    organizationId?: string | null,
    options?: { scope?: Scope },
  ): Promise<OrganizationUsersResult<Scope>> {
    const scope = options?.scope ?? 'active';
    const query = scope === 'active'
      ? ''
      : `?include_inactive=${scope === 'management' ? 'true' : 'filters'}`;
    const response = await vimobAPIRequest<unknown>(`/v1/users${query}`, {
      organizationId,
    });
    const parsed = scope === 'management'
      ? validateDomainResponse(apiUserListResponseSchema, response, 'users.management-list')
      : validateDomainResponse(apiOrganizationUserOptionsResponseSchema, response, 'users.options');
    return parsed.data as OrganizationUsersResult<Scope>;
  },

  async resolveImportAssignees(emails: string[], organizationId: string) {
    const body = parseDomainInput(resolveImportAssigneesInputSchema, { emails }, 'users.import-assignees');
    const response = await vimobAPIRequest<unknown>('/v1/users/import-assignees/resolve', {
      method: 'POST',
      body,
      organizationId,
    });
    const { data } = validateDomainResponse(apiResolveImportAssigneesResponseSchema, response, 'users.import-assignees');
    if (data.length !== body.emails.length) throw new Error('Resposta incompleta para responsáveis da importação.');
    return data;
  },

  async updateUser(input: UpdateUserInput, organizationId?: string | null) {
    const validated = parseDomainInput(updateUserInputSchema, input, 'users.update');
    const { id, ...updates } = validated;
    const response = await vimobAPIRequest<{ success: boolean; user: User }>(`/v1/users/${id}`, {
      method: 'PATCH',
      organizationId,
      body: { updates },
    });
    validateDomainResponse(apiUpdateUserResponseSchema, response, 'users.update');
    return response.user;
  },

  async getDeleteUserImpact(userId: string, organizationId?: string | null) {
    const validatedUserId = parseDomainInput(uuidSchema, userId, 'users.delete-impact');
    const response = await vimobAPIRequest<Envelope<DeleteUserImpact>>(`/v1/users/${validatedUserId}/delete-impact`, {
      organizationId,
    });
    validateDomainResponse(apiDeleteUserImpactResponseSchema, response, 'users.delete-impact');
    return response.data;
  },

  async deleteUser(input: DeleteUserInput, organizationId?: string | null) {
    const validated = parseDomainInput(deleteUserInputSchema, input, 'users.delete');
    const response = await vimobAPIRequest<DeleteUserResult>(`/v1/users/${validated.userId}`, {
      method: 'DELETE',
      organizationId,
      body: {
        transfer_leads_to_user_id: validated.transferLeadsToUserId || null,
        transfer_properties_to_user_id: validated.transferPropertiesToUserId || null,
      },
    });
    validateDomainResponse(apiDeleteUserResponseSchema, response, 'users.delete');
    return response;
  },
};
