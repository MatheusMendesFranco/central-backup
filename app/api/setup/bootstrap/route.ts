import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getRawDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { getAccessConfig } from "@/db/runtime";
import { defaultStages } from "@/db/permissions";
import {
  clientAddress,
  normalizeEmail,
  parseEmailList,
  safeSecretEqual,
  sameOriginRequest,
} from "@/lib/security/request";
import { hashPassword, passwordPolicyError } from "@/lib/security/password";

export const dynamic = "force-dynamic";

const ORGANIZATION_ID = "org-central";

export async function POST(request: Request) {
  await ensureSchema();
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 16 * 1024) return Response.json({ error: "Solicitação muito grande." }, { status: 413 });
  const config = getAccessConfig();
  const payload = await request.json().catch(() => null) as { token?: unknown; email?: unknown; displayName?: unknown; password?: unknown } | null;
  const authenticatedUser = config.authMode === "chatgpt" ? await getChatGPTUser() : null;
  if (config.authMode === "chatgpt" && !authenticatedUser) return Response.json({ error: "Autenticação necessária." }, { status: 401 });

  const email = normalizeEmail(config.authMode === "password"
    ? (typeof payload?.email === "string" ? payload.email : "")
    : authenticatedUser?.email || "");
  const displayName = config.authMode === "password"
    ? (typeof payload?.displayName === "string" ? payload.displayName.trim() : "")
    : authenticatedUser?.displayName || email;
  const password = typeof payload?.password === "string" ? payload.password : "";
  if (!email || !email.includes("@") || displayName.length < 2 || displayName.length > 120) return Response.json({ error: "Informe nome e e-mail válidos." }, { status: 400 });
  const passwordError = config.authMode === "password" ? passwordPolicyError(password) : null;
  if (passwordError) return Response.json({ error: passwordError }, { status: 400 });
  const rateLimit = await consumeRateLimit({
    action: "platform-bootstrap",
    identity: `${email}:${clientAddress(request)}`,
    limit: 5,
    windowSeconds: 15 * 60,
  });
  if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);

  const allowedEmails = parseEmailList(config.bootstrapAdminEmails);
  const token = typeof payload?.token === "string" ? payload.token : "";
  const authorized = allowedEmails.has(email) && await safeSecretEqual(token, config.bootstrapToken);
  if (!authorized) return Response.json({ error: "Não foi possível autorizar a configuração inicial." }, { status: 403 });

  const passwordRecord = config.authMode === "password" ? await hashPassword(password) : null;

  const db = getRawDb();
  const setupGuard = `EXISTS (SELECT 1 FROM platform_setup WHERE id = 1 AND administrator_email = ?)`;
  const statements = [
    db.prepare(`INSERT INTO platform_setup (id, administrator_email) SELECT 1, ? WHERE NOT EXISTS (SELECT 1 FROM platform_setup WHERE id = 1)`).bind(email),
    ...(passwordRecord ? [db.prepare(`INSERT OR IGNORE INTO user_accounts (email, display_name, password_hash, password_salt, status) SELECT ?, ?, ?, ?, 'Ativo' WHERE ${setupGuard}`).bind(email, displayName, passwordRecord.hash, passwordRecord.salt, email)] : []),
    db.prepare(`INSERT OR IGNORE INTO organizations (id, name, slug, status, plan, owner_email) SELECT ?, 'Central CRM', 'central', 'Ativa', 'Plataforma', ? WHERE ${setupGuard}`).bind(ORGANIZATION_ID, email, email),
    db.prepare(`INSERT OR IGNORE INTO organization_members (organization_id, user_email, display_name, role, permissions, status, platform_admin) SELECT ?, ?, ?, 'Super administrador', '*', 'Ativo', 1 WHERE ${setupGuard}`).bind(ORGANIZATION_ID, email, displayName, email),
    db.prepare(`INSERT INTO team_members (organization_id, name, email, role, permissions, color, status) SELECT ?, ?, ?, 'Administrador', '*', '#6d5dfc', 'Ativo' WHERE ${setupGuard} AND NOT EXISTS (SELECT 1 FROM team_members WHERE organization_id = ? AND lower(email) = ?)`).bind(ORGANIZATION_ID, displayName, email, email, ORGANIZATION_ID, email),
    ...defaultStages.map(([name, color, probability, outcome], position) => db.prepare(`INSERT OR IGNORE INTO pipeline_stages (organization_id, name, position, color, probability, outcome) SELECT ?, ?, ?, ?, ?, ? WHERE ${setupGuard}`).bind(ORGANIZATION_ID, name, position, color, probability, outcome, email)),
  ];

  try {
    const results = await db.batch(statements);
    if (Number(results[0]?.meta?.changes || 0) !== 1) {
      return Response.json({ error: "A configuração inicial já foi concluída." }, { status: 409 });
    }
  } catch {
    const incidentId = crypto.randomUUID();
    console.error(JSON.stringify({ level: "error", event: "platform_bootstrap_failed", incidentId }));
    return Response.json({ error: "Não foi possível concluir a configuração inicial.", incidentId }, { status: 500 });
  }

  const membership = await db.prepare(`SELECT id FROM organization_members WHERE organization_id = ? AND user_email = ? AND platform_admin = 1 LIMIT 1`).bind(ORGANIZATION_ID, email).first();
  if (!membership) return Response.json({ error: "A configuração inicial já foi concluída por outra identidade autorizada." }, { status: 409 });
  return Response.json({ ok: true, organizationId: ORGANIZATION_ID }, { status: 201 });
}
