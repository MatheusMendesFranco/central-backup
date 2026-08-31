import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { authorizeWorkspace, requestedOrganization } from "@/db/permissions";
import { getAccessConfig } from "@/db/runtime";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { decryptSecret } from "@/db/secrets";
import { auditLogs, pipelineStages, whatsappAutomationRules, whatsappConnections } from "@/db/schema";
import { providerFetchInit, validatedProviderBase } from "@/lib/security/outbound-url";
import { clientAddress, opaqueKey, parseHostList, sameOriginRequest } from "@/lib/security/request";

export const dynamic = "force-dynamic";

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

async function authorize(request: Request) {
  await ensureSchema();
  const authorization = await authorizeWorkspace("whatsapp:settings", requestedOrganization(request));
  if (!authorization.allowed) return { response: Response.json({ error: authorization.error }, { status: authorization.status }) } as const;
  return { authorization } as const;
}

export async function GET(request: Request) {
  const access = await authorize(request);
  if ("response" in access) return access.response;
  const organizationId = access.authorization.organization.id;
  const rules = await getDb().select({
    id: whatsappAutomationRules.id,
    connectionId: whatsappAutomationRules.connectionId,
    enabled: whatsappAutomationRules.enabled,
    createLead: whatsappAutomationRules.createLead,
    createOpportunity: whatsappAutomationRules.createOpportunity,
    createFollowup: whatsappAutomationRules.createFollowup,
    pipelineStageId: whatsappAutomationRules.pipelineStageId,
    followupDelayMinutes: whatsappAutomationRules.followupDelayMinutes,
    responsible: whatsappAutomationRules.responsible,
    hasWebhookSecret: whatsappAutomationRules.webhookSecretHash,
    lastEventAt: whatsappAutomationRules.lastEventAt,
    updatedAt: whatsappAutomationRules.updatedAt,
  }).from(whatsappAutomationRules).where(eq(whatsappAutomationRules.organizationId, organizationId));
  return Response.json({
    rules: rules.map((rule) => ({ ...rule, hasWebhookSecret: Boolean(rule.hasWebhookSecret), webhookUrl: new URL(`/api/v1/webhooks/whatsapp/evolution?connection=${rule.connectionId}`, request.url).toString() })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: Request) {
  const access = await authorize(request);
  if ("response" in access) return access.response;
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const organizationId = access.authorization.organization.id;
  const limit = await consumeRateLimit({ action: "whatsapp-automation-config", identity: `${organizationId}:${access.authorization.user.email}:${clientAddress(request)}`, limit: 20, windowSeconds: 60 });
  if (!limit.allowed) return rateLimitedResponse(limit);
  const payload = await request.json().catch(() => null) as Record<string, unknown> | null;
  const connectionId = Number(payload?.connectionId || 0);
  const createLead = payload?.createLead === true;
  const createOpportunity = payload?.createOpportunity === true;
  const createFollowup = payload?.createFollowup === true;
  const enabled = payload?.enabled === true;
  const pipelineStageId = Number(payload?.pipelineStageId || 0) || null;
  const followupDelayMinutes = Math.max(5, Math.min(30 * 24 * 60, Number(payload?.followupDelayMinutes || 60)));
  const responsible = text(payload?.responsible).slice(0, 120);
  if (!connectionId || (enabled && !createLead && !createOpportunity && !createFollowup)) return Response.json({ error: "Selecione uma conexão e ao menos um destino para a automação." }, { status: 400 });
  const db = getDb();
  const connection = (await db.select().from(whatsappConnections).where(and(eq(whatsappConnections.organizationId, organizationId), eq(whatsappConnections.id, connectionId))).limit(1))[0];
  if (!connection || connection.provider !== "evolution" || connection.status === "Inativa") return Response.json({ error: "Escolha uma conexão Evolution API ativa." }, { status: 404 });
  if (pipelineStageId) {
    const stage = (await db.select({ id: pipelineStages.id }).from(pipelineStages).where(and(eq(pipelineStages.organizationId, organizationId), eq(pipelineStages.id, pipelineStageId))).limit(1))[0];
    if (!stage) return Response.json({ error: "A etapa selecionada não pertence a esta empresa." }, { status: 400 });
  }
  const existing = (await db.select().from(whatsappAutomationRules).where(and(eq(whatsappAutomationRules.organizationId, organizationId), eq(whatsappAutomationRules.connectionId, connectionId))).limit(1))[0];
  const now = new Date().toISOString();
  const values = { enabled, createLead, createOpportunity, createFollowup, pipelineStageId, followupDelayMinutes, responsible, updatedAt: now };
  const [record] = existing
    ? await db.update(whatsappAutomationRules).set(values).where(and(eq(whatsappAutomationRules.organizationId, organizationId), eq(whatsappAutomationRules.id, existing.id))).returning()
    : await db.insert(whatsappAutomationRules).values({ organizationId, connectionId, ...values, createdBy: access.authorization.user.email }).returning();
  await db.insert(auditLogs).values({ organizationId, actor: access.authorization.user.displayName, actorEmail: access.authorization.user.email, action: "whatsapp.automation.configured", entity: "whatsapp_automation_rule", recordId: record.id, detail: enabled ? "Automação de entrada ativada." : "Automação de entrada pausada." });
  return Response.json({ record: { ...record, webhookSecretHash: undefined } });
}

export async function POST(request: Request) {
  const access = await authorize(request);
  if ("response" in access) return access.response;
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const payload = await request.json().catch(() => null) as Record<string, unknown> | null;
  const connectionId = Number(payload?.connectionId || 0);
  const action = text(payload?.action);
  const organizationId = access.authorization.organization.id;
  const db = getDb();
  const limit = await consumeRateLimit({ action: `whatsapp-automation-${action || "unknown"}`, identity: `${organizationId}:${access.authorization.user.email}:${clientAddress(request)}`, limit: 12, windowSeconds: 60 });
  if (!limit.allowed) return rateLimitedResponse(limit);
  const connection = (await db.select().from(whatsappConnections).where(and(eq(whatsappConnections.organizationId, organizationId), eq(whatsappConnections.id, connectionId))).limit(1))[0];
  if (!connection || connection.provider !== "evolution" || connection.status === "Inativa") return Response.json({ error: "Conexão Evolution API não encontrada." }, { status: 404 });

  if (action === "rotateWebhookSecret") {
    const rule = (await db.select().from(whatsappAutomationRules).where(and(eq(whatsappAutomationRules.organizationId, organizationId), eq(whatsappAutomationRules.connectionId, connectionId))).limit(1))[0];
    if (!rule) return Response.json({ error: "Salve a automação antes de gerar o segredo do webhook." }, { status: 409 });
    const secret = `${crypto.randomUUID()}${crypto.randomUUID().replaceAll("-", "")}`;
    const webhookSecretHash = await opaqueKey("whatsapp-webhook", organizationId, String(connectionId), secret);
    await db.update(whatsappAutomationRules).set({ webhookSecretHash, updatedAt: new Date().toISOString() }).where(and(eq(whatsappAutomationRules.organizationId, organizationId), eq(whatsappAutomationRules.id, rule.id)));
    await db.insert(auditLogs).values({ organizationId, actor: access.authorization.user.displayName, actorEmail: access.authorization.user.email, action: "whatsapp.webhook_secret.rotated", entity: "whatsapp_automation_rule", recordId: rule.id, detail: "Segredo do webhook substituído." });
    return Response.json({ webhookUrl: new URL(`/api/v1/webhooks/whatsapp/evolution?connection=${connectionId}`, request.url).toString(), webhookSecret: secret, displayedOnce: true });
  }

  if (action === "requestQrCode") {
    const apiBase = validatedProviderBase(connection.apiBaseUrl, "evolution", parseHostList(getAccessConfig().evolutionAllowedHosts));
    const response = await fetch(`${apiBase}/instance/connect/${encodeURIComponent(connection.phoneNumberId)}`, providerFetchInit({ headers: { apikey: await decryptSecret(connection.secretCiphertext, connection.secretIv), Accept: "application/json" } }));
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > 1_500_000) return Response.json({ error: "A resposta do QR Code ultrapassou o limite permitido." }, { status: 502 });
    const raw = await response.text();
    if (raw.length > 1_500_000) return Response.json({ error: "A resposta do QR Code ultrapassou o limite permitido." }, { status: 502 });
    const result = JSON.parse(raw) as Record<string, unknown>;
    if (!response.ok) return Response.json({ error: "Não foi possível solicitar o QR Code ao provedor." }, { status: 502 });
    const base64 = text(result.base64) || text((result.qrcode as Record<string, unknown> | undefined)?.base64);
    if (!base64 || !/^(?:data:image\/png;base64,)?[A-Za-z0-9+/]+={0,2}$/.test(base64)) return Response.json({ error: "O provedor não retornou um QR Code válido." }, { status: 502 });
    return Response.json({ qrCode: base64.startsWith("data:") ? base64 : `data:image/png;base64,${base64}` }, { headers: { "Cache-Control": "no-store" } });
  }

  return Response.json({ error: "Operação de automação inválida." }, { status: 400 });
}
