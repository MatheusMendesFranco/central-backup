import { and, eq, gt, inArray } from "drizzle-orm";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { PLATFORM_ORGANIZATION_ID } from "@/lib/security/audit";
import {
  canWorkspacePermission,
  capabilitiesFor,
  type WorkspacePermission,
} from "@/lib/security/authorization";
import { selectTenant } from "@/lib/security/tenant";
import { getAccessConfig } from "./runtime";
import { getDb } from ".";
import {
  administrativeAccessGrants,
  organizationMembers,
  organizations,
  pipelineStages,
  teamMembers,
} from "./schema";

export type { WorkspacePermission } from "@/lib/security/authorization";

const normalizeEmail = (value: string) => value.trim().toLowerCase();

const defaultStages = [
  ["Novo", "#667085", 10, "open"],
  ["Contatado", "#3478eb", 20, "open"],
  ["Respondeu", "#14a0a0", 30, "open"],
  ["Qualificado", "#6d5dfc", 40, "open"],
  ["Reunião marcada", "#0ea5e9", 55, "open"],
  ["Proposta enviada", "#db8a19", 70, "open"],
  ["Negociação", "#f97316", 85, "open"],
  ["Ganho", "#0f9f6e", 100, "won"],
  ["Perdido", "#d64545", 0, "lost"],
] as const;

async function ensureDefaultStages(organizationId: string) {
  const db = getDb();
  const existing = await db.select({ id: pipelineStages.id }).from(pipelineStages)
    .where(eq(pipelineStages.organizationId, organizationId)).limit(1);
  if (existing.length) return;
  await db.insert(pipelineStages).values(defaultStages.map(([name, color, probability, outcome], position) => ({
    organizationId,
    name,
    color,
    probability,
    outcome,
    position,
  })));
}

export function requestedOrganization(request?: Request | null) {
  return request?.headers.get("x-central-organization-id")?.trim() || "";
}

export async function authorizeWorkspace(permission: WorkspacePermission, requestedOrganizationId = "") {
  const user = await getChatGPTUser();
  if (!user) {
    return { allowed: false as const, status: 401, error: "Entre para realizar esta ação.", user: null, member: null, membership: null, organization: null, availableOrganizations: [], platformAdmin: false, temporaryAdministrativeAccess: null };
  }
  const db = getDb();
  const email = normalizeEmail(user.email);
  const memberships = await db.select().from(organizationMembers)
    .where(and(eq(organizationMembers.userEmail, email), eq(organizationMembers.status, "Ativo")));
  const platformMembership = memberships.find((item) => item.platformAdmin || item.role === "Super administrador") || null;
  const passwordAuth = getAccessConfig().authMode === "password";
  const activeGrants = platformMembership ? await db.select().from(administrativeAccessGrants).where(and(
    eq(administrativeAccessGrants.administratorEmail, email),
    eq(administrativeAccessGrants.revokedAt, ""),
    gt(administrativeAccessGrants.expiresAt, new Date().toISOString()),
  )) : [];

  let availableOrganizations = [] as (typeof organizations.$inferSelect)[];
  if (platformMembership) {
    const permittedOrganizationIds = Array.from(new Set([platformMembership.organizationId, ...activeGrants.map((grant) => grant.organizationId)]));
    availableOrganizations = await db.select().from(organizations).where(and(eq(organizations.status, "Ativa"), inArray(organizations.id, permittedOrganizationIds)));
  } else if (memberships.length) {
    availableOrganizations = await db.select().from(organizations).where(and(
      eq(organizations.status, "Ativa"),
      inArray(organizations.id, memberships.map((item) => item.organizationId)),
    ));
  }

  const serverSelectedOrganization = passwordAuth ? (user.activeOrganizationId || "") : requestedOrganizationId;
  const tenant = selectTenant(
    serverSelectedOrganization,
    memberships.map((item) => item.organizationId),
    availableOrganizations.map((item) => item.id),
  );
  if (!tenant.allowed) {
    return {
      allowed: false as const,
      status: 403,
      error: tenant.reason === "organization_not_allowed"
        ? "A empresa solicitada não está disponível para esta identidade."
        : "Seu login ainda não foi vinculado a uma empresa ativa.",
      user,
      member: null,
      membership: null,
      organization: null,
      availableOrganizations,
      platformAdmin: false,
      temporaryAdministrativeAccess: null,
    };
  }
  const selectedId = tenant.organizationId;
  const organization = availableOrganizations.find((item) => item.id === selectedId) || null;
  const membership = memberships.find((item) => item.organizationId === selectedId) || platformMembership;
  const temporaryAdministrativeAccess = selectedId !== PLATFORM_ORGANIZATION_ID
    ? activeGrants.find((grant) => grant.organizationId === selectedId) || null
    : null;
  if (!organization || !membership) {
    return { allowed: false as const, status: 403, error: "Seu login ainda não foi vinculado a uma empresa ativa.", user, member: null, membership: null, organization: null, availableOrganizations, platformAdmin: false, temporaryAdministrativeAccess: null };
  }

  await ensureDefaultStages(organization.id);
  const member = (await db.select().from(teamMembers)
    .where(and(eq(teamMembers.organizationId, organization.id), eq(teamMembers.email, email))).limit(1))[0] || null;
  const platformAdmin = Boolean(platformMembership);
  const permissionInput = { role: membership.role, declared: membership.permissions, platformAdmin };
  if (!canWorkspacePermission({ ...permissionInput, permission })) {
    return { allowed: false as const, status: 403, error: "Seu perfil não possui permissão para esta ação.", user, member, membership, organization, availableOrganizations, platformAdmin, temporaryAdministrativeAccess };
  }
  return {
    allowed: true as const,
    status: 200,
    error: "",
    user,
    member,
    membership,
    organization,
    availableOrganizations,
    platformAdmin,
    temporaryAdministrativeAccess,
    capabilities: capabilitiesFor(permissionInput),
  };
}

export { defaultStages };
