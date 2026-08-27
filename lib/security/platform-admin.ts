import { getChatGPTUser, type ChatGPTUser } from "@/app/chatgpt-auth";
import { getRawDb } from "@/db";

export async function getPlatformAdministrator(): Promise<ChatGPTUser | null> {
  const user = await getChatGPTUser();
  if (!user || user.mustChangePassword) return null;
  const membership = await getRawDb().prepare(`
    SELECT m.id
    FROM organization_members m
    INNER JOIN organizations o ON o.id = m.organization_id
    INNER JOIN user_accounts a ON a.email = m.user_email
    WHERE m.user_email = ?
      AND m.status = 'Ativo'
      AND m.platform_admin = 1
      AND o.status = 'Ativa'
      AND a.status = 'Ativo'
    LIMIT 1
  `).bind(user.email).first();
  return membership ? user : null;
}
