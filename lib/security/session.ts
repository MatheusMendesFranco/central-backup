import { getRawDb } from "@/db";
import { getAccessConfig } from "@/db/runtime";
import { opaqueKey } from "./request";

export const SESSION_COOKIE = "central_session";
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const REMEMBERED_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const SESSION_IDLE_SECONDS = 2 * 60 * 60;
const REMEMBERED_SESSION_IDLE_SECONDS = 7 * 24 * 60 * 60;

export type SessionUser = {
  displayName: string;
  email: string;
  fullName: string | null;
  activeOrganizationId: string;
  mustChangePassword: boolean;
  sessionId: string;
};

export function cookieValue(header: string, name: string): string {
  for (const item of header.split(";")) {
    const [key, ...parts] = item.trim().split("=");
    if (key === name) return decodeURIComponent(parts.join("="));
  }
  return "";
}

export async function sessionTokenHash(token: string): Promise<string> {
  return opaqueKey("central-session", token);
}

export function newSessionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function sessionExpiry(remembered = false): string {
  const seconds = remembered ? REMEMBERED_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS;
  return new Date(Date.now() + seconds * 1000).toISOString();
}

export function sessionCookie(token: string, expiresAt: string, remembered = false): string {
  const secure = getAccessConfig().cookieSecure ? "; Secure" : "";
  const maxAge = remembered ? REMEMBERED_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS;
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax${secure}; Expires=${new Date(expiresAt).toUTCString()}; Max-Age=${maxAge}`;
}

export function expiredSessionCookie(): string {
  const secure = getAccessConfig().cookieSecure ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax${secure}; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0`;
}

export async function userAgentHash(value: string): Promise<string> {
  return value ? opaqueKey("central-user-agent", value.slice(0, 512)) : "";
}

function timestampMillis(value: string): number {
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? `${value.replace(" ", "T")}Z`
    : value;
  return Date.parse(normalized);
}

export async function userFromSessionCookie(cookieHeader: string): Promise<SessionUser | null> {
  const token = cookieValue(cookieHeader, SESSION_COOKIE);
  if (token.length !== 64) return null;
  const now = new Date();
  const tokenHash = await sessionTokenHash(token);
  const row = await getRawDb().prepare(`
    SELECT s.id AS sessionId,
           s.active_organization_id AS activeOrganizationId,
           s.remembered AS remembered,
           s.last_seen_at AS lastSeenAt,
           a.email,
           a.display_name AS displayName,
           a.must_change_password AS mustChangePassword
    FROM user_sessions s
    INNER JOIN user_accounts a ON a.email = s.user_email
    WHERE s.token_hash = ?
      AND s.expires_at > ?
      AND s.revoked_at = ''
      AND a.status = 'Ativo'
      AND s.password_version = a.password_version
    LIMIT 1
  `).bind(tokenHash, now.toISOString()).first<{
    sessionId: string;
    activeOrganizationId: string;
    remembered: number;
    lastSeenAt: string;
    email: string;
    displayName: string;
    mustChangePassword: number;
  }>();
  if (!row?.email) return null;

  const idleSeconds = row.remembered ? REMEMBERED_SESSION_IDLE_SECONDS : SESSION_IDLE_SECONDS;
  const lastSeenAt = timestampMillis(row.lastSeenAt);
  if (!Number.isFinite(lastSeenAt) || lastSeenAt <= now.getTime() - idleSeconds * 1000) {
    await getRawDb().prepare("UPDATE user_sessions SET revoked_at = ? WHERE id = ?").bind(now.toISOString(), row.sessionId).run();
    return null;
  }
  if (now.getTime() - lastSeenAt > 5 * 60 * 1000) {
    await getRawDb().prepare("UPDATE user_sessions SET last_seen_at = ? WHERE id = ?").bind(now.toISOString(), row.sessionId).run();
  }
  return {
    displayName: row.displayName || row.email,
    email: row.email,
    fullName: row.displayName || null,
    activeOrganizationId: row.activeOrganizationId || "",
    mustChangePassword: Boolean(row.mustChangePassword),
    sessionId: row.sessionId,
  };
}

export async function sessionIdFromCookie(cookieHeader: string): Promise<string> {
  const token = cookieValue(cookieHeader, SESSION_COOKIE);
  if (token.length !== 64) return "";
  const row = await getRawDb().prepare("SELECT id FROM user_sessions WHERE token_hash = ? AND revoked_at = '' LIMIT 1")
    .bind(await sessionTokenHash(token)).first<{ id: string }>();
  return row?.id || "";
}

export async function setSessionOrganization(cookieHeader: string, organizationId: string): Promise<boolean> {
  const sessionId = await sessionIdFromCookie(cookieHeader);
  if (!sessionId) return false;
  const result = await getRawDb().prepare("UPDATE user_sessions SET active_organization_id = ?, last_seen_at = ? WHERE id = ? AND revoked_at = ''")
    .bind(organizationId, new Date().toISOString(), sessionId).run();
  return Number(result.meta?.changes || 0) === 1;
}

export async function revokeSessionCookie(cookieHeader: string): Promise<void> {
  const token = cookieValue(cookieHeader, SESSION_COOKIE);
  if (token.length !== 64) return;
  await getRawDb().prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE token_hash = ? AND revoked_at = ''")
    .bind(await sessionTokenHash(token)).run();
}

export async function revokeUserSessions(userEmail: string, exceptSessionId = ""): Promise<void> {
  if (exceptSessionId) {
    await getRawDb().prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_email = ? AND id <> ? AND revoked_at = ''")
      .bind(userEmail, exceptSessionId).run();
    return;
  }
  await getRawDb().prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_email = ? AND revoked_at = ''")
    .bind(userEmail).run();
}
