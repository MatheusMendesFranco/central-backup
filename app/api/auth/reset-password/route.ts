import { and, eq, gt } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { passwordResetTokens, userAccounts, userSessions } from "@/db/schema";
import { writeSecurityAudit } from "@/lib/security/audit";
import { hashPassword, passwordPolicyError } from "@/lib/security/password";
import { clientAddress, opaqueKey, sameOriginRequest } from "@/lib/security/request";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureSchema();
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const payload = await request.json().catch(() => null) as { token?: unknown; password?: unknown } | null;
  const token = typeof payload?.token === "string" ? payload.token : "";
  const password = typeof payload?.password === "string" ? payload.password : "";
  if (token.length !== 64) return Response.json({ error: "Este link é inválido ou expirou." }, { status: 400 });
  const policyError = passwordPolicyError(password);
  if (policyError) return Response.json({ error: policyError }, { status: 400 });
  const rateLimit = await consumeRateLimit({ action: "password-reset-complete", identity: `${await opaqueKey("reset-attempt", token)}:${clientAddress(request)}`, limit: 6, windowSeconds: 30 * 60 });
  if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);

  const db = getDb();
  const now = new Date().toISOString();
  const tokenRecord = (await db.select().from(passwordResetTokens).where(and(
    eq(passwordResetTokens.tokenHash, await opaqueKey("central-password-reset", token)),
    eq(passwordResetTokens.usedAt, ""),
    gt(passwordResetTokens.expiresAt, now),
  )).limit(1))[0];
  if (!tokenRecord) return Response.json({ error: "Este link é inválido ou expirou." }, { status: 400 });
  const account = (await db.select().from(userAccounts).where(and(eq(userAccounts.email, tokenRecord.userEmail), eq(userAccounts.status, "Ativo"))).limit(1))[0];
  if (!account) return Response.json({ error: "Este link é inválido ou expirou." }, { status: 400 });

  const passwordRecord = await hashPassword(password);
  await db.batch([
    db.update(userAccounts).set({
      passwordHash: passwordRecord.hash,
      passwordSalt: passwordRecord.salt,
      mustChangePassword: false,
      passwordVersion: account.passwordVersion + 1,
      passwordChangedAt: now,
      failedLoginCount: 0,
      lockedUntil: "",
      updatedAt: now,
    }).where(eq(userAccounts.email, account.email)),
    db.update(userSessions).set({ revokedAt: now }).where(eq(userSessions.userEmail, account.email)),
    db.update(passwordResetTokens).set({ usedAt: now, updatedAt: now }).where(eq(passwordResetTokens.id, tokenRecord.id)),
  ]);
  await writeSecurityAudit({ request, actor: account.displayName, actorEmail: account.email, action: "auth.password_reset.completed", entity: "user_account", detail: "Senha redefinida; sessões existentes revogadas." });
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
