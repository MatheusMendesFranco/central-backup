import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { getAccessConfig } from "@/db/runtime";
import { userAccounts, userSessions } from "@/db/schema";
import { and, eq, lt } from "drizzle-orm";
import { verifyPassword } from "@/lib/security/password";
import { clientAddress, normalizeEmail, sameOriginRequest } from "@/lib/security/request";
import { newSessionToken, sessionCookie, sessionExpiry, sessionTokenHash } from "@/lib/security/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureSchema();
  if (getAccessConfig().authMode !== "password") return Response.json({ error: "Login local não habilitado." }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 16 * 1024) return Response.json({ error: "Solicitação muito grande." }, { status: 413 });

  const payload = await request.json().catch(() => null) as { email?: unknown; password?: unknown } | null;
  const email = normalizeEmail(typeof payload?.email === "string" ? payload.email : "");
  const password = typeof payload?.password === "string" ? payload.password : "";
  if (!email || password.length < 1 || password.length > 128) return Response.json({ error: "E-mail ou senha inválidos." }, { status: 400 });

  const rateLimit = await consumeRateLimit({
    action: "password-login",
    identity: `${email}:${clientAddress(request)}`,
    limit: 8,
    windowSeconds: 15 * 60,
  });
  if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);

  const db = getDb();
  const account = (await db.select().from(userAccounts).where(and(eq(userAccounts.email, email), eq(userAccounts.status, "Ativo"))).limit(1))[0];
  const valid = account && await verifyPassword(password, account.passwordHash, account.passwordSalt);
  if (!valid) return Response.json({ error: "E-mail ou senha inválidos." }, { status: 401 });

  const token = newSessionToken();
  const expiresAt = sessionExpiry();
  const now = new Date().toISOString();
  await db.batch([
    db.delete(userSessions).where(lt(userSessions.expiresAt, now)),
    db.insert(userSessions).values({ id: crypto.randomUUID(), tokenHash: await sessionTokenHash(token), userEmail: email, expiresAt }),
  ]);
  return Response.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store", "Set-Cookie": sessionCookie(token, expiresAt) } },
  );
}
