type FinancialOrganizationLike = {
  id?: string | null;
  organization_id?: string | null;
};

function configuredFinancialOrganizationIds() {
  return (process.env.NEXT_PUBLIC_FINANCIAL_ORGANIZATION_IDS || '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

export function canUseFinancialModule(organization?: FinancialOrganizationLike | null) {
  if (!organization) return false;

  const organizationIds = configuredFinancialOrganizationIds();
  return [organization.id, organization.organization_id].some(
    (id) => id && organizationIds.includes(id.trim().toLowerCase()),
  );
}
