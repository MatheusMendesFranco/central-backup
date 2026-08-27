import { getRawDb } from "@/db";
import { clientAddress, opaqueKey } from "./request";

export const PLATFORM_ORGANIZATION_ID = "org-central";

const forbiddenKeys = /password|senha|token|cookie|secret|document|content/i;

function safeMetadata(value: Record<string, unknown> | undefined): string {
  if (!value) return "{}";
  return JSON.stringify(Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !forbiddenKeys.test(key))
      .slice(0, 20)
      .map(([key, item]) => [key.slice(0, 80), String(item ?? "").slice(0, 500)]),
  ));
}

export async function writeSecurityAudit(input: {
  request?: Request | null;
  organizationId?: string;
  actor?: string;
  actorEmail?: string;
  action: string;
  entity: string;
  detail?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const request = input.request || null;
  const address = request ? clientAddress(request) : "";
  const ipHash = address ? await opaqueKey("central-audit-ip", address) : "";
  await getRawDb().prepare(`
    INSERT INTO audit_logs (
      organization_id, actor, actor_email, action, entity, detail, request_id, ip_hash, metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    input.organizationId || PLATFORM_ORGANIZATION_ID,
    (input.actor || input.actorEmail || "Sistema").slice(0, 160),
    (input.actorEmail || "").trim().toLowerCase().slice(0, 320),
    input.action.slice(0, 100),
    input.entity.slice(0, 100),
    (input.detail || "").slice(0, 1000),
    request?.headers.get("x-request-id")?.slice(0, 100) || "",
    ipHash,
    safeMetadata(input.metadata),
  ).run();
}
