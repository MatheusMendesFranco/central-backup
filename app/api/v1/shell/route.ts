import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { authorizeWorkspace, requestedOrganization } from "@/db/permissions";
import { settings } from "@/db/schema";

export const dynamic = "force-dynamic";

const SAFE_SETTING_KEYS = [
  "companyName",
  "branding.logoUrl",
  "branding.primaryColor",
  "branding.secondaryColor",
  "branding.theme",
  "regional.currency",
  "regional.locale",
  "regional.timezone",
  "regional.dateFormat",
] as const;

const safeColor = (value: string, fallback: string) => /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;

export async function GET(request: Request) {
  await ensureSchema();
  const authorization = await authorizeWorkspace("workspace:read", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });

  const capabilities = new Set(authorization.capabilities);
  const rows = capabilities.has("settings:read")
    ? await getDb().select().from(settings).where(and(eq(settings.organizationId, authorization.organization.id), inArray(settings.key, SAFE_SETTING_KEYS)))
    : [];
  const values = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  const theme = values["branding.theme"] === "light" ? "light" : "dark";

  return Response.json({
    currentOrganization: authorization.organization,
    availableOrganizations: authorization.availableOrganizations,
    currentMembership: {
      id: authorization.membership.id,
      role: authorization.membership.role,
      status: authorization.membership.status,
    },
    capabilities: authorization.capabilities,
    platformAdmin: authorization.platformAdmin,
    temporaryAdministrativeAccess: authorization.temporaryAdministrativeAccess,
    branding: {
      displayName: values.companyName || authorization.organization.name,
      logoUrl: values["branding.logoUrl"] || "",
      primaryColor: safeColor(values["branding.primaryColor"] || "", "#3478ff"),
      secondaryColor: safeColor(values["branding.secondaryColor"] || "", "#8b5cf6"),
      theme,
    },
    regional: {
      currency: values["regional.currency"] || "BRL",
      locale: values["regional.locale"] || "pt-BR",
      timezone: values["regional.timezone"] || "America/Sao_Paulo",
      dateFormat: values["regional.dateFormat"] || "dd/MM/yyyy",
    },
    syncedAt: new Date().toISOString(),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
