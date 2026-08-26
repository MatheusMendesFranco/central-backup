import { getAccessConfig } from "@/db/runtime";
import { sameOriginRequest } from "@/lib/security/request";
import { expiredSessionCookie, revokeSessionCookie } from "@/lib/security/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (getAccessConfig().authMode !== "password") return Response.json({ error: "Logout local não habilitado." }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  await revokeSessionCookie(request.headers.get("cookie") || "");
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store", "Set-Cookie": expiredSessionCookie() } });
}
