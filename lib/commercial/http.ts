import { getRawDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { authorizeWorkspace, requestedOrganization } from "@/db/permissions";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { sameOriginRequest } from "@/lib/security/request";
import type { WorkspacePermission } from "@/lib/security/authorization";
import { CommercialError, fail, type CommercialContext } from "./context";

export async function readBody(request:Request):Promise<Record<string,unknown>> {
  if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) fail("JSON_REQUIRED","Envie um objeto JSON.",415);
  if(Number(request.headers.get("content-length")??0)>32768) fail("BODY_TOO_LARGE","Solicitação muito grande.",413);
  const reader=request.body?.getReader();
  if(!reader) fail("INVALID_JSON","Corpo da solicitação ausente.");
  const decoder=new TextDecoder(); let bytes=0; let source="";
  while(true) {
    const chunk=await reader.read();
    if(chunk.done) break;
    bytes+=chunk.value.byteLength;
    if(bytes>32768){await reader.cancel();fail("BODY_TOO_LARGE","Solicitação muito grande.",413);}
    source+=decoder.decode(chunk.value,{stream:true});
  }
  source+=decoder.decode();
  let value:unknown;
  try {value=JSON.parse(source);} catch {fail("INVALID_JSON","JSON inválido.");}
  if(!value || typeof value!=="object" || Array.isArray(value)) fail("INVALID_JSON","Envie um objeto JSON.");
  if(Object.hasOwn(value,"organizationId") || Object.hasOwn(value,"organization_id")) fail("TENANT_FROM_SESSION","A empresa é definida pela sessão, não pelo formulário.");
  return value as Record<string,unknown>;
}
export async function commercialRoute(request:Request,permission:WorkspacePermission,run:(ctx:CommercialContext)=>Promise<unknown>,status=200) {
  const headers={"Cache-Control":"private, no-store"};
  try {
    if(request.method!=="GET" && !sameOriginRequest(request)) fail("CSRF","Origem da solicitação não permitida.",403);
    await ensureSchema();
    const auth=await authorizeWorkspace(permission,requestedOrganization(request));
    if(!auth.allowed) return Response.json({error:auth.error,code:auth.status===401?"UNAUTHENTICATED":"FORBIDDEN"},{status:auth.status,headers});
    const limit=await consumeRateLimit({action:`commercial-${request.method}`,identity:`${auth.organization.id}:${auth.membership.id}`,limit:request.method==="GET"?180:60,windowSeconds:60});
    if(!limit.allowed) return rateLimitedResponse(limit);
    const ctx:CommercialContext={db:getRawDb(),organizationId:auth.organization.id,organizationStatus:auth.organization.status,
      membershipId:auth.membership.id,memberId:auth.member?.id??null,actorEmail:auth.user.email,permissions:new Set(auth.capabilities)};
    return Response.json({data:await run(ctx)},{status,headers});
  } catch(error) {
    if(error instanceof CommercialError) return Response.json({error:error.message,code:error.code},{status:error.status,headers});
    const incidentId=crypto.randomUUID();
    console.error(JSON.stringify({level:"error",event:"commercial_request_failed",incidentId}));
    return Response.json({error:"Não foi possível concluir a operação.",code:"INTERNAL_ERROR",incidentId},{status:500,headers});
  }
}
