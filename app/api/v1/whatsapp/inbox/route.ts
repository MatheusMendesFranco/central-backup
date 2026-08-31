import { and, asc, eq, gt } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { authorizeWorkspace, requestedOrganization } from "@/db/permissions";
import { whatsappWebhookInbox } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await ensureSchema();
  const authorization = await authorizeWorkspace("whatsapp:read", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
  const afterValue = new URL(request.url).searchParams.get("after") || "";
  const after = Number.isFinite(Date.parse(afterValue)) ? new Date(afterValue).toISOString() : new Date().toISOString();
  const events = await getDb().select({ id: whatsappWebhookInbox.id, senderName: whatsappWebhookInbox.senderName, senderPhone: whatsappWebhookInbox.senderPhone, messageBody: whatsappWebhookInbox.messageBody, processedAt: whatsappWebhookInbox.processedAt })
    .from(whatsappWebhookInbox)
    .where(and(eq(whatsappWebhookInbox.organizationId, authorization.organization.id), eq(whatsappWebhookInbox.status, "Processado"), gt(whatsappWebhookInbox.processedAt, after)))
    .orderBy(asc(whatsappWebhookInbox.processedAt)).limit(20);
  return Response.json({ events, latestAt: events.at(-1)?.processedAt || after }, { headers: { "Cache-Control": "private, no-store" } });
}
