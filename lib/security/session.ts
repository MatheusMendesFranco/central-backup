import { getRawDb } from "@/db";
import { getAccessConfig } from "@/db/runtime";
import { opaqueKey } from "./request";

export const SESSION_COOKIE = "central_session";
const SESSION_TTL_SECONDS = 12 * 60 * 60;

export type SessionUser = {
  displayName: string;
  email: string;
  fullName: string | null;
};

function cookieValue(header: string, name: string): string {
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

export function sessionExpiry(): string {
  return new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
}

export function sessionCookie(token: string, expiresAt: string): string {
  const secure = getAccessConfig().cookieSecure ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax${secure}; Expires=${new Date(expiresAt).toUTCString()}; Max-Age=${SESSION_TTL_SECONDS}`;
}

export function expiredSessionCookie(): string {
  const secure = getAccessConfig().cookieSecure ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax${secure}; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0`;
}

export async function userFromSessionCookie(cookieHeader: string): Promise<SessionUser | null> {
  const token = cookieValue(cookieHeader, SESSION_COOKIE);
  if (token.length !== 64) return null;
  const now = new Date().toISOString();
  const tokenHash = await sessionTokenHash(token);
  const row = await getRawDb().prepare(`
    SELECT a.email, a.display_name AS displayName
    FROM user_sessions s
    INNER JOIN user_accounts a ON a.email = s.user_email
    WHERE s.token_hash = ? AND s.expires_at > ? AND a.status = 'Ativo'
    LIMIT 1
  `).bind(tokenHash, now).first<{ email: string; displayName: string }>();
  if (!row?.email) return null;
  return { displayName: row.displayName || row.email, email: row.email, fullName: row.displayName || null };
}

export async function revokeSessionCookie(cookieHeader: string): Promise<void> {
  const token = cookieValue(cookieHeader, SESSION_COOKIE);
  if (token.length !== 64) return;
  await getRawDb().prepare("DELETE FROM user_sessions WHERE token_hash = ?").bind(await sessionTokenHash(token)).run();
}
