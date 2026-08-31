import { parseAmountToMinor, isSupportedCurrency } from "@/db/money";
import { validateTransition } from "@/db/pipeline";
import { opaqueKey } from "@/lib/security/request";
import { atomic, audit, fail, integer, one, optionalId, query, requireCapability, rows, text, type CommercialContext, type Query } from "./context";
import { getPipeline, getStage, stageView, type StageRow } from "./pipelines";

export type DealRow = {
  id: number; organization_id: string; pipeline_id: string; stage_id: number; title: string; version: number;
  account_id: number | null; primary_contact_id: number | null; owner_id: number | null;
  amount_minor: number; currency: string; probability: number; expected_close_date: string;
  outcome: "open" | "won" | "lost"; lost_reason_id: number | null; closed_at: string;
  source: string; stage_entered_at: string; created_at: string; owner_name?: string;
};
export const dealView = (d: DealRow) => ({
  id:d.id, title:d.title, pipelineId:d.pipeline_id, stageId:d.stage_id, version:d.version,
  accountId:d.account_id, primaryContactId:d.primary_contact_id, ownerId:d.owner_id, ownerName:d.owner_name ?? "",
  amountMinor:d.amount_minor, currency:d.currency, probability:d.probability, expectedCloseDate:d.expected_close_date,
  outcome:d.outcome, lostReasonId:d.lost_reason_id, source:d.source, stageEnteredAt:d.stage_entered_at,
});
const joinedDeals = "SELECT d.*, m.name AS owner_name FROM deals d LEFT JOIN team_members m ON m.organization_id=d.organization_id AND m.id=d.owner_id";
export async function getDeal(ctx: CommercialContext, id: number) {
  const d = await one<DealRow>(ctx,query(`${joinedDeals} WHERE d.organization_id=? AND d.id=?`,ctx.organizationId,id));
  if (!d) fail("DEAL_NOT_FOUND","Negociação não encontrada nesta empresa.",404);
  return d;
}
export async function listDeals(ctx: CommercialContext, params: URLSearchParams) {
  requireCapability(ctx,"commercial:read");
  requireCapability(ctx,"pipeline:read");
  const pipelineId=text(params.get("pipelineId") ?? "",80);
  await getPipeline(ctx,pipelineId);
  const outcome=params.get("outcome") ?? "open";
  if (!["all","open","won","lost"].includes(outcome)) fail("INVALID_OUTCOME","Resultado inválido.");
  const limit=integer(params.get("limit") ?? 50,1,100);
  const cursor=params.has("cursor") ? integer(params.get("cursor")) : null;
  const items=await rows<DealRow>(ctx,query(`${joinedDeals} WHERE d.organization_id=? AND d.pipeline_id=? ${outcome === "all" ? "" : "AND d.outcome=?"} ${cursor ? "AND d.id < ?" : ""} ORDER BY d.id DESC LIMIT ?`,ctx.organizationId,pipelineId,...(outcome === "all" ? [] : [outcome]),...(cursor ? [cursor] : []),limit+1));
  const page=items.slice(0,limit);
  return { items:page.map(dealView), nextCursor:items.length>limit ? page.at(-1)!.id : null };
}
export async function pipelineSummary(ctx:CommercialContext,pipelineId:string) {
  requireCapability(ctx,"commercial:read"); requireCapability(ctx,"pipeline:read");
  await getPipeline(ctx,pipelineId);
  const [metrics,stalled]=await Promise.all([
    rows<{stageId:number;currency:string;count:number;amountMinor:number;weightedMinor:number}>(ctx,query(`SELECT stage_id AS stageId,currency,count(*) AS count,sum(amount_minor) AS amountMinor,
      sum(CAST(round(amount_minor * probability / 100.0) AS INTEGER)) AS weightedMinor
      FROM deals WHERE organization_id=? AND pipeline_id=? GROUP BY stage_id,currency`,ctx.organizationId,pipelineId)),
    rows<{id:number;title:string;days:number;slaDays:number}>(ctx,query(`SELECT d.id,d.title,CAST(julianday('now')-julianday(d.stage_entered_at) AS INTEGER) AS days,s.sla_days AS slaDays
      FROM deals d JOIN pipeline_stage_definitions s ON s.organization_id=d.organization_id AND s.pipeline_id=d.pipeline_id AND s.id=d.stage_id
      WHERE d.organization_id=? AND d.pipeline_id=? AND d.outcome='open' AND s.sla_days>0
        AND julianday('now')-julianday(d.stage_entered_at)>s.sla_days
      ORDER BY d.stage_entered_at LIMIT 10`,ctx.organizationId,pipelineId)),
  ]);
  return {metrics,stalled};
}
export async function timeline(ctx:CommercialContext,id:number) {
  requireCapability(ctx,"commercial:read"); requireCapability(ctx,"pipeline:read");
  await getDeal(ctx,id);
  return rows(ctx,query("SELECT id,title,body,occurred_at AS occurredAt FROM activities WHERE organization_id=? AND deal_id=? ORDER BY occurred_at DESC,id DESC LIMIT 100",ctx.organizationId,id));
}
async function dealInput(ctx:CommercialContext,input:Record<string,unknown>,old?:DealRow) {
  const title=text(input.title ?? old?.title ?? "");
  if (!title) fail("TITLE_REQUIRED","Informe o título da negociação.");
  const currency=String(input.currency ?? old?.currency ?? "BRL").toUpperCase();
  if (!isSupportedCurrency(currency)) fail("INVALID_CURRENCY","Moeda não suportada.");
  let amountMinor=old?.amount_minor ?? 0;
  if (input.amount !== undefined || !old) {
    if (typeof input.amount !== "string" && typeof input.amount !== "number" && input.amount !== undefined) fail("INVALID_AMOUNT","Valor inválido.");
    try { amountMinor=parseAmountToMinor((input.amount as string|number) ?? 0,currency); }
    catch { fail("INVALID_AMOUNT","Informe um valor numérico válido."); }
  }
  integer(amountMinor,0,9_000_000_000_000);
  const expectedCloseDate=text(input.expectedCloseDate ?? old?.expected_close_date ?? "",10);
  if (expectedCloseDate && (!/^\d{4}-\d{2}-\d{2}$/.test(expectedCloseDate) || !Number.isFinite(Date.parse(expectedCloseDate)) || new Date(expectedCloseDate).toISOString().slice(0,10)!==expectedCloseDate)) fail("INVALID_DATE","Data de fechamento inválida.");
  const ownerId=optionalId(input.ownerId === undefined ? old?.owner_id ?? ctx.memberId : input.ownerId);
  const accountId=optionalId(input.accountId === undefined ? old?.account_id : input.accountId);
  const primaryContactId=optionalId(input.primaryContactId === undefined ? old?.primary_contact_id : input.primaryContactId);
  const guards:Query[]=[];
  for (const [table,id] of [["team_members",ownerId],["accounts",accountId],["contacts",primaryContactId]] as const) {
    if (id) {
      const valid=query(`EXISTS (SELECT 1 FROM ${table} WHERE organization_id=? AND id=? ${table === "team_members" ? "AND status='Ativo'" : "AND status='active'"})`,ctx.organizationId,id);
      const found=await one<{valid:number}>(ctx,query(`SELECT ${valid.sql} AS valid`,...valid.args!));
      if (!found?.valid) fail("INVALID_REFERENCE","Vínculo não encontrado nesta empresa.",404);
      guards.push(valid);
    }
  }
  return {title,currency,amountMinor,expectedCloseDate,ownerId,accountId,primaryContactId,source:text(input.source ?? old?.source ?? "",160),guards};
}
const joinGuards=(guards:Query[])=>query(guards.map(q=>`(${q.sql})`).join(" AND "),...guards.flatMap(q=>q.args??[]));
const pipelineGuard=(ctx:CommercialContext,id:string,version:number)=>query("EXISTS (SELECT 1 FROM pipelines WHERE organization_id=? AND id=? AND version=? AND status='active')",ctx.organizationId,id,version);
const stageGuard=(ctx:CommercialContext,s:StageRow)=>query("EXISTS (SELECT 1 FROM pipeline_stage_definitions WHERE organization_id=? AND id=? AND version=? AND status='active')",ctx.organizationId,s.id,s.version);
const dealGuard=(ctx:CommercialContext,d:DealRow,version:number)=>query("EXISTS (SELECT 1 FROM deals WHERE organization_id=? AND id=? AND version=?)",ctx.organizationId,d.id,version);
const bumpPipeline=(ctx:CommercialContext,id:string)=>query("UPDATE pipelines SET version=version+1,updated_at=? WHERE organization_id=? AND id=?",new Date().toISOString(),ctx.organizationId,id);

