export type TenantSelection =
  | { allowed: true; organizationId: string }
  | { allowed: false; organizationId: ""; reason: "no_membership" | "organization_not_allowed" };

export function selectTenant(
  requestedOrganizationId: string,
  membershipOrganizationIds: readonly string[],
  availableOrganizationIds: readonly string[],
): TenantSelection {
  const requested = requestedOrganizationId.trim();
  const available = new Set(availableOrganizationIds);
  if (requested) {
    return available.has(requested)
      ? { allowed: true, organizationId: requested }
      : { allowed: false, organizationId: "", reason: "organization_not_allowed" };
  }

  const firstMembership = membershipOrganizationIds.find((id) => available.has(id));
  const organizationId = firstMembership || availableOrganizationIds[0] || "";
  return organizationId
    ? { allowed: true, organizationId }
    : { allowed: false, organizationId: "", reason: "no_membership" };
}
