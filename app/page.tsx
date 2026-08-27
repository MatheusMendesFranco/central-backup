import { redirect } from "next/navigation";
import { chatGPTSignOutPath, requireChatGPTUser } from "./chatgpt-auth";
import CentralClient from "./central-client";
import { getRawDb } from "@/db";
import { getAccessConfig } from "@/db/runtime";
import { PLATFORM_ORGANIZATION_ID } from "@/lib/security/audit";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await requireChatGPTUser("/");
  if (getAccessConfig().authMode === "password") {
    const memberships = await getRawDb().prepare(`
      SELECT m.organization_id AS organizationId, m.platform_admin AS platformAdmin
      FROM organization_members m
      INNER JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_email = ? AND m.status = 'Ativo' AND o.status = 'Ativa'
    `).bind(user.email).all<{ organizationId: string; platformAdmin: number }>();
    const membershipRows = memberships.results as Array<{ organizationId: string; platformAdmin: number }>;
    const platformAdmin = membershipRows.some((membership) => Boolean(membership.platformAdmin));
    if (platformAdmin && (!user.activeOrganizationId || user.activeOrganizationId === PLATFORM_ORGANIZATION_ID)) redirect("/admin");
    if (platformAdmin && user.activeOrganizationId && user.activeOrganizationId !== PLATFORM_ORGANIZATION_ID) {
      const grant = await getRawDb().prepare(`
        SELECT id FROM administrative_access_grants
        WHERE organization_id = ? AND administrator_email = ? AND revoked_at = '' AND expires_at > ?
        LIMIT 1
      `).bind(user.activeOrganizationId, user.email, new Date().toISOString()).first();
      if (!grant) redirect("/admin");
    }
    const activeMembership = membershipRows.some((membership) => membership.organizationId === user.activeOrganizationId);
    if (!platformAdmin && user.activeOrganizationId && !activeMembership) redirect(membershipRows.length ? "/select-organization" : "/access-unavailable");
    if (!user.activeOrganizationId && membershipRows.length > 1) redirect("/select-organization");
    if (!user.activeOrganizationId && membershipRows.length === 1) redirect("/select-organization");
    if (!user.activeOrganizationId && membershipRows.length === 0) redirect("/access-unavailable");
  }
  return (
    <CentralClient
      initialUser={user.displayName}
      initialEmail={user.email}
      passwordAuth={getAccessConfig().authMode === "password"}
      chatGPTSignOutUrl={chatGPTSignOutPath("/")}
    />
  );
}