export async function createDeal(ctx:CommercialContext,input:Record<string,unknown>,key:string) {
  requireCapability(ctx,"commercial:write"); requireCapability(ctx,"pipeline:read");
  const values=await dealInput(ctx,input);
  const p=await getPipeline(ctx,text(input.pipelineId,80));
  const s=await getStage(ctx,integer(input.stageId));
  if(s.pipeline_id!==p.id || s.status!=="active" || s.outcome!=="open") fail("INVALID_STAGE","Escolha uma etapa aberta deste funil.");
  const missing=stageView(s).requiredFields.filter(k=>!({ownerId:values.ownerId,amountMinor:values.amountMinor,expectedCloseDate:values.expectedCloseDate} as Record<string,unknown>)[k]);
  if(missing.length) fail("REQUIRED_FIELDS","Preencha os campos obrigatórios: "+missing.join(", "));
  const commandKey=await opaqueKey(ctx.organizationId,"deal.create",key);
  const fingerprint=await opaqueKey(JSON.stringify({...values,guards:undefined,pipelineId:p.id,stageId:s.id}));
  const now=new Date().toISOString();
  const result=await atomic(ctx,"deal.create",joinGuards([pipelineGuard(ctx,p.id,p.version),stageGuard(ctx,s),...values.guards]),[
    query(`INSERT INTO deals (organization_id,creation_key,title,pipeline_id,stage_id,owner_id,account_id,primary_contact_id,amount_minor,currency,probability,expected_close_date,source,stage_entered_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,ctx.organizationId,commandKey,values.title,p.id,s.id,values.ownerId,values.accountId,values.primaryContactId,values.amountMinor,values.currency,s.probability,values.expectedCloseDate,values.source,now),
    query(`INSERT INTO deal_stage_history (organization_id,deal_id,pipeline_id,to_stage_id,outcome,actor_email,entered_at)
      SELECT organization_id,id,pipeline_id,stage_id,outcome,?,? FROM deals WHERE organization_id=? AND creation_key=?`,ctx.actorEmail,now,ctx.organizationId,commandKey),
    query(`INSERT INTO activities (organization_id,deal_id,type,actor_email,title,occurred_at)
      SELECT organization_id,id,'etapa',?,'Negociação criada',? FROM deals WHERE organization_id=? AND creation_key=?`,ctx.actorEmail,now,ctx.organizationId,commandKey),
    bumpPipeline(ctx,p.id),audit(ctx,"deal.create",commandKey),
  ],{key,fingerprint,resultRef:commandKey});
  const saved=await one<DealRow>(ctx,query(`${joinedDeals} WHERE d.organization_id=? AND d.creation_key=?`,ctx.organizationId,result.reference));
  return dealView(saved!);
}
function transition(ctx:CommercialContext,d:DealRow,s:StageRow,reasonId:number|null) {
  const verdict=validateTransition({deal:{...dealView(d),organizationId:ctx.organizationId},toStage:stageView(s),organizationId:ctx.organizationId,
    values:{ownerId:d.owner_id,amountMinor:d.amount_minor,expectedCloseDate:d.expected_close_date},lostReasonId:reasonId});
  if(!verdict.ok) fail(verdict.code,verdict.error,verdict.status);
  return verdict;
}
async function reasonGuard(ctx:CommercialContext,s:StageRow,input:unknown):Promise<{id:number|null;guard:Query}> {
  const id=s.outcome==="lost" ? optionalId(input) : null;
  if(s.outcome!=="lost") return {id:null,guard:query("1")};
  if(!id) fail("LOST_REASON_REQUIRED","Escolha um motivo de perda.");
  const guard=query("EXISTS (SELECT 1 FROM lost_reasons WHERE organization_id=? AND id=? AND status='active')",ctx.organizationId,id);
  if(!(await one<{valid:number}>(ctx,query(`SELECT ${guard.sql} AS valid`,...guard.args!)))?.valid) fail("INVALID_REASON","Motivo de perda inválido.");
  return {id,guard};
}
/** One batch for history, canonical state, closing ledger, activity and audit. */
function moveWrites(ctx:CommercialContext,where:Query,s:StageRow,reasonId:number|null,detail:string):Query[] {
  const now=new Date().toISOString();
  const probability=s.outcome==="won" ? 100 : s.outcome==="lost" ? 0 : s.probability;
  return [
    query(`UPDATE deal_stage_history SET exited_at=?,seconds_in_stage=MAX(0,CAST((julianday(?)-julianday(entered_at))*86400 AS INTEGER)) WHERE organization_id=? AND exited_at='' AND deal_id IN (SELECT id FROM deals WHERE ${where.sql})`,now,now,ctx.organizationId,...where.args!),
    query(`INSERT INTO deal_stage_history (organization_id,deal_id,pipeline_id,from_stage_id,to_stage_id,outcome,actor_email,entered_at)
      SELECT organization_id,id,pipeline_id,stage_id,?,?,?,? FROM deals WHERE ${where.sql}`,s.id,s.outcome,ctx.actorEmail,now,...where.args!),
    query(`INSERT INTO activities (organization_id,deal_id,type,actor_email,title,occurred_at)
      SELECT organization_id,id,'etapa',?,?,? FROM deals WHERE ${where.sql}`,ctx.actorEmail,`Etapa alterada para ${s.name}`,now,...where.args!),
    ...(s.outcome!=="open" ? [query(`INSERT INTO idempotency_keys (organization_id,key,scope,result_ref)
      SELECT organization_id,'deal:'||id||':close:'||?,'deal.close',CAST(id AS TEXT) FROM deals WHERE ${where.sql} AND outcome='open' ON CONFLICT (organization_id,key) DO NOTHING`,s.outcome,...where.args!)] : []),
    query(`UPDATE deals SET stage_id=?,outcome=?,probability=?,lost_reason_id=?,lost_reason_detail=?,closed_at=CASE WHEN ?='open' THEN '' WHEN closed_at='' THEN ? ELSE closed_at END,stage_entered_at=?,updated_at=?,version=version+1 WHERE ${where.sql}`,
      s.id,s.outcome,probability,reasonId,detail,s.outcome,now,now,now,...where.args!),
  ];
}
export async function moveDeal(ctx:CommercialContext,input:Record<string,unknown>) {
  requireCapability(ctx,"pipeline:write"); requireCapability(ctx,"commercial:read");
  const d=await getDeal(ctx,integer(input.id));
  const version=integer(input.version);
  if(version!==d.version) fail("CONFLICT","Esta negociação mudou. Atualize antes de mover.",409);
  const s=await getStage(ctx,integer(input.toStageId));
  const p=await getPipeline(ctx,d.pipeline_id);
  const reason=await reasonGuard(ctx,s,input.lostReasonId);
  transition(ctx,d,s,reason.id);
  if(d.stage_id===s.id) return dealView(d);
  await atomic(ctx,"deal.move",joinGuards([pipelineGuard(ctx,p.id,p.version),dealGuard(ctx,d,version),stageGuard(ctx,s),reason.guard]),[
    ...moveWrites(ctx,query("organization_id=? AND id=?",ctx.organizationId,d.id),s,reason.id,text(input.lostReasonDetail ?? "",500)),
    bumpPipeline(ctx,p.id),audit(ctx,"deal.move",String(d.id)),
  ]);
  return dealView(await getDeal(ctx,d.id));
}
export async function updateDeal(ctx:CommercialContext,input:Record<string,unknown>) {
  requireCapability(ctx,"commercial:write");
  requireCapability(ctx,"commercial:read"); requireCapability(ctx,"pipeline:read");
  const d=await getDeal(ctx,integer(input.id));
  if(d.outcome!=="open") fail("DEAL_CLOSED","Reabra a negociação antes de editar seus valores.",409);
  const values=await dealInput(ctx,input,d);
  const s=await getStage(ctx,d.stage_id);
  const p=await getPipeline(ctx,d.pipeline_id);
  const changed={...d,owner_id:values.ownerId,amount_minor:values.amountMinor,expected_close_date:values.expectedCloseDate};
  transition(ctx,changed,s,null);
  await atomic(ctx,"deal.update",joinGuards([pipelineGuard(ctx,p.id,p.version),dealGuard(ctx,d,integer(input.version)),stageGuard(ctx,s),...values.guards]),[
    query("UPDATE deals SET title=?,owner_id=?,account_id=?,primary_contact_id=?,amount_minor=?,currency=?,expected_close_date=?,source=?,version=version+1,updated_at=? WHERE organization_id=? AND id=?",values.title,values.ownerId,values.accountId,values.primaryContactId,values.amountMinor,values.currency,values.expectedCloseDate,values.source,new Date().toISOString(),ctx.organizationId,d.id),
    bumpPipeline(ctx,p.id),audit(ctx,"deal.update",String(d.id)),
  ]);
  return dealView(await getDeal(ctx,d.id));
}
export async function archiveStage(ctx:CommercialContext,input:Record<string,unknown>) {
  requireCapability(ctx,"pipeline:write"); requireCapability(ctx,"commercial:read");
  requireCapability(ctx,"settings:write");
  const source=await getStage(ctx,integer(input.stageId));
  const p=await getPipeline(ctx,source.pipeline_id);
  if(source.status!=="active") fail("STAGE_ARCHIVED","Etapa já arquivada.",409);
  const occupied=await rows<DealRow>(ctx,query("SELECT * FROM deals WHERE organization_id=? AND stage_id=? LIMIT 501",ctx.organizationId,source.id));
  if(occupied.length>500) fail("BATCH_TOO_LARGE","Mova as negociações em lotes antes de arquivar esta etapa.",409);
  const openCount=await one<{total:number}>(ctx,query("SELECT count(*) AS total FROM pipeline_stage_definitions WHERE organization_id=? AND pipeline_id=? AND outcome='open' AND status='active'",ctx.organizationId,p.id));
  if(source.outcome==="open" && (openCount?.total??0)<=1) fail("LAST_OPEN_STAGE","Mantenha pelo menos uma etapa aberta no funil.",409);
  const guards=[pipelineGuard(ctx,p.id,p.version),query("EXISTS (SELECT 1 FROM pipeline_stage_definitions WHERE organization_id=? AND id=? AND version=?)",ctx.organizationId,source.id,integer(input.version))];
  const writes:Query[]=[];
  if(occupied.length) {
    if(!input.destinationStageId) fail("DESTINATION_REQUIRED","Escolha a etapa de destino antes de arquivar.",409);
    const target=await getStage(ctx,integer(input.destinationStageId));
    if(target.id===source.id) fail("INVALID_DESTINATION","Escolha outra etapa.");
    const reason=await reasonGuard(ctx,target,input.lostReasonId);
    for(const d of occupied) transition(ctx,d,target,reason.id);
    guards.push(stageGuard(ctx,target),reason.guard);
    writes.push(...moveWrites(ctx,query("organization_id=? AND stage_id=?",ctx.organizationId,source.id),target,reason.id,"Movida durante arquivamento da etapa"));
  }
  await atomic(ctx,"stage.archive",joinGuards(guards),[
    ...writes,query("UPDATE pipeline_stage_definitions SET status='archived',version=version+1,updated_at=? WHERE organization_id=? AND id=?",new Date().toISOString(),ctx.organizationId,source.id),
    bumpPipeline(ctx,p.id),audit(ctx,"stage.archive",String(source.id)),
  ]);
  return {moved:occupied.length};
}
