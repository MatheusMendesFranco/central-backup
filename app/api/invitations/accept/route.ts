import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { auditLogs, organizationInvitations, organizationMembers, organizations, teamMembers, userAccounts } from "@/db/schema";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { clientAddress, normalizeEmail, opaqueKey, sameOriginRequest } from "@/lib/security/request";
import { getAccessConfig } from "@/db/runtime";
import { hashPassword, passwordPolicyError } from "@/lib/security/password";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureSchema();
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 16 * 1024) return Response.json({ error: "Solicitação muito grande." }, { status: 413 });
  const payload = await request.json().catch(() => null) as { token?: unknown; displayName?: unknown; password?: unknown } | null;
  const token = typeof payload?.token === "string" ? payload.token.trim() : "";
  if (token.length < 50 || token.length > 100) return Response.json({ error: "Convite inválido ou expirado." }, { status: 400 });

  const db = getDb();
  const tokenHash = await opaqueKey("organization-invitation", token);
  const rateLimit = await consumeRateLimit({ action: "invitation-accept", identity: `${tokenHash}:${clientAddress(request)}`, limit: 10, windowSeconds: 15 * 60 });
  if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);
  const invitation = (await db.select().from(organizationInvitations).where(and(
    eq(organizationInvitations.tokenHash, tokenHash),
    eq(organizationInvitations.status, "Pendente"),
  )).limit(1))[0];
  if (!invitation || invitation.expiresAt <= new Date().toISOString()) return Response.json({ error: "Convite inválido ou expirado." }, { status: 400 });
  const email = normalizeEmail(invitation.email);
  const config = getAccessConfig();
  const authenticatedUser = await getChatGPTUser();
  if (config.authMode === "chatgpt" && normalizeEmail(authenticatedUser?.email || "") !== email) {
    return Response.json({ error: "Entre com o mesmo e-mail que recebeu o convite." }, { status: 403 });
  }
  const existingAccount = (await db.select().from(userAccounts).where(eq(userAccounts.email, email)).limit(1))[0];
  if (config.authMode === "password" && existingAccount && normalizeEmail(authenticatedUser?.email || "") !== email) {
    return Response.json({ error: "Entre com esse e-mail antes de aceitar o convite." }, { status: 401 });
  }
  const displayName = existingAccount?.displayName || authenticatedUser?.displayName || (typeof payload?.displayName === "string" ? payload.displayName.trim() : "");
  const password = typeof payload?.password === "string" ? payload.password : "";
  if (!displayName || displayName.length > 120) return Response.json({ error: "Informe um nome válido." }, { status: 400 });
  const passwordError = config.authMode === "password" && !existingAccount ? passwordPolicyError(password) : null;
  if (passwordError) return Response.json({ error: passwordError }, { status: 400 });
  const organization = (await db.select({ id: organizations.id }).from(organizations).where(and(eq(organizations.id, invitation.organizationId), eq(organizations.status, "Ativa"))).limit(1))[0];
  if (!organization) return Response.json({ error: "A empresa deste convite não está disponível." }, { status: 409 });

  const now = new Date().toISOString();
  let createdAccount = false;
  if (config.authMode === "password" && !existingAccount) {
    const passwordRecord = await hashPassword(password);
    const created = await db.insert(userAccounts).values({ email, displayName, passwordHash: passwordRecord.hash, passwordSalt: passwordRecord.salt, mustChangePassword: false }).onConflictDoNothing().returning({ email: userAccounts.email });
    createdAccount = created.length === 1;
    if (!createdAccount) return Response.json({ error: "A conta já existe. Entre antes de aceitar o convite." }, { status: 409 });
  }
  try {
    await db.batch([
      db.insert(organizationMembers).values({ organizationId: invitation.organizationId, userEmail: email, displayName, role: invitation.role, permissions: invitation.permissions }).onConflictDoUpdate({
        target: [organizationMembers.organizationId, organizationMembers.userEmail],
        set: { displayName, role: invitation.role, permissions: invitation.permissions, status: "Ativo", updatedAt: now },
      }),
      db.insert(teamMembers).values({ organizationId: invitation.organizationId, name: displayName, email, role: invitation.role, permissions: invitation.permissions, status: "Ativo" }).onConflictDoUpdate({
        target: [teamMembers.organizationId, teamMembers.email],
        targetWhere: sql`${teamMembers.email} <> ''`,
        set: { name: displayName, role: invitation.role, permissions: invitation.permissions, status: "Ativo", updatedAt: now },
      }),
      db.update(organizationInvitations).set({ status: "Aceito", acceptedAt: now, updatedAt: now }).where(and(eq(organizationInvitations.id, invitation.id), eq(organizationInvitations.status, "Pendente"))),
      db.insert(auditLogs).values({ organizationId: invitation.organizationId, actor: email, action: "aceitou convite", entity: "usuário", recordId: null, detail: `${email} ingressou na empresa.` }),
    ]);
  } catch (error) {
    if (createdAccount) await db.delete(userAccounts).where(eq(userAccounts.email, email)).catch(() => undefined);
    throw error;
  }
  return Response.json({ ok: true, organizationId: invitation.organizationId });
}
