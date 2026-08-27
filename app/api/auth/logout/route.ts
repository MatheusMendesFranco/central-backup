import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getAccessConfig } from "@/db/runtime";
import { writeSecurityAudit } from "@/lib/security/audit";
import { sameOriginRequest } from "@/lib/security/request";
import { expiredSessionCookie, revokeSessionCookie } from "@/lib/security/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (getAccessConfig().authMode !== "password") return Response.json({ error: "Logout local não habilitado." }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  const user = await getChatGPTUser();
  await revokeSessionCookie(request.headers.get("cookie") || "");
  if (user) await writeSecurityAudit({ request, actor: user.displayName, actorEmail: user.email, action: "auth.logout", entity: "user_session", detail: "Sessão encerrada pelo usuário." });
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store", "Set-Cookie": expiredSessionCookie() } });
}
