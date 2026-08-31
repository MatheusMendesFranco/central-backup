import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { applyMigrations, createD1Binding } from "../server/vps-runtime.mjs";

// Resolve the same alias as tsconfig, without mocking the services or SQL.
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith("@/")) specifier = new URL(`../${specifier.slice(2)}`, import.meta.url).href;
  if (specifier.startsWith(".") || specifier.startsWith("file:")) {
    const url = new URL(specifier, context.parentURL);
    if (existsSync(fileURLToPath(url) + ".ts")) return { url: url.href + ".ts", shortCircuit: true };
  }
  return next(specifier, context);
} });
const pipelines = await import("../lib/commercial/pipelines.ts");
const deals = await import("../lib/commercial/deals.ts");
const permissions = ["commercial:read", "commercial:write", "pipeline:read", "pipeline:write", "team:read", "settings:write"];
async function fixture(t) {
  const sql = new Database(":memory:");
  sql.pragma("foreign_keys = ON");
  await applyMigrations(sql, fileURLToPath(new URL("../drizzle", import.meta.url)));
  t.after(() => sql.close());
  const context = (org) => {
    sql.prepare("INSERT INTO organizations (id,name,slug) VALUES (?,?,?)").run(org,org,org);
    const membership = sql.prepare("INSERT INTO organization_members (organization_id,user_email) VALUES (?,?)").run(org,`${org}@example.invalid`);
    const member = sql.prepare("INSERT INTO team_members (organization_id,name) VALUES (?,?)").run(org,`Pessoa ${org}`);
    return { db:createD1Binding(sql), organizationId:org, organizationStatus:"Ativa", membershipId:Number(membership.lastInsertRowid), memberId:Number(member.lastInsertRowid), actorEmail:`${org}@example.invalid`, permissions:new Set(permissions) };
  };
  const a=context("empresa-a"), b=context("empresa-b");
  const create = async (ctx, name="Vendas") => {
    const {id}=await pipelines.createPipeline(ctx,{name,template:"consultiva"});
    return (await pipelines.listPipelines(ctx)).pipelines.find(p=>p.id===id);
  };
  const pa=await create(a), pb=await create(b);
  const input=(p=pa)=>({pipelineId:p.id,stageId:p.stages[0].id,title:"Contrato",amount:"1.234,56",expectedCloseDate:"2026-12-31"});
  return {sql,a,b,pa,pb,input,create};
}
test("commercial reads and writes deny missing capabilities and suspended context", async t=>{
  const {a,pa,input}=await fixture(t);
  for (const ctx of [{...a,permissions:new Set()}, {...a,organizationStatus:"Suspensa"}, {...a,membershipId:0}]) {
    for (const run of [()=>pipelines.listPipelines(ctx),()=>deals.listDeals(ctx,new URLSearchParams({pipelineId:pa.id})),()=>deals.pipelineSummary(ctx,pa.id),()=>deals.createDeal(ctx,input(),"request-denied")]) await assert.rejects(run,{status:403});
  }
  const viewer={...a,permissions:new Set(["commercial:read","pipeline:read"])};
  assert.equal((await deals.listDeals(viewer,new URLSearchParams({pipelineId:pa.id}))).items.length,0);
  await assert.rejects(()=>pipelines.createPipeline(viewer,{name:"No"}),{status:403});
  await assert.rejects(()=>deals.createDeal(viewer,input(),"viewer-create"),{status:403});
  const seller={...a,permissions:new Set(permissions.filter(p=>p!=="settings:write"))};
  const owned=await deals.createDeal(seller,input(),"seller-create");
  await deals.moveDeal(seller,{id:owned.id,version:1,toStageId:pa.stages[1].id});
  await assert.rejects(()=>pipelines.createPipeline(seller,{name:"No"}),{status:403});
  await assert.rejects(()=>pipelines.saveStage(seller,{stageId:pa.stages[0].id,version:1,name:"No"}),{status:403});
});
test("tenant A cannot read, link or mutate tenant B IDs", async t=>{
  const {a,b,pa,pb,input,sql}=await fixture(t);
  const foreign=await deals.createDeal(b,input(pb),"foreign-create");
  await assert.rejects(()=>deals.listDeals(a,new URLSearchParams({pipelineId:pb.id})),{status:404});
  await assert.rejects(()=>deals.pipelineSummary(a,pb.id),{status:404});
  await assert.rejects(()=>deals.timeline(a,foreign.id),{status:404});
  await assert.rejects(()=>deals.moveDeal(a,{id:foreign.id,version:1,toStageId:pa.stages[1].id}),{status:404});
  await assert.rejects(()=>deals.updateDeal(a,{id:foreign.id,version:1,title:"IDOR"}),{status:404});
  await assert.rejects(()=>deals.createDeal(a,{...input(),stageId:pb.stages[0].id},"wrong-stage"),{status:404});
  await assert.rejects(()=>deals.createDeal(a,{...input(),ownerId:b.memberId},"wrong-owner"),{status:404});
  await assert.rejects(()=>deals.archiveStage(a,{stageId:pb.stages[0].id,version:1}),{status:404});
  assert.equal(sql.prepare("SELECT title FROM deals WHERE id=?").get(foreign.id).title,"Contrato");
});
test("creation is atomic, idempotent and rejects a reused key with another payload", async t=>{
  const {a,input,sql}=await fixture(t);
  sql.exec("CREATE TRIGGER fail_history BEFORE INSERT ON deal_stage_history BEGIN SELECT RAISE(ABORT,'injected_history_failure'); END");
  await assert.rejects(()=>deals.createDeal(a,input(),"create-atomic"),/injected_history_failure/);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM deals").get().n,0);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM commercial_commands WHERE operation='deal.create'").get().n,0);
  sql.exec("DROP TRIGGER fail_history");
  const first=await deals.createDeal(a,input(),"create-atomic");
  const retry=await deals.createDeal(a,input(),"create-atomic");
  assert.equal(first.id,retry.id);
  assert.equal(first.amountMinor,123456);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM deal_stage_history").get().n,1);
  await assert.rejects(()=>deals.createDeal(a,{...input(),title:"Outro"},"create-atomic"),{status:409});
});
test("simultaneous movements allow one revision and rollback the stale request",async t=>{
  const {a,pa,input,sql}=await fixture(t);
  const d=await deals.createDeal(a,input(),"move-race");
  const outcomes=await Promise.allSettled([1,2].map(i=>deals.moveDeal(a,{id:d.id,version:d.version,toStageId:pa.stages[i].id})));
  assert.equal(outcomes.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(outcomes.find(r=>r.status==="rejected").reason.status,409);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM deal_stage_history WHERE deal_id=?").get(d.id).n,2);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM deal_stage_history WHERE deal_id=? AND exited_at='' ").get(d.id).n,1);
});
test("archive migrates occupied stages, canonical outcome, probability and history together",async t=>{
  const {a,pa,input,sql}=await fixture(t);
  const d=await deals.createDeal(a,input(),"archive-win");
  const won=pa.stages.find(s=>s.outcome==="won");
  await pipelines.saveStage(a,{stageId:won.id,version:won.version,name:"Contrato assinado"});
  await assert.rejects(()=>deals.archiveStage(a,{stageId:d.stageId,version:1}),{code:"DESTINATION_REQUIRED"});
  const result=await deals.archiveStage(a,{stageId:d.stageId,version:1,destinationStageId:won.id});
  assert.equal(result.moved,1);
  const saved=await deals.getDeal(a,d.id);
  assert.equal(saved.outcome,"won");assert.equal(saved.probability,100);assert.equal(saved.stage_id,won.id);
  assert.ok(saved.closed_at);
  assert.equal(sql.prepare("SELECT outcome FROM deal_stage_history WHERE deal_id=? ORDER BY id DESC LIMIT 1").get(d.id).outcome,"won");
  assert.equal((await deals.pipelineSummary(a,pa.id)).metrics[0].weightedMinor,123456);
});
test("loss requires a tenant-owned reason and archive failure leaves everything untouched",async t=>{
  const {a,b,pa,input,sql}=await fixture(t);
  const d=await deals.createDeal(a,input(),"archive-loss");
  const lost=pa.stages.find(s=>s.outcome==="lost");
  const reason=(await pipelines.listPipelines(a)).reasons[0].id;
  const foreignReason=(await pipelines.listPipelines(b)).reasons[0].id;
  await assert.rejects(()=>deals.moveDeal(a,{id:d.id,version:1,toStageId:lost.id}),{code:"LOST_REASON_REQUIRED"});
  await assert.rejects(()=>deals.moveDeal(a,{id:d.id,version:1,toStageId:lost.id,lostReasonId:foreignReason}),{code:"INVALID_REASON"});
  sql.exec("CREATE TRIGGER fail_history BEFORE INSERT ON deal_stage_history BEGIN SELECT RAISE(ABORT,'injected_failure'); END");
  await assert.rejects(()=>deals.archiveStage(a,{stageId:d.stageId,version:1,destinationStageId:lost.id,lostReasonId:reason}),/injected_failure/);
  assert.equal((await deals.getDeal(a,d.id)).outcome,"open");
  assert.equal((await pipelines.getStage(a,d.stageId)).status,"active");
  assert.equal(sql.prepare("SELECT exited_at FROM deal_stage_history WHERE deal_id=?").get(d.id).exited_at,"");
});
test("stage changes preserve deal probability snapshots and enforce composite foreign keys",async t=>{
  const {a,pa,input,create,sql}=await fixture(t);
  const d=await deals.createDeal(a,input(),"snapshot");
  await pipelines.saveStage(a,{stageId:d.stageId,version:1,probability:90});
  assert.equal((await deals.getDeal(a,d.id)).probability,pa.stages[0].probability);
  const other=await create(a,"Renovação");
  assert.throws(()=>sql.prepare("UPDATE deals SET stage_id=? WHERE id=?").run(other.stages[0].id,d.id),/FOREIGN KEY/);
  await assert.rejects(()=>pipelines.saveStage(a,{stageId:d.stageId,version:2,outcome:"won"}),{code:"IMMUTABLE_OUTCOME"});
});
test("cursor pagination does not silently truncate data; reorder keeps unique positions",async t=>{
  const {a,pa,input}=await fixture(t);
  for(let i=0;i<5;i++) await deals.createDeal(a,{...input(),title:`Contrato ${i}`},`pagination-${i}`);
  const seen=[];let cursor=null;
  do {
    const page=await deals.listDeals(a,new URLSearchParams({pipelineId:pa.id,limit:"2",...(cursor?{cursor:String(cursor)}:{})}));
    seen.push(...page.items.map(d=>d.id));cursor=page.nextCursor;
  } while(cursor);
  assert.equal(new Set(seen).size,5);
  await pipelines.reorderStage(a,{stageId:pa.stages[0].id,version:1,position:3});
  const ordered=(await pipelines.listPipelines(a)).pipelines.find(p=>p.id===pa.id).stages;
  assert.equal(ordered[3].id,pa.stages[0].id);
  assert.deepEqual(ordered.map(s=>s.position),[0,1,2,3,4,5,6,7]);
});
test("migration is journaled, repeatable and leaves legacy records in place",async t=>{
  const {sql}=await fixture(t);
  const legacy=sql.prepare("INSERT INTO leads (organization_id,name) VALUES ('empresa-a','Lead preservado')").run();
  await applyMigrations(sql,fileURLToPath(new URL("../drizzle",import.meta.url)));
  assert.equal(sql.prepare("SELECT name FROM leads WHERE id=?").get(legacy.lastInsertRowid).name,"Lead preservado");
  assert.equal(sql.prepare("SELECT count(*) AS n FROM deals").get().n,0);
  const journal=JSON.parse(await readFile(new URL("../drizzle/meta/_journal.json",import.meta.url),"utf8"));
  assert.ok(journal.entries.some(e=>e.tag==="0013_bitter_moon_knight"));
  assert.deepEqual(sql.pragma("foreign_key_check"),[]);
});
