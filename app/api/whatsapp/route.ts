import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { authorizeWorkspace, requestedOrganization } from "@/db/permissions";
import { decryptSecret } from "@/db/secrets";
import {
  importedLeads,
  leadActivities,
  leadContactHistory,
  leads,
  whatsappConnections,
  whatsappMessages,
} from "@/db/schema";
import { toCentralDate } from "@/app/timezone";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { getAccessConfig } from "@/db/runtime";
import { providerFetchInit, validatedProviderBase } from "@/lib/security/outbound-url";
import { clientAddress, parseHostList, sameOriginRequest } from "@/lib/security/request";

export const dynamic = "force-dynamic";

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const cleanPhone = (value: unknown) => text(value).replace(/\D/g, "");

async function sendThroughProvider(connection: typeof whatsappConnections.$inferSelect, token: string, phone: string, body: string) {
  const provider = connection.provider === "evolution" ? "evolution" : "meta";
  const apiBase = validatedProviderBase(
    connection.apiBaseUrl,
    provider,
    parseHostList(getAccessConfig().evolutionAllowedHosts),
  );
  if (connection.provider === "evolution") {
    if (!connection.phoneNumberId) throw new Error("Informe o nome da instância da Evolution API.");
    const response = await fetch(`${apiBase}/message/sendText/${encodeURIComponent(connection.phoneNumberId)}`, providerFetchInit({
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: token },
      body: JSON.stringify({ number: phone, text: body }),
    }));
    const result = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) throw new Error(`provider_delivery_${response.status}`);
    const key = result.key as Record<string, unknown> | undefined;
    return text(key?.id) || text(result.id);
  }

  if (!connection.phoneNumberId) throw new Error("Informe o Phone Number ID da Meta Cloud API.");
  const response = await fetch(`${apiBase}/${encodeURIComponent(connection.phoneNumberId)}/messages`, providerFetchInit({
    method: "POST",
    headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: phone, type: "text", text: { preview_url: false, body } }),
  }));
  const result = await response.json().catch(() => ({})) as { messages?: Array<{ id?: string }> };
  if (!response.ok) throw new Error(`provider_delivery_${response.status}`);
  return result.messages?.[0]?.id || "";
}

export async function POST(request: Request) {
  await ensureSchema();
  const authorization = await authorizeWorkspace("whatsapp:write", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const organizationId = authorization.organization.id;
  const rateLimit = await consumeRateLimit({
    action: "whatsapp-send",
    identity: `${organizationId}:${authorization.user.email}:${clientAddress(request)}`,
    limit: 20,
    windowSeconds: 60,
  });
  if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 32 * 1024) return Response.json({ error: "Solicitação muito grande." }, { status: 413 });
  const payload = await request.json() as Record<string, unknown>;
  const connectionId = Number(payload.connectionId);
  const leadId = Number(payload.leadId) || null;
  const importedLeadId = Number(payload.importedLeadId) || null;
  const body = text(payload.body);
  if (!connectionId || (!leadId && !importedLeadId) || !body) return Response.json({ error: "Selecione uma conexão, um lead e escreva a mensagem." }, { status: 400 });
  if (body.length > 4096) return Response.json({ error: "A mensagem ultrapassa o limite de 4.096 caracteres." }, { status: 400 });

  const db = getDb();
  const connection = (await db.select().from(whatsappConnections).where(and(eq(whatsappConnections.organizationId, organizationId), eq(whatsappConnections.id, connectionId))).limit(1))[0];
  if (!connection || connection.status === "Inativa") return Response.json({ error: "Conexão do WhatsApp indisponível." }, { status: 404 });
  const lead = leadId ? (await db.select().from(leads).where(and(eq(leads.organizationId, organizationId), eq(leads.id, leadId))).limit(1))[0] : null;
  const imported = importedLeadId ? (await db.select().from(importedLeads).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.id, importedLeadId))).limit(1))[0] : null;
  const phone = cleanPhone(lead?.whatsapp || lead?.phone || imported?.whatsapp || imported?.phone);
  if (!phone) return Response.json({ error: "O lead não possui um WhatsApp válido." }, { status: 400 });

  const now = new Date().toISOString();
  const actor = authorization.user.email;
  try {
    const providerMessageId = await sendThroughProvider(connection, await decryptSecret(connection.secretCiphertext, connection.secretIv), phone, body);
    const [message] = await db.insert(whatsappMessages).values({ organizationId, connectionId, leadId, importedLeadId, providerMessageId, direction: "outbound", phone, body, status: "Enviada", sentBy: actor, sentAt: now }).returning();
    await db.insert(leadActivities).values({ organizationId, leadId, importedLeadId, type: "message_sent", channel: "whatsapp", actorEmail: actor, title: "Mensagem enviada pelo WhatsApp", detail: body.slice(0, 500), metadata: JSON.stringify({ messageId: message.id, provider: connection.provider }) });
    if (lead) {
      await db.update(leads).set({
        firstContact: lead.firstContact || toCentralDate(),
        lastContact: toCentralDate(),
        whatsappContactedAt: lead.whatsappContactedAt || now,
        whatsappLastMessageAt: now,
        whatsappMessageCount: sql`${leads.whatsappMessageCount} + 1`,
        status: lead.status === "Novo" ? "Contatado" : lead.status,
        updatedAt: now,
      }).where(and(eq(leads.organizationId, organizationId), eq(leads.id, lead.id)));
    }
    if (imported) {
      await db.update(importedLeads).set({ contactStatus: "Contatado", lastContact: toCentralDate(), updatedAt: now }).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.id, imported.id)));
      await db.insert(leadContactHistory).values({ organizationId, importedLeadId: imported.id, actor: authorization.user.displayName, oldStatus: imported.contactStatus, newStatus: "Contatado", note: "Mensagem enviada pela integração do WhatsApp" });
    }
    await db.update(whatsappConnections).set({ status: "Conectada", lastCheckedAt: now, lastError: "", updatedAt: now }).where(and(eq(whatsappConnections.organizationId, organizationId), eq(whatsappConnections.id, connection.id)));
    return Response.json({ record: message }, { status: 201 });
  } catch (error) {
    const incidentId = crypto.randomUUID();
    const reason = error instanceof Error ? error.message.slice(0, 100) : "unknown";
    console.error(JSON.stringify({ level: "error", event: "whatsapp_provider_failed", incidentId, provider: connection.provider, reason }));
    const detail = `Falha de entrega no provedor. Referência: ${incidentId}`;
    await db.insert(whatsappMessages).values({ organizationId, connectionId, leadId, importedLeadId, direction: "outbound", phone, body, status: "Falhou", sentBy: actor, sentAt: now, error: detail });
    await db.update(whatsappConnections).set({ status: "Erro", lastCheckedAt: now, lastError: detail, updatedAt: now }).where(and(eq(whatsappConnections.organizationId, organizationId), eq(whatsappConnections.id, connection.id)));
    return Response.json({ error: "Não foi possível entregar a mensagem pelo provedor.", incidentId }, { status: 502 });
  }
}
