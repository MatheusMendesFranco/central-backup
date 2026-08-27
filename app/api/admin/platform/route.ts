import { getDb, getRawDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { organizationInvitations, organizations } from "@/db/schema";
import { PLATFORM_ORGANIZATION_ID, writeSecurityAudit } from "@/lib/security/audit";
import { permissionsForRole } from "@/lib/security/authorization";
import { getPlatformAdministrator } from "@/lib/security/platform-admin";
import { normalizeEmail, opaqueKey, sameOriginRequest } from "@/lib/security/request";
import { setSessionOrganization } from "@/lib/security/session";

export const dynamic = "force-dynamic";

async function denied() {
  return Response.json({ error: "Acesso restrito à administração da Nexus." }, { status: 403 });
}

export async function GET() {
  await ensureSchema();
  const administrator = await getPlatformAdministrator();
  if (!administrator) return denied();
  const db = getRawDb();
  const now = new Date().toISOString();
  const [companyRows, grantRows, auditRows, sessionCount, failedLogins, pendingResets] = await Promise.all([
    db.prepare(`
      SELECT o.id, o.name, o.slug, o.status, o.plan, o.owner_email AS ownerEmail,
             o.deployment_stage AS deploymentStage, o.suspended_at AS suspendedAt,
             count(m.id) AS userCount,
             sum(CASE WHEN m.status = 'Ativo' THEN 1 ELSE 0 END) AS activeUserCount
      FROM organizations o
      LEFT JOIN organization_members m ON m.organization_id = o.id
      WHERE o.id <> ?
      GROUP BY o.id
      ORDER BY o.name ASC
    `).bind(PLATFORM_ORGANIZATION_ID).all(),
    db.prepare(`
      SELECT g.id, g.organization_id AS organizationId, o.name AS organizationName,
             g.administrator_email AS administratorEmail, g.reason, g.approved_by AS approvedBy,
             g.expires_at AS expiresAt, g.revoked_at AS revokedAt, g.created_at AS createdAt
      FROM administrative_access_grants g
      INNER JOIN organizations o ON o.id = g.organization_id
      ORDER BY g.created_at DESC LIMIT 100
    `).all(),
    db.prepare(`
      SELECT id, organization_id AS organizationId, actor, actor_email AS actorEmail,
             action, entity, created_at AS createdAt
      FROM audit_logs
      ORDER BY created_at DESC LIMIT 80
    `).all(),
    db.prepare("SELECT count(*) AS count FROM user_sessions WHERE revoked_at = '' AND expires_at > ?").bind(now).first<{ count: number }>(),
    db.prepare("SELECT count(*) AS count FROM audit_logs WHERE action IN ('auth.login.failed','auth.login.blocked') AND created_at > datetime('now','-24 hours')").first<{ count: number }>(),
    db.prepare("SELECT count(*) AS count FROM password_reset_tokens WHERE used_at = '' AND expires_at > ?").bind(now).first<{ count: number }>(),
  ]);
  const companies = companyRows.results as Array<Record<string, unknown>>;
  const stats = {
    total: companies.length,
    active: companies.filter((company) => company.status === "Ativa").length,
    suspended: companies.filter((company) => company.status === "Suspensa").length,
    deploying: companies.filter((company) => company.deploymentStage === "Em implantação").length,
    activeSessions: Number(sessionCount?.count || 0),
    failedLogins24h: Number(failedLogins?.count || 0),
    pendingPasswordResets: Number(pendingResets?.count || 0),
  };
  return Response.json({ administrator: { displayName: administrator.displayName, email: administrator.email }, stats, companies, grants: grantRows.results, audit: auditRows.results, now }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  await ensureSchema();
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const administrator = await getPlatformAdministrator();
  if (!administrator) return denied();
  const payload = await request.json().catch(() => null) as Record<string, unknown> | null;
  const action = typeof payload?.action === "string" ? payload.action : "";
  const db = getRawDb();

  if (action === "createOrganization") {
    const name = typeof payload?.name === "string" ? payload.name.trim() : "";
    const slug = typeof payload?.slug === "string" ? payload.slug.trim().toLowerCase() : "";
    const plan = typeof payload?.plan === "string" ? payload.plan.trim() : "Essencial";
    if (name.length < 2 || name.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return Response.json({ error: "Informe nome e identificador válidos." }, { status: 400 });
    const id = crypto.randomUUID();
    try {
      await getDb().insert(organizations).values({ id, name, slug, plan: plan.slice(0, 60), status: "Ativa", deploymentStage: "Em implantação" });
    } catch {
      return Response.json({ error: "Já existe uma empresa com esse identificador." }, { status: 409 });
    }
    await writeSecurityAudit({ request, actor: administrator.displayName, actorEmail: administrator.email, action: "platform.organization.created", entity: "organization", detail: `Empresa ${name} criada.`, metadata: { organizationId: id, plan } });
    return Response.json({ ok: true, organizationId: id }, { status: 201 });
  }

  if (action === "updateOrganizationStatus") {
    const organizationId = typeof payload?.organizationId === "string" ? payload.organizationId : "";
    const status = payload?.status === "Suspensa" ? "Suspensa" : payload?.status === "Ativa" ? "Ativa" : "";
    if (!organizationId || organizationId === PLATFORM_ORGANIZATION_ID || !status || payload?.confirmed !== true) return Response.json({ error: "Confirme uma alteração de status válida." }, { status: 400 });
    const now = new Date().toISOString();
    const result = await db.prepare("UPDATE organizations SET status = ?, suspended_at = ?, updated_at = ? WHERE id = ?")
      .bind(status, status === "Suspensa" ? now : "", now, organizationId).run();
    if (Number(result.meta?.changes || 0) !== 1) return Response.json({ error: "Empresa não encontrada." }, { status: 404 });
    if (status === "Suspensa") {
      await db.prepare(`UPDATE user_sessions SET revoked_at = ? WHERE user_email IN (
        SELECT user_email FROM organization_members WHERE organization_id = ?
      ) AND revoked_at = ''`).bind(now, organizationId).run();
    }
    await writeSecurityAudit({ request, organizationId, actor: administrator.displayName, actorEmail: administrator.email, action: status === "Suspensa" ? "platform.organization.suspended" : "platform.organization.activated", entity: "organization", detail: `Empresa ${status.toLowerCase()}.` });
    return Response.json({ ok: true });
  }

  if (action === "inviteOrganizationAdministrator") {
    const organizationId = typeof payload?.organizationId === "string" ? payload.organizationId : "";
    const email = normalizeEmail(typeof payload?.email === "string" ? payload.email : "");
    if (!organizationId || !email.includes("@")) return Response.json({ error: "Informe empresa e e-mail válidos." }, { status: 400 });
    const organization = await db.prepare("SELECT id, status FROM organizations WHERE id = ? AND id <> ? LIMIT 1").bind(organizationId, PLATFORM_ORGANIZATION_ID).first<{ id: string; status: string }>();
    if (!organization) return Response.json({ error: "Empresa não encontrada." }, { status: 404 });
    const existing = await db.prepare("SELECT id FROM organization_members WHERE organization_id = ? AND user_email = ? AND status = 'Ativo' LIMIT 1").bind(organizationId, email).first();
    if (existing) return Response.json({ error: "Esse e-mail já administra a empresa." }, { status: 409 });
    const token = `${crypto.randomUUID()}${crypto.randomUUID().replaceAll("-", "")}`;
    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    await getDb().insert(organizationInvitations).values({
      id,
      organizationId,
      email,
      role: "Administrador",
      permissions: permissionsForRole("Administrador"),
      tokenHash: await opaqueKey("organization-invitation", token),
      invitedBy: administrator.email,
      expiresAt,
    });
    await writeSecurityAudit({ request, organizationId, actor: administrator.displayName, actorEmail: administrator.email, action: "platform.organization_admin.invited", entity: "organization_invitation", detail: `Primeiro administrador convidado para ${email}.` });
    const invitationUrl = new URL("/invite", request.url);
    invitationUrl.searchParams.set("token", token);
    return Response.json({ ok: true, invitationUrl: invitationUrl.toString(), expiresAt }, { status: 201 });
  }

  if (action === "enterOrganization") {
    const organizationId = typeof payload?.organizationId === "string" ? payload.organizationId : "";
    const grant = await db.prepare(`
      SELECT g.id, g.reason, g.expires_at AS expiresAt
      FROM administrative_access_grants g
      INNER JOIN organizations o ON o.id = g.organization_id
      WHERE g.organization_id = ? AND g.administrator_email = ? AND g.revoked_at = ''
        AND g.expires_at > ? AND o.status = 'Ativa'
      ORDER BY g.expires_at DESC LIMIT 1
    `).bind(organizationId, administrator.email, new Date().toISOString()).first<{ id: string; reason: string; expiresAt: string }>();
    if (!grant) return Response.json({ error: "Não existe autorização temporária válida para esta empresa." }, { status: 403 });
    if (!await setSessionOrganization(request.headers.get("cookie") || "", organizationId)) return Response.json({ error: "Sua sessão expirou." }, { status: 401 });
    await writeSecurityAudit({ request, organizationId, actor: administrator.displayName, actorEmail: administrator.email, action: "platform.tenant_access.started", entity: "administrative_access_grant", detail: "Acesso administrativo temporário iniciado.", metadata: { grantId: grant.id, expiresAt: grant.expiresAt } });
    return Response.json({ ok: true, destination: "/" });
  }

  return Response.json({ error: "Operação administrativa inválida." }, { status: 400 });
}
