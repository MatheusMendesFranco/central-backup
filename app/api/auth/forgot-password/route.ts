import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { getAccessConfig } from "@/db/runtime";
import { passwordResetTokens, userAccounts } from "@/db/schema";
import { writeSecurityAudit } from "@/lib/security/audit";
import { providerFetchInit, validatedHttpsEndpoint } from "@/lib/security/outbound-url";
import { clientAddress, normalizeEmail, opaqueKey, sameOriginRequest } from "@/lib/security/request";
import { newSessionToken } from "@/lib/security/session";

export const dynamic = "force-dynamic";

const genericMessage = "Se os dados estiverem corretos, você receberá as instruções para redefinir a senha.";

export async function POST(request: Request) {
  await ensureSchema();
  if (getAccessConfig().authMode !== "password") return Response.json({ message: genericMessage }, { status: 202 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const payload = await request.json().catch(() => null) as { email?: unknown } | null;
  const email = normalizeEmail(typeof payload?.email === "string" ? payload.email : "");
  const rateLimit = await consumeRateLimit({ action: "password-reset-request", identity: `${email}:${clientAddress(request)}`, limit: 4, windowSeconds: 30 * 60 });
  if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);

  const db = getDb();
  const account = email ? (await db.select().from(userAccounts).where(and(eq(userAccounts.email, email), eq(userAccounts.status, "Ativo"))).limit(1))[0] : null;
  if (account) {
    const token = newSessionToken();
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    await db.insert(passwordResetTokens).values({
      id: crypto.randomUUID(),
      userEmail: email,
      tokenHash: await opaqueKey("central-password-reset", token),
      expiresAt,
      requestedByHash: await opaqueKey("central-password-reset-ip", clientAddress(request)),
    });
    await writeSecurityAudit({ request, actor: account.displayName, actorEmail: email, action: "auth.password_reset.requested", entity: "password_reset_token", detail: "Recuperação de senha solicitada." });

    let webhook = "";
    try {
      webhook = validatedHttpsEndpoint(getAccessConfig().passwordResetWebhookUrl);
    } catch {}
    if (webhook) {
      const resetUrl = `${new URL(request.url).origin}/reset-password?token=${encodeURIComponent(token)}`;
      await fetch(webhook, providerFetchInit({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "password_reset_requested", email, displayName: account.displayName, resetUrl, expiresAt, requestedAt: now }),
      })).catch(() => undefined);
    }
  }
  return Response.json({ message: genericMessage }, { status: 202, headers: { "Cache-Control": "no-store" } });
}
