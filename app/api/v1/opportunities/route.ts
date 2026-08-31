import { commercialRoute, readBody } from "@/lib/commercial/http";
import { createDeal, listDeals, moveDeal, pipelineSummary, timeline, updateDeal } from "@/lib/commercial/deals";
import { fail, integer, text } from "@/lib/commercial/context";
export const dynamic="force-dynamic";
export const GET=(request:Request)=>commercialRoute(request,"commercial:read",ctx=>{
  const params=new URL(request.url).searchParams;
  switch(params.get("view")) {
    case "summary":return pipelineSummary(ctx,text(params.get("pipelineId"),80));
    case "timeline":return timeline(ctx,integer(params.get("id")));
    case null:case "list":return listDeals(ctx,params);
    default:return fail("INVALID_VIEW","Visão inválida.");
  }
});
export const POST=(request:Request)=>commercialRoute(request,"commercial:write",async ctx=>{
  const key=request.headers.get("idempotency-key")??"";
  if(!/^[a-zA-Z0-9_-]{8,100}$/.test(key)) fail("IDEMPOTENCY_REQUIRED","Envie uma chave de idempotência válida.");
  return createDeal(ctx,await readBody(request),key);
},201);
export const PATCH=(request:Request)=>commercialRoute(request,"commercial:read",async ctx=>{
  const input=await readBody(request);
  if(input.action==="move") return moveDeal(ctx,input);
  if(input.action==="update") return updateDeal(ctx,input);
  return fail("INVALID_ACTION","Ação inválida.");
});
