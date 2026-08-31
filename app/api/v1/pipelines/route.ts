import { commercialRoute, readBody } from "@/lib/commercial/http";
import { createPipeline, listPipelines, reorderStage, saveStage, updatePipeline } from "@/lib/commercial/pipelines";
import { archiveStage } from "@/lib/commercial/deals";
import { fail } from "@/lib/commercial/context";
export const dynamic="force-dynamic";
export const GET=(request:Request)=>commercialRoute(request,"pipeline:read",listPipelines);
export const POST=(request:Request)=>commercialRoute(request,"settings:write",async ctx=>{
  const input=await readBody(request);
  if(input.action==="createStage") return saveStage(ctx,input);
  if(input.action && input.action!=="createPipeline") fail("INVALID_ACTION","Ação inválida.");
  return createPipeline(ctx,input);
},201);
export const PATCH=(request:Request)=>commercialRoute(request,"settings:write",async ctx=>{
  const input=await readBody(request);
  switch(input.action) {
    case "updatePipeline":case "archivePipeline":return updatePipeline(ctx,input);
    case "updateStage":return saveStage(ctx,input);
    case "reorderStage":return reorderStage(ctx,input);
    case "archiveStage":
      if(input.confirmed!==true) fail("CONFIRMATION_REQUIRED","Confirme o arquivamento.");
      return archiveStage(ctx,input);
    default:return fail("INVALID_ACTION","Ação inválida.");
  }
});
