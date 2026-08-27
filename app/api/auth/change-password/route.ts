import { eq } from "drizzle-orm";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb, getRawDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { getAccessConfig } from "@/db/runtime";
import { userAccounts, userSessions } from "@/db/schema";
import { writeSecurityAudit } from "@/lib/security/audit";
import { hashPassword, passwordPolicyError, verifyPassword } from "@/lib/security/password";
import { sameOriginRequest } from "@/lib/security/request";
import { newSessionToken, sessionCookie, sessionExpiry, sessionTokenHash, userAgentHash } from "@/lib/security/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureSchema();
  if (getAccessConfig().authMode !== "password") return Response.json({ error: "Alteração local não habilitada." }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: "Sua sessão expirou. Entre novamente." }, { status: 401 });

  const payload = await request.json().catch(() => null) as { currentPassword?: unknown; newPassword?: unknown } | null;
  const currentPassword = typeof payload?.currentPassword === "string" ? payload.currentPassword : "";
  const newPassword = typeof payload?.newPassword === "string" ? payload.newPassword : "";
  const policyError = passwordPolicyError(newPassword);
  if (policyError) return Response.json({ error: policyError }, { status: 400 });
  const db = getDb();
  const account = (await db.select().from(userAccounts).where(eq(userAccounts.email, user.email)).limit(1))[0];
  if (!account || !await verifyPassword(currentPassword, account.passwordHash, account.passwordSalt)) {
    return Response.json({ error: "A senha atual não confere." }, { status: 400 });
  }
  if (await verifyPassword(newPassword, account.passwordHash, account.passwordSalt)) {
    return Response.json({ error: "A nova senha deve ser diferente da senha atual." }, { status: 400 });
  }

  const passwordRecord = await hashPassword(newPassword);
  const passwordVersion = account.passwordVersion + 1;
  const token = newSessionToken();
  const expiresAt = sessionExpiry(false);
  const now = new Date().toISOString();
  await db.batch([
    db.update(userAccounts).set({
      passwordHash: passwordRecord.hash,
      passwordSalt: passwordRecord.salt,
      passwordVersion,
      mustChangePassword: false,
      passwordChangedAt: now,
      failedLoginCount: 0,
      lockedUntil: "",
      updatedAt: now,
    }).where(eq(userAccounts.email, user.email)),
    db.update(userSessions).set({ revokedAt: now }).where(eq(userSessions.userEmail, user.email)),
    db.insert(userSessions).values({
      id: crypto.randomUUID(),
      tokenHash: await sessionTokenHash(token),
      userEmail: user.email,
      activeOrganizationId: user.activeOrganizationId || "",
      passwordVersion,
      remembered: false,
      expiresAt,
      lastSeenAt: now,
      userAgentHash: await userAgentHash(request.headers.get("user-agent") || ""),
    }),
  ]);

  const membership = await getRawDb().prepare(`
    SELECT platform_admin AS platformAdmin FROM organization_members
    WHERE user_email = ? AND status = 'Ativo' AND platform_admin = 1 LIMIT 1
  `).bind(user.email).first<{ platformAdmin: number }>();
  const activeCount = await getRawDb().prepare(`
    SELECT count(*) AS count FROM organization_members m
    INNER JOIN organizations o ON o.id = m.organization_id
    WHERE m.user_email = ? AND m.status = 'Ativo' AND o.status = 'Ativa'
  `).bind(user.email).first<{ count: number }>();
  const destination = membership?.platformAdmin ? "/admin" : Number(activeCount?.count || 0) > 1 ? "/select-organization" : "/";
  await writeSecurityAudit({
    request,
    organizationId: user.activeOrganizationId,
    actor: user.displayName,
    actorEmail: user.email,
    action: "auth.password.changed",
    entity: "user_account",
    detail: "Senha alterada e sessões anteriores revogadas.",
  });
  return Response.json({ ok: true, destination }, { headers: { "Cache-Control": "no-store", "Set-Cookie": sessionCookie(token, expiresAt) } });
}
