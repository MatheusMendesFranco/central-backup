import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { authorizeWorkspace, requestedOrganization } from "@/db/permissions";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { auditLogs, organizationMembers, organizations, teamMembers } from "@/db/schema";
import { permissionsForRole } from "@/lib/security/authorization";
import { clientAddress, normalizeEmail, sameOriginRequest } from "@/lib/security/request";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureSchema();
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const authorization = await authorizeWorkspace("users:write", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
  const rateLimit = await consumeRateLimit({ action: "ownership-transfer", identity: `${authorization.organization.id}:${authorization.user.email}:${clientAddress(request)}`, limit: 5, windowSeconds: 60 * 60 });
  if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);
  const payload = await request.json().catch(() => null) as { targetEmail?: unknown; confirmed?: unknown } | null;
  const targetEmail = normalizeEmail(typeof payload?.targetEmail === "string" ? payload.targetEmail : "");
  if (!targetEmail || payload?.confirmed !== true) return Response.json({ error: "Confirme o novo proprietário da empresa." }, { status: 400 });

  const db = getDb();
  const organizationId = authorization.organization.id;
  const organization = (await db.select().from(organizations).where(eq(organizations.id, organizationId)).limit(1))[0];
  const signedInEmail = normalizeEmail(authorization.user.email);
  const isOwner = normalizeEmail(organization?.ownerEmail || "") === signedInEmail || authorization.membership.role === "Proprietário";
  if (!organization || (!authorization.platformAdmin && !isOwner)) return Response.json({ error: "Somente o proprietário atual pode transferir a empresa." }, { status: 403 });
  if (targetEmail === normalizeEmail(organization.ownerEmail)) return Response.json({ error: "Esse usuário já é o proprietário." }, { status: 409 });
  const target = (await db.select().from(organizationMembers).where(and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.userEmail, targetEmail), eq(organizationMembers.status, "Ativo"))).limit(1))[0];
  if (!target) return Response.json({ error: "O novo proprietário precisa aceitar o convite e estar ativo na empresa." }, { status: 400 });

  const now = new Date().toISOString();
  const ownerPermissions = permissionsForRole("Proprietário");
  const adminPermissions = permissionsForRole("Administrador");
  await db.batch([
    db.update(organizationMembers).set({ role: "Administrador", permissions: adminPermissions, updatedAt: now }).where(and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.role, "Proprietário"))),
    db.update(teamMembers).set({ role: "Administrador", permissions: adminPermissions, updatedAt: now }).where(and(eq(teamMembers.organizationId, organizationId), eq(teamMembers.role, "Proprietário"))),
    db.update(organizationMembers).set({ role: "Proprietário", permissions: ownerPermissions, updatedAt: now }).where(and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.id, target.id))),
    db.update(teamMembers).set({ role: "Proprietário", permissions: ownerPermissions, updatedAt: now }).where(and(eq(teamMembers.organizationId, organizationId), eq(teamMembers.email, targetEmail))),
    db.update(organizations).set({ ownerEmail: targetEmail, updatedAt: now }).where(eq(organizations.id, organizationId)),
    db.insert(auditLogs).values({ organizationId, actor: signedInEmail, action: "transferiu propriedade", entity: "empresa", recordId: null, detail: `Propriedade transferida para ${targetEmail}.` }),
  ]);
  return Response.json({ ok: true, ownerEmail: targetEmail });
}
