import { eq, lt } from "drizzle-orm";
import { getDb, getRawDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { getAccessConfig } from "@/db/runtime";
import { userAccounts, userSessions } from "@/db/schema";
import { writeSecurityAudit } from "@/lib/security/audit";
import { bootstrapMasterFromEnvironment } from "@/lib/security/bootstrap";
import { verifyPassword } from "@/lib/security/password";
import { clientAddress, normalizeEmail, sameOriginRequest } from "@/lib/security/request";
import {
  newSessionToken,
  sessionCookie,
  sessionExpiry,
  sessionTokenHash,
  userAgentHash,
} from "@/lib/security/session";

export const dynamic = "force-dynamic";

const DUMMY_PASSWORD_HASH = "$2b$12$3TomzxQSIFyKGA5onqAEB.9HU/CblhfYx4hps7MiDQvhk3NqcV4by";

function safeReturnTo(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/";
  try {
    const url = new URL(value, "https://app.local");
    if (url.origin !== "https://app.local" || ["/login", "/setup", "/forgot-password", "/reset-password"].includes(url.pathname)) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

function lockSeconds(failedCount: number): number {
  if (failedCount >= 12) return 60 * 60;
  if (failedCount >= 8) return 15 * 60;
  if (failedCount >= 5) return 5 * 60;
  return 0;
}

export async function POST(request: Request) {
  await ensureSchema();
  if (getAccessConfig().authMode !== "password") return Response.json({ error: "Login local não habilitado." }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 16 * 1024) return Response.json({ error: "Solicitação muito grande." }, { status: 413 });

  const payload = await request.json().catch(() => null) as {
    email?: unknown;
    password?: unknown;
    remember?: unknown;
    returnTo?: unknown;
  } | null;
  const email = normalizeEmail(typeof payload?.email === "string" ? payload.email : "");
  const password = typeof payload?.password === "string" ? payload.password : "";
  const remembered = payload?.remember === true;
  const returnTo = safeReturnTo(payload?.returnTo);
  if (!email || password.length < 1 || password.length > 128) return Response.json({ error: "Usuário ou senha inválidos." }, { status: 400 });

  const rateLimit = await consumeRateLimit({
    action: "password-login",
    identity: `${email}:${clientAddress(request)}`,
    limit: 12,
    windowSeconds: 15 * 60,
  });
  if (!rateLimit.allowed) {
    await writeSecurityAudit({ request, actorEmail: email, action: "auth.login.blocked", entity: "user_account", detail: "Tentativa bloqueada pelo limitador global." });
    return rateLimitedResponse(rateLimit);
  }

  await bootstrapMasterFromEnvironment({ email, password, request }).catch(() => false);

  const db = getDb();
  const account = (await db.select().from(userAccounts).where(eq(userAccounts.email, email)).limit(1))[0];
  const passwordValid = await verifyPassword(password, account?.passwordHash || DUMMY_PASSWORD_HASH, account?.passwordSalt || "");
  const now = new Date();
  const currentlyLocked = Boolean(account?.lockedUntil && Date.parse(account.lockedUntil) > now.getTime());
  const accountActive = account?.status === "Ativo";

  if (!account || !passwordValid || !accountActive || currentlyLocked) {
    if (account) {
      const failedCount = account.failedLoginCount + 1;
      const seconds = lockSeconds(failedCount);
      await db.update(userAccounts).set({
        failedLoginCount: failedCount,
        lockedUntil: seconds ? new Date(now.getTime() + seconds * 1000).toISOString() : account.lockedUntil,
        updatedAt: now.toISOString(),
      }).where(eq(userAccounts.email, email));
    }
    await writeSecurityAudit({
      request,
      actorEmail: email,
      action: currentlyLocked ? "auth.login.blocked" : "auth.login.failed",
      entity: "user_account",
      detail: currentlyLocked ? "Conta temporariamente bloqueada." : "Credenciais rejeitadas.",
    });
    return Response.json({ error: "Usuário ou senha inválidos." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const memberships = await getRawDb().prepare(`
    SELECT m.organization_id AS organizationId, m.platform_admin AS platformAdmin, o.status AS organizationStatus
    FROM organization_members m
    INNER JOIN organizations o ON o.id = m.organization_id
    WHERE m.user_email = ? AND m.status = 'Ativo'
    ORDER BY m.created_at ASC
  `).bind(email).all<{ organizationId: string; platformAdmin: number; organizationStatus: string }>();
  const membershipRows = memberships.results as Array<{ organizationId: string; platformAdmin: number; organizationStatus: string }>;
  const activeMemberships = membershipRows.filter((item) => item.organizationStatus === "Ativa");
  const platformMembership = activeMemberships.find((item) => Boolean(item.platformAdmin));
  const activeOrganizationId = platformMembership?.organizationId || (activeMemberships.length === 1 ? activeMemberships[0].organizationId : "");

  const token = newSessionToken();
  const expiresAt = sessionExpiry(remembered);
  const timestamp = now.toISOString();
  await db.batch([
    db.delete(userSessions).where(lt(userSessions.expiresAt, timestamp)),
    db.insert(userSessions).values({
      id: crypto.randomUUID(),
      tokenHash: await sessionTokenHash(token),
      userEmail: email,
      activeOrganizationId,
      passwordVersion: account.passwordVersion,
      remembered,
      expiresAt,
      lastSeenAt: timestamp,
      userAgentHash: await userAgentHash(request.headers.get("user-agent") || ""),
    }),
    db.update(userAccounts).set({ failedLoginCount: 0, lockedUntil: "", lastLoginAt: timestamp, updatedAt: timestamp }).where(eq(userAccounts.email, email)),
  ]);
  if (activeOrganizationId) {
    await getRawDb().prepare("UPDATE organization_members SET last_access_at = ?, updated_at = ? WHERE organization_id = ? AND user_email = ?")
      .bind(timestamp, timestamp, activeOrganizationId, email).run();
  }

  const destination = account.mustChangePassword
    ? "/change-password"
    : platformMembership
      ? "/admin"
      : activeMemberships.length > 1
        ? "/select-organization"
        : activeMemberships.length === 1
          ? returnTo
          : "/access-unavailable";
  await writeSecurityAudit({
    request,
    organizationId: activeOrganizationId || undefined,
    actor: account.displayName,
    actorEmail: email,
    action: "auth.login.succeeded",
    entity: "user_session",
    detail: "Sessão autenticada criada.",
    metadata: { remembered, destination },
  });
  return Response.json(
    { ok: true, destination },
    { headers: { "Cache-Control": "no-store", "Set-Cookie": sessionCookie(token, expiresAt, remembered) } },
  );
}
