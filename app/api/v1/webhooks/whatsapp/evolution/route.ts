import { and, eq, or } from "drizzle-orm";
import { toCentralDate } from "@/app/timezone";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import {
  auditLogs,
  importedLeads,
  leadActivities,
  leadPipelineLinks,
  leads,
  pipelineStages,
  tasks,
  whatsappAutomationRules,
  whatsappConnections,
  whatsappMessages,
  whatsappWebhookInbox,
} from "@/db/schema";
import { clientAddress, opaqueKey, safeSecretEqual } from "@/lib/security/request";
import { normalizeEvolutionInbound } from "@/lib/whatsapp/evolution-webhook";

export const dynamic = "force-dynamic";

const MAX_WEBHOOK_SIZE = 64 * 1024;
const text = (value: string | null) => value?.trim() || "";

export async function POST(request: Request) {
  await ensureSchema();
  const connectionId = Number(new URL(request.url).searchParams.get("connection") || 0);
  const authorization = text(request.headers.get("authorization"));
  const secret = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7).trim() : text(request.headers.get("x-webhook-secret"));
  if (!connectionId || !secret) return Response.json({ error: "Webhook não autorizado." }, { status: 401 });
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_WEBHOOK_SIZE) return Response.json({ error: "Evento muito grande." }, { status: 413 });

  const db = getDb();
  const connection = (await db.select().from(whatsappConnections).where(and(eq(whatsappConnections.id, connectionId), eq(whatsappConnections.provider, "evolution"))).limit(1))[0];
  if (!connection || connection.status === "Inativa") return Response.json({ error: "Webhook não autorizado." }, { status: 401 });
  const rule = (await db.select().from(whatsappAutomationRules).where(and(eq(whatsappAutomationRules.organizationId, connection.organizationId), eq(whatsappAutomationRules.connectionId, connectionId))).limit(1))[0];
  const receivedHash = await opaqueKey("whatsapp-webhook", connection.organizationId, String(connectionId), secret);
  if (!rule?.enabled || !rule.webhookSecretHash || !await safeSecretEqual(receivedHash, rule.webhookSecretHash)) return Response.json({ error: "Webhook não autorizado." }, { status: 401 });
  const rateLimit = await consumeRateLimit({ action: "whatsapp-webhook", identity: `${connection.organizationId}:${connectionId}:${clientAddress(request)}`, limit: 600, windowSeconds: 60 });
  if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);

  const raw = await request.text();
  if (raw.length > MAX_WEBHOOK_SIZE) return Response.json({ error: "Evento muito grande." }, { status: 413 });
  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
    payload = parsed as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Evento inválido." }, { status: 400 });
  }
  const inbound = normalizeEvolutionInbound(payload);
  if (!inbound) return Response.json({ accepted: true, ignored: true }, { status: 202 });
  const organizationId = connection.organizationId;
  const now = new Date().toISOString();
  const inboxId = crypto.randomUUID();
  const payloadDigest = await opaqueKey("whatsapp-payload", raw);
  const [inserted] = await db.insert(whatsappWebhookInbox).values({
    id: inboxId,
    organizationId,
    connectionId,
    providerEventId: inbound.eventId,
    eventType: inbound.eventType,
    senderKey: inbound.senderKey,
    senderPhone: inbound.senderPhone,
    senderName: inbound.senderName,
    messageBody: inbound.body,
    payloadDigest,
    status: "Recebido",
    receivedAt: now,
  }).onConflictDoNothing().returning({ id: whatsappWebhookInbox.id });
  if (!inserted) {
    const existing = (await db.select({ status: whatsappWebhookInbox.status }).from(whatsappWebhookInbox).where(and(eq(whatsappWebhookInbox.organizationId, organizationId), eq(whatsappWebhookInbox.connectionId, connectionId), eq(whatsappWebhookInbox.providerEventId, inbound.eventId))).limit(1))[0];
    if (existing?.status !== "Falhou") return Response.json({ accepted: true, duplicate: true }, { status: 202 });
  }
  const eventRecordId = inserted?.id || (await db.select({ id: whatsappWebhookInbox.id }).from(whatsappWebhookInbox).where(and(eq(whatsappWebhookInbox.organizationId, organizationId), eq(whatsappWebhookInbox.connectionId, connectionId), eq(whatsappWebhookInbox.providerEventId, inbound.eventId))).limit(1))[0]?.id;
  if (!eventRecordId) return Response.json({ error: "Não foi possível registrar o evento." }, { status: 500 });

  try {
    let imported = (await db.select().from(importedLeads).where(and(eq(importedLeads.organizationId, organizationId), or(eq(importedLeads.whatsapp, inbound.senderPhone), eq(importedLeads.phone, inbound.senderPhone)))).limit(1))[0] || null;
    if (rule.createLead && !imported) {
      [imported] = await db.insert(importedLeads).values({ organizationId, name: inbound.senderName, phone: inbound.senderPhone, whatsapp: inbound.senderPhone, source: "WhatsApp", responsible: rule.responsible, contactStatus: "Mensagem recebida", lastContact: toCentralDate(), notes: "Criado automaticamente por mensagem recebida." }).returning();
    }

    let pipelineLead = (await db.select().from(leads).where(and(eq(leads.organizationId, organizationId), or(eq(leads.whatsapp, inbound.senderPhone), eq(leads.phone, inbound.senderPhone)))).limit(1))[0] || null;
    if (rule.createOpportunity && !pipelineLead) {
      const requestedStage = rule.pipelineStageId ? (await db.select().from(pipelineStages).where(and(eq(pipelineStages.organizationId, organizationId), eq(pipelineStages.id, rule.pipelineStageId))).limit(1))[0] : null;
      const firstStage = requestedStage || (await db.select().from(pipelineStages).where(eq(pipelineStages.organizationId, organizationId)).orderBy(pipelineStages.position).limit(1))[0] || null;
      [pipelineLead] = await db.insert(leads).values({ organizationId, name: inbound.senderName, phone: inbound.senderPhone, whatsapp: inbound.senderPhone, source: "WhatsApp", responsible: rule.responsible, status: firstStage?.name || "Novo", pipelineStageId: firstStage?.id || null, probability: firstStage?.probability || 0, firstContact: toCentralDate(), lastContact: toCentralDate(), whatsappContactedAt: now, whatsappLastMessageAt: now, whatsappMessageCount: 1, notes: "Oportunidade criada automaticamente por mensagem recebida." }).returning();
      if (imported) {
        await db.insert(leadPipelineLinks).values({ organizationId, importedLeadId: imported.id, pipelineLeadId: pipelineLead.id }).onConflictDoNothing();
        await db.update(importedLeads).set({ pipelineLeadId: pipelineLead.id, updatedAt: now }).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.id, imported.id)));
      }
    } else if (pipelineLead) {
      await db.update(leads).set({ lastContact: toCentralDate(), whatsappLastMessageAt: now, whatsappMessageCount: pipelineLead.whatsappMessageCount + 1, updatedAt: now }).where(and(eq(leads.organizationId, organizationId), eq(leads.id, pipelineLead.id)));
    }

    if (rule.createFollowup) {
      const marker = `Evento WhatsApp ${eventRecordId}`;
      const existingTask = (await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.organizationId, organizationId), eq(tasks.description, marker))).limit(1))[0];
      if (!existingTask) await db.insert(tasks).values({ organizationId, title: `Follow-up WhatsApp: ${inbound.senderName}`, description: marker, responsible: rule.responsible, dueDate: toCentralDate(new Date(Date.now() + rule.followupDelayMinutes * 60_000)), priority: "Alta", status: "A fazer", leadId: pipelineLead?.id || null, updatedBy: "Automação WhatsApp" });
    }

    const existingMessage = (await db.select({ id: whatsappMessages.id }).from(whatsappMessages).where(and(eq(whatsappMessages.organizationId, organizationId), eq(whatsappMessages.connectionId, connectionId), eq(whatsappMessages.providerMessageId, inbound.eventId))).limit(1))[0];
    if (!existingMessage) await db.insert(whatsappMessages).values({ organizationId, connectionId, leadId: pipelineLead?.id || null, importedLeadId: imported?.id || null, providerMessageId: inbound.eventId, direction: "inbound", phone: inbound.senderPhone, body: inbound.body, status: "Recebida", sentBy: inbound.senderName, sentAt: now });
    await db.insert(leadActivities).values({ organizationId, leadId: pipelineLead?.id || null, importedLeadId: imported?.id || null, type: "message_received", channel: "whatsapp", actorEmail: "automation@system", title: "Mensagem recebida pelo WhatsApp", detail: inbound.body.slice(0, 500), metadata: JSON.stringify({ connectionId, eventId: inbound.eventId }) });
    await db.insert(auditLogs).values({ organizationId, actor: "Automação WhatsApp", actorEmail: "automation@system", action: "whatsapp.webhook.processed", entity: "whatsapp_webhook_inbox", recordId: null, detail: "Mensagem recebida processada conforme a regra da empresa.", metadataJson: JSON.stringify({ eventRecordId, connectionId, createdLead: Boolean(imported), createdOpportunity: Boolean(pipelineLead), followup: rule.createFollowup }) });
    await db.update(whatsappWebhookInbox).set({ status: "Processado", processedAt: now, error: "" }).where(eq(whatsappWebhookInbox.id, eventRecordId));
    await db.update(whatsappAutomationRules).set({ lastEventAt: now, updatedAt: now }).where(and(eq(whatsappAutomationRules.organizationId, organizationId), eq(whatsappAutomationRules.id, rule.id)));
    return Response.json({ accepted: true }, { status: 202 });
  } catch {
    const incidentId = crypto.randomUUID();
    await db.update(whatsappWebhookInbox).set({ status: "Falhou", error: incidentId, processedAt: now }).where(eq(whatsappWebhookInbox.id, eventRecordId));
    console.error(JSON.stringify({ level: "error", event: "whatsapp_webhook_processing_failed", incidentId, connectionId }));
    return Response.json({ error: "O evento foi registrado, mas não pôde ser processado.", incidentId }, { status: 500 });
  }
}
