import { and, eq } from "drizzle-orm";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from ".";
import {
  organizationMembers,
  organizations,
  pipelineStages,
  teamMembers,
} from "./schema";

export type WorkspacePermission =
  | "workspace:read"
  | "commercial:write"
  | "commercial:delete"
  | "pipeline:write"
  | "calendar:read"
  | "calendar:write"
  | "documents:read"
  | "documents:write"
  | "documents:delete"
  | "ai:read"
  | "whatsapp:read"
  | "whatsapp:write"
  | "whatsapp:settings"
  | "team:write"
  | "users:read"
  | "users:write"
  | "organizations:write"
  | "settings:write";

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

function declaredPermissions(value: string) {
  return new Set(value.split(",").map((item) => item.trim()).filter(Boolean));
}

function hasPermission(role: string, declared: string, permission: WorkspacePermission, platformAdmin: boolean) {
  if (platformAdmin || role === "Super administrador" || role === "Administrador") return true;
  if (permission === "workspace:read" || permission === "users:read") return true;
  const permissions = declaredPermissions(declared);
  if (permissions.has(permission)) return true;
  if (permission === "calendar:read" && permissions.has("calendar:write")) return true;
  if (permission === "documents:read" && permissions.has("documents:write")) return true;
  if (permission === "whatsapp:read" && permissions.has("whatsapp:write")) return true;
  return false;
}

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

async function bootstrapFirstAdministrator(user: { email: string; displayName: string }) {
  const db = getDb();
  const anyMember = await db.select({ id: organizationMembers.id }).from(organizationMembers).limit(1);
  if (anyMember.length) return;
  const organizationId = "org-central";
  await db.insert(organizations).values({
    id: organizationId,
    name: "Central CRM",
    slug: "central",
    plan: "Plataforma",
  }).onConflictDoNothing();
  await db.insert(organizationMembers).values({
    organizationId,
    userEmail: normalizeEmail(user.email),
    displayName: user.displayName,
    role: "Super administrador",
    permissions: "*",
    platformAdmin: true,
  }).onConflictDoNothing();
  const currentTeam = await db.select({ id: teamMembers.id }).from(teamMembers)
    .where(and(eq(teamMembers.organizationId, organizationId), eq(teamMembers.email, normalizeEmail(user.email))))
    .limit(1);
  if (!currentTeam.length) {
    await db.insert(teamMembers).values({
      organizationId,
      name: user.displayName,
      email: normalizeEmail(user.email),
      role: "Administrador",
      permissions: "calendar:write,documents:write,ai:read,team:write,whatsapp:write",
      color: "#6d5dfc",
    });
  }
  await ensureDefaultStages(organizationId);
}

export function requestedOrganization(request?: Request | null) {
  return request?.headers.get("x-central-organization-id")?.trim() || "";
}

export async function authorizeWorkspace(permission: WorkspacePermission, requestedOrganizationId = "") {
  const user = await getChatGPTUser();
  if (!user) {
    return { allowed: false as const, status: 401, error: "Entre com o ChatGPT para realizar esta ação.", user: null, member: null, membership: null, organization: null, availableOrganizations: [], platformAdmin: false };
  }
  await bootstrapFirstAdministrator(user);
  const db = getDb();
  const email = normalizeEmail(user.email);
  const memberships = await db.select().from(organizationMembers)
    .where(and(eq(organizationMembers.userEmail, email), eq(organizationMembers.status, "Ativo")));
  const platformMembership = memberships.find((item) => item.platformAdmin || item.role === "Super administrador") || null;

  let availableOrganizations = [] as (typeof organizations.$inferSelect)[];
  if (platformMembership) {
    availableOrganizations = await db.select().from(organizations).where(eq(organizations.status, "Ativa"));
  } else if (memberships.length) {
    const all = await db.select().from(organizations);
    const allowedIds = new Set(memberships.map((item) => item.organizationId));
    availableOrganizations = all.filter((item) => item.status === "Ativa" && allowedIds.has(item.id));
  }

  const selectedId = requestedOrganizationId && availableOrganizations.some((item) => item.id === requestedOrganizationId)
    ? requestedOrganizationId
    : memberships[0]?.organizationId || availableOrganizations[0]?.id || "";
  const organization = availableOrganizations.find((item) => item.id === selectedId) || null;
  const membership = memberships.find((item) => item.organizationId === selectedId) || platformMembership;
  if (!organization || !membership) {
    return { allowed: false as const, status: 403, error: "Seu login ainda não foi vinculado a uma empresa ativa.", user, member: null, membership: null, organization: null, availableOrganizations, platformAdmin: false };
  }

  await ensureDefaultStages(organization.id);
  const member = (await db.select().from(teamMembers)
    .where(and(eq(teamMembers.organizationId, organization.id), eq(teamMembers.email, email))).limit(1))[0] || null;
  const platformAdmin = Boolean(platformMembership);
  if (!hasPermission(membership.role, membership.permissions, permission, platformAdmin)) {
    return { allowed: false as const, status: 403, error: "Seu perfil não possui permissão para esta ação.", user, member, membership, organization, availableOrganizations, platformAdmin };
  }
  return { allowed: true as const, status: 200, error: "", user, member, membership, organization, availableOrganizations, platformAdmin };
}

export { defaultStages };
