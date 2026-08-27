import { and, desc, eq, gt } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { authorizeWorkspace, requestedOrganization } from "@/db/permissions";
import { administrativeAccessGrants, organizationMembers } from "@/db/schema";
import { writeSecurityAudit } from "@/lib/security/audit";
import { normalizeEmail, sameOriginRequest } from "@/lib/security/request";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await ensureSchema();
  const authorization = await authorizeWorkspace("users:read", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
  const grants = await getDb().select().from(administrativeAccessGrants)
    .where(and(
      eq(administrativeAccessGrants.organizationId, authorization.organization.id),
      eq(administrativeAccessGrants.revokedAt, ""),
      gt(administrativeAccessGrants.expiresAt, new Date().toISOString()),
    ))
    .orderBy(desc(administrativeAccessGrants.createdAt));
  const platformAdministrators = await getDb().select({ email: organizationMembers.userEmail, displayName: organizationMembers.displayName })
    .from(organizationMembers).where(and(eq(organizationMembers.platformAdmin, true), eq(organizationMembers.status, "Ativo")));
  return Response.json({ grants, platformAdministrators }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  await ensureSchema();
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const authorization = await authorizeWorkspace("users:write", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
  const payload = await request.json().catch(() => null) as { administratorEmail?: unknown; reason?: unknown; hours?: unknown; confirmed?: unknown } | null;
  const administratorEmail = normalizeEmail(typeof payload?.administratorEmail === "string" ? payload.administratorEmail : "");
  const reason = typeof payload?.reason === "string" ? payload.reason.trim() : "";
  const hours = Math.min(24, Math.max(1, Number(payload?.hours || 1)));
  if (!administratorEmail.includes("@") || reason.length < 10 || reason.length > 500 || !Number.isFinite(hours) || payload?.confirmed !== true) return Response.json({ error: "Confirme administrador, motivo e duração válida." }, { status: 400 });
  const platformAdmin = (await getDb().select({ id: organizationMembers.id }).from(organizationMembers).where(and(
    eq(organizationMembers.userEmail, administratorEmail),
    eq(organizationMembers.platformAdmin, true),
    eq(organizationMembers.status, "Ativo"),
  )).limit(1))[0];
  if (!platformAdmin) return Response.json({ error: "Administrador mestre ativo não encontrado." }, { status: 404 });
  const grant = {
    id: crypto.randomUUID(),
    organizationId: authorization.organization.id,
    administratorEmail,
    reason,
    approvedBy: authorization.user.email,
    expiresAt: new Date(Date.now() + hours * 60 * 60 * 1000).toISOString(),
  };
  await getDb().insert(administrativeAccessGrants).values(grant);
  await writeSecurityAudit({ request, organizationId: authorization.organization.id, actor: authorization.user.displayName, actorEmail: authorization.user.email, action: "tenant.admin_access.approved", entity: "administrative_access_grant", detail: "Acesso temporário de suporte autorizado.", metadata: { grantId: grant.id, administratorEmail, expiresAt: grant.expiresAt } });
  return Response.json({ grant }, { status: 201 });
}

export async function DELETE(request: Request) {
  await ensureSchema();
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const authorization = await authorizeWorkspace("users:write", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
  const payload = await request.json().catch(() => null) as { id?: unknown; confirmed?: unknown } | null;
  const id = typeof payload?.id === "string" ? payload.id : "";
  if (!id || payload?.confirmed !== true) return Response.json({ error: "Confirme a revogação." }, { status: 400 });
  const now = new Date().toISOString();
  const changed = await getDb().update(administrativeAccessGrants).set({ revokedAt: now, updatedAt: now }).where(and(
    eq(administrativeAccessGrants.id, id),
    eq(administrativeAccessGrants.organizationId, authorization.organization.id),
    eq(administrativeAccessGrants.revokedAt, ""),
  )).returning({ id: administrativeAccessGrants.id });
  if (!changed.length) return Response.json({ error: "Autorização ativa não encontrada." }, { status: 404 });
  await writeSecurityAudit({ request, organizationId: authorization.organization.id, actor: authorization.user.displayName, actorEmail: authorization.user.email, action: "tenant.admin_access.revoked", entity: "administrative_access_grant", detail: "Acesso temporário de suporte revogado.", metadata: { grantId: id } });
  return Response.json({ ok: true });
}
