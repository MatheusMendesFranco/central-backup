import { ensureSchema } from "@/db/ensure";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { getAccessConfig } from "@/db/runtime";
import { createMasterAccount, platformSetupExists } from "@/lib/security/bootstrap";
import { clientAddress, normalizeEmail, parseEmailList, safeSecretEqual, sameOriginRequest } from "@/lib/security/request";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureSchema();
  if (getAccessConfig().authMode !== "password") return Response.json({ error: "Configuração local não habilitada." }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 8 * 1024) return Response.json({ error: "Solicitação muito grande." }, { status: 413 });
  if (await platformSetupExists()) return Response.json({ error: "A configuração inicial já foi concluída." }, { status: 409 });

  const payload = await request.json().catch(() => null) as { token?: unknown; email?: unknown } | null;
  const config = getAccessConfig();
  const email = normalizeEmail(typeof payload?.email === "string" ? payload.email : "");
  const token = typeof payload?.token === "string" ? payload.token : "";
  const rateLimit = await consumeRateLimit({
    action: "platform-bootstrap",
    identity: `${email}:${clientAddress(request)}`,
    limit: 5,
    windowSeconds: 15 * 60,
  });
  if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);

  const allowedEmails = parseEmailList(config.bootstrapAdminEmails);
  const authorized = allowedEmails.has(email)
    && config.masterInitialPassword.length >= 24
    && await safeSecretEqual(token, config.bootstrapToken);
  if (!authorized) return Response.json({ error: "Não foi possível autorizar a configuração inicial." }, { status: 403 });

  try {
    const created = await createMasterAccount({
      email,
      displayName: config.masterName,
      password: config.masterInitialPassword,
      request,
    });
    if (!created) return Response.json({ error: "A configuração inicial já foi concluída." }, { status: 409 });
    return Response.json({ ok: true }, { status: 201 });
  } catch {
    const incidentId = crypto.randomUUID();
    console.error(JSON.stringify({ level: "error", event: "platform_bootstrap_failed", incidentId }));
    return Response.json({ error: "Não foi possível concluir a configuração inicial.", incidentId }, { status: 500 });
  }
}
