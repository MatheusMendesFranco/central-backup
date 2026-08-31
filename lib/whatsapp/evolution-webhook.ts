export type EvolutionInboundMessage = {
  eventId: string;
  eventType: string;
  senderKey: string;
  senderPhone: string;
  senderName: string;
  body: string;
};

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

export function normalizeEvolutionInbound(payload: Record<string, unknown>): EvolutionInboundMessage | null {
  const eventType = text(payload.event).toLowerCase().replaceAll("_", ".");
  if (eventType !== "messages.upsert" && eventType !== "message.upsert") return null;
  const data = payload.data as Record<string, unknown> | undefined;
  const key = data?.key as Record<string, unknown> | undefined;
  if (!data || !key || key.fromMe === true) return null;
  const senderKey = text(key.remoteJid);
  if (!senderKey || senderKey.endsWith("@g.us") || senderKey.endsWith("@broadcast")) return null;
  const eventId = text(key.id);
  if (!eventId) return null;
  const phoneCandidate = senderKey.endsWith("@s.whatsapp.net") ? senderKey.split("@")[0] : "";
  const senderPhone = phoneCandidate.replace(/\D/g, "");
  if (senderPhone.length < 8 || senderPhone.length > 20) return null;
  const message = data.message as Record<string, unknown> | undefined;
  const extended = message?.extendedTextMessage as Record<string, unknown> | undefined;
  const image = message?.imageMessage as Record<string, unknown> | undefined;
  const document = message?.documentMessage as Record<string, unknown> | undefined;
  const body = (text(message?.conversation) || text(extended?.text) || text(image?.caption) || text(document?.caption) || "[Mídia recebida]").slice(0, 4096);
  return {
    eventId,
    eventType: "messages.upsert",
    senderKey: senderKey.slice(0, 200),
    senderPhone,
    senderName: (text(data.pushName) || `WhatsApp ${senderPhone.slice(-4)}`).slice(0, 120),
    body,
  };
}
