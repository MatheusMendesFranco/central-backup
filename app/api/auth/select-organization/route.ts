import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getRawDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { writeSecurityAudit } from "@/lib/security/audit";
import { sameOriginRequest } from "@/lib/security/request";
import { setSessionOrganization } from "@/lib/security/session";

export const dynamic = "force-dynamic";

async function availableOrganizations(email: string) {
  const rows = await getRawDb().prepare(`
    SELECT o.id, o.name, o.slug, m.role
    FROM organization_members m
    INNER JOIN organizations o ON o.id = m.organization_id
    WHERE m.user_email = ? AND m.status = 'Ativo' AND o.status = 'Ativa'
    ORDER BY o.name ASC
  `).bind(email).all<{ id: string; name: string; slug: string; role: string }>();
  return rows.results as Array<{ id: string; name: string; slug: string; role: string }>;
}

export async function GET() {
  await ensureSchema();
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: "Sua sessão expirou." }, { status: 401 });
  if (user.mustChangePassword) return Response.json({ error: "Troque a senha temporária antes de continuar." }, { status: 403 });
  return Response.json({ organizations: await availableOrganizations(user.email), activeOrganizationId: user.activeOrganizationId || "" }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  await ensureSchema();
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: "Sua sessão expirou." }, { status: 401 });
  if (user.mustChangePassword) return Response.json({ error: "Troque a senha temporária antes de continuar." }, { status: 403 });
  const payload = await request.json().catch(() => null) as { organizationId?: unknown } | null;
  const organizationId = typeof payload?.organizationId === "string" ? payload.organizationId.trim() : "";
  const available = await availableOrganizations(user.email);
  const organization = available.find((item) => item.id === organizationId);
  if (!organization) return Response.json({ error: "Esta empresa não está disponível para sua conta." }, { status: 403 });
  if (!await setSessionOrganization(request.headers.get("cookie") || "", organizationId)) return Response.json({ error: "Sua sessão expirou." }, { status: 401 });
  await writeSecurityAudit({ request, organizationId, actor: user.displayName, actorEmail: user.email, action: "auth.tenant.selected", entity: "organization", detail: "Empresa ativa da sessão alterada." });
  return Response.json({ ok: true, destination: "/" });
}
