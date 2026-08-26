import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { authorizeWorkspace, requestedOrganization } from "@/db/permissions";
import { auditLogs, organizationInvitations, organizationMembers } from "@/db/schema";
import { permissionsForRole } from "@/lib/security/authorization";
import { clientAddress, normalizeEmail, opaqueKey, sameOriginRequest } from "@/lib/security/request";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";

export const dynamic = "force-dynamic";

const INVITABLE_ROLES = new Set(["Administrador", "Gestor", "Vendedor", "Operador", "Visualizador"]);

function invalidUnsafeRequest(request: Request): Response | null {
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 16 * 1024) return Response.json({ error: "Solicitação muito grande." }, { status: 413 });
  return null;
}

export async function GET(request: Request) {
  await ensureSchema();
  const authorization = await authorizeWorkspace("users:read", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
  const rows = await getDb().select({
    id: organizationInvitations.id,
    organizationId: organizationInvitations.organizationId,
    email: organizationInvitations.email,
    role: organizationInvitations.role,
    permissions: organizationInvitations.permissions,
    invitedBy: organizationInvitations.invitedBy,
    status: organizationInvitations.status,
    expiresAt: organizationInvitations.expiresAt,
    acceptedAt: organizationInvitations.acceptedAt,
    createdAt: organizationInvitations.createdAt,
    updatedAt: organizationInvitations.updatedAt,
  }).from(organizationInvitations)
    .where(eq(organizationInvitations.organizationId, authorization.organization.id))
    .orderBy(desc(organizationInvitations.createdAt));
  return Response.json({ invitations: rows });
}

export async function POST(request: Request) {
  await ensureSchema();
  const invalid = invalidUnsafeRequest(request);
  if (invalid) return invalid;
  const authorization = await authorizeWorkspace("users:write", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
  const rateLimit = await consumeRateLimit({ action: "invitation-create", identity: `${authorization.organization.id}:${authorization.user.email}:${clientAddress(request)}`, limit: 20, windowSeconds: 60 * 60 });
  if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);
  const payload = await request.json().catch(() => null) as { email?: unknown; role?: unknown } | null;
  const email = normalizeEmail(typeof payload?.email === "string" ? payload.email : "");
  const role = typeof payload?.role === "string" ? payload.role.trim() : "Vendedor";
  if (!email || !email.includes("@") || !INVITABLE_ROLES.has(role)) return Response.json({ error: "Informe um e-mail e um perfil válidos." }, { status: 400 });

  const db = getDb();
  const organizationId = authorization.organization.id;
  const [member, pending] = await Promise.all([
    db.select({ id: organizationMembers.id }).from(organizationMembers).where(and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.userEmail, email), eq(organizationMembers.status, "Ativo"))).limit(1),
    db.select({ id: organizationInvitations.id }).from(organizationInvitations).where(and(eq(organizationInvitations.organizationId, organizationId), eq(organizationInvitations.email, email), eq(organizationInvitations.status, "Pendente"))).limit(1),
  ]);
  if (member.length) return Response.json({ error: "Esse e-mail já possui acesso à empresa." }, { status: 409 });
  if (pending.length) return Response.json({ error: "Já existe um convite pendente para esse e-mail." }, { status: 409 });

  const token = `${crypto.randomUUID()}${crypto.randomUUID().replaceAll("-", "")}`;
  const id = crypto.randomUUID();
  const permissions = permissionsForRole(role);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const tokenHash = await opaqueKey("organization-invitation", token);
  const actor = authorization.user.email;
  await db.batch([
    db.insert(organizationInvitations).values({ id, organizationId, email, role, permissions, tokenHash, invitedBy: actor, expiresAt }),
    db.insert(auditLogs).values({ organizationId, actor, action: "convidou", entity: "usuário", recordId: null, detail: `Convite criado para ${email}.` }),
  ]);
  const invitationUrl = new URL("/invite", request.url);
  invitationUrl.searchParams.set("token", token);
  return Response.json({ invitation: { id, email, role, expiresAt, invitationUrl: invitationUrl.toString() } }, { status: 201 });
}

export async function DELETE(request: Request) {
  await ensureSchema();
  const invalid = invalidUnsafeRequest(request);
  if (invalid) return invalid;
  const authorization = await authorizeWorkspace("users:write", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
  const rateLimit = await consumeRateLimit({ action: "invitation-cancel", identity: `${authorization.organization.id}:${authorization.user.email}:${clientAddress(request)}`, limit: 30, windowSeconds: 60 * 60 });
  if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);
  const payload = await request.json().catch(() => null) as { id?: unknown; confirmed?: unknown } | null;
  const id = typeof payload?.id === "string" ? payload.id : "";
  if (!id || payload?.confirmed !== true) return Response.json({ error: "Confirme o cancelamento do convite." }, { status: 400 });
  const organizationId = authorization.organization.id;
  const result = await getDb().update(organizationInvitations).set({ status: "Cancelado", updatedAt: new Date().toISOString() })
    .where(and(eq(organizationInvitations.id, id), eq(organizationInvitations.organizationId, organizationId), eq(organizationInvitations.status, "Pendente"))).returning({ id: organizationInvitations.id });
  if (!result.length) return Response.json({ error: "Convite pendente não encontrado." }, { status: 404 });
  return Response.json({ ok: true });
}
