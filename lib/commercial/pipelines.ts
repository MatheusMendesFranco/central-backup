import { PIPELINE_TEMPLATES, type PipelineTemplateKey, type Stage } from "@/db/pipeline";
import { atomic, audit, fail, integer, one, query, requireCapability, rows, text, type CommercialContext } from "./context";

export type PipelineRow = { id: string; name: string; description: string; position: number; is_default: number; status: string; version: number };
export type StageRow = {
  id: number; organization_id: string; pipeline_id: string; name: string; position: number;
  probability: number; outcome: "open" | "won" | "lost"; required_fields: string; status: "active" | "archived";
  color: string; sla_days: number; version: number;
};
export const stageView = (s: StageRow): Stage & { color: string; slaDays: number; version: number } => ({
  id: s.id, organizationId: s.organization_id, pipelineId: s.pipeline_id, name: s.name, position: s.position,
  probability: s.probability, outcome: s.outcome, requiredFields: JSON.parse(s.required_fields),
  status: s.status, color: s.color, slaDays: s.sla_days, version: s.version,
});
export async function getPipeline(ctx: CommercialContext, id: string) {
  const p = await one<PipelineRow>(ctx, query("SELECT * FROM pipelines WHERE organization_id = ? AND id = ?", ctx.organizationId, id));
  if (!p) fail("PIPELINE_NOT_FOUND", "Funil não encontrado nesta empresa.", 404);
  return p;
}
export async function getStage(ctx: CommercialContext, id: number) {
  const s = await one<StageRow>(ctx, query("SELECT * FROM pipeline_stage_definitions WHERE organization_id = ? AND id = ?", ctx.organizationId, id));
  if (!s) fail("STAGE_NOT_FOUND", "Etapa não encontrada nesta empresa.", 404);
  return s;
}
export async function listPipelines(ctx: CommercialContext) {
  requireCapability(ctx, "pipeline:read");
  const [pipelines, stages, reasons, members] = await Promise.all([
    rows<PipelineRow>(ctx, query("SELECT * FROM pipelines WHERE organization_id = ? ORDER BY position, id", ctx.organizationId)),
    rows<StageRow>(ctx, query("SELECT * FROM pipeline_stage_definitions WHERE organization_id = ? ORDER BY position, id", ctx.organizationId)),
    rows<{ id: number; name: string }>(ctx, query("SELECT id, name FROM lost_reasons WHERE organization_id = ? AND status = 'active' ORDER BY position, id", ctx.organizationId)),
    rows<{ id: number; name: string }>(ctx, query(`SELECT id, name FROM team_members WHERE organization_id = ? AND status = 'Ativo' ${ctx.permissions.has("team:read") ? "" : "AND id = ?"} ORDER BY name LIMIT 200`, ctx.organizationId, ...(ctx.permissions.has("team:read") ? [] : [ctx.memberId ?? -1]))),
  ]);
  return {
    pipelines: pipelines.map(p => ({ ...p, isDefault: Boolean(p.is_default), stages: stages.filter(s => s.pipeline_id === p.id).map(stageView) })),
    reasons, members, capabilities: [...ctx.permissions],
  };
}
const requiredKeys = new Set(["ownerId", "amountMinor", "expectedCloseDate"]);
export function stageInput(input: Record<string, unknown>, fallback?: StageRow) {
  const name = text(input.name ?? fallback?.name ?? "");
  if (!name) fail("NAME_REQUIRED", "Informe o nome da etapa.");
  const outcome = input.outcome ?? fallback?.outcome ?? "open";
  if (outcome !== "open" && outcome !== "won" && outcome !== "lost") fail("INVALID_OUTCOME", "Resultado inválido.");
  if (fallback && outcome !== fallback.outcome) fail("IMMUTABLE_OUTCOME", "Crie outra etapa para mudar o resultado sem reescrever o histórico.");
  const color = text(input.color ?? fallback?.color ?? "#3478ff", 7);
  if (!/^#[0-9a-f]{6}$/i.test(color)) fail("INVALID_COLOR", "Use uma cor hexadecimal válida.");
  const fields = input.requiredFields ?? JSON.parse(fallback?.required_fields ?? "[]");
  if (!Array.isArray(fields) || fields.some(f => !requiredKeys.has(f))) fail("INVALID_FIELDS", "Campo obrigatório não suportado.");
  return { name, outcome, color, probability: outcome === "won" ? 100 : outcome === "lost" ? 0 : integer(input.probability ?? fallback?.probability ?? 10, 0, 100),
    slaDays: integer(input.slaDays ?? fallback?.sla_days ?? 0, 0, 3650), requiredFields: [...new Set(fields)] };
}
export async function createPipeline(ctx: CommercialContext, input: Record<string, unknown>) {
  requireCapability(ctx, "pipeline:write");
  requireCapability(ctx, "settings:write");
  const name = text(input.name);
  if (!name) fail("NAME_REQUIRED", "Informe o nome do funil.");
  const template = String(input.template ?? "branco") as PipelineTemplateKey;
  if (!Object.hasOwn(PIPELINE_TEMPLATES, template)) fail("INVALID_TEMPLATE", "Modelo de funil inválido.");
  const model = PIPELINE_TEMPLATES[template];
  const id = crypto.randomUUID();
  const reasonNames = ["Preço", "Sem retorno", "Concorrência", "Sem orçamento", "Fora do perfil"];
  await atomic(ctx, "pipeline.create", query("(SELECT count(*) FROM pipelines WHERE organization_id = ?) < 25", ctx.organizationId), [
    query(`INSERT INTO pipelines (id, organization_id, name, description, position, is_default)
      SELECT ?, ?, ?, ?, coalesce(max(position), -1) + 1,
      NOT EXISTS (SELECT 1 FROM pipelines WHERE organization_id = ? AND is_default = 1 AND status = 'active')
      FROM pipelines WHERE organization_id = ?`, id, ctx.organizationId, name, text(input.description ?? model.description, 500), ctx.organizationId, ctx.organizationId),
    ...model.stages.map((s, i) => query("INSERT INTO pipeline_stage_definitions (organization_id,pipeline_id,name,position,color,probability,outcome,required_fields) VALUES (?,?,?,?,?,?,?,?)", ctx.organizationId, id, s.name, i, s.color, s.probability, s.outcome, JSON.stringify(s.requiredFields))),
    ...reasonNames.map((name, i) => query("INSERT INTO lost_reasons (organization_id,name,position) VALUES (?,?,?) ON CONFLICT (organization_id,name) DO NOTHING", ctx.organizationId, name, i)),
    audit(ctx, "pipeline.create", id),
  ]);
  return { id };
}
export async function updatePipeline(ctx: CommercialContext, input: Record<string, unknown>) {
  requireCapability(ctx, "pipeline:write");
  requireCapability(ctx, "settings:write");
  const p = await getPipeline(ctx, text(input.pipelineId, 80));
  const version = integer(input.version);
  const name = text(input.name ?? p.name);
  if (!name) fail("NAME_REQUIRED", "Informe o nome do funil.");
  const archive = input.action === "archivePipeline";
  if (archive && input.confirmed !== true) fail("CONFIRMATION_REQUIRED", "Confirme o arquivamento.");
  if (p.status !== "active") fail("PIPELINE_ARCHIVED", "Funil arquivado. Seu histórico está disponível somente para leitura.", 409);
  if (archive && await one(ctx, query("SELECT id FROM deals WHERE organization_id = ? AND pipeline_id = ? AND outcome = 'open' LIMIT 1", ctx.organizationId, p.id))) fail("PIPELINE_OCCUPIED", "Conclua as negociações abertas antes de arquivar o funil.", 409);
  await atomic(ctx, "pipeline.update", query(`EXISTS (SELECT 1 FROM pipelines WHERE organization_id = ? AND id = ? AND version = ?) ${archive ? "AND NOT EXISTS (SELECT 1 FROM deals WHERE organization_id = ? AND pipeline_id = ? AND outcome = 'open')" : ""}`, ctx.organizationId, p.id, version, ...(archive ? [ctx.organizationId,p.id] : [])), [
    ...(input.isDefault === true ? [query("UPDATE pipelines SET is_default = 0, version = version + 1 WHERE organization_id = ? AND is_default = 1 AND id <> ?", ctx.organizationId, p.id)] : []),
    query("UPDATE pipelines SET name = ?, status = ?, is_default = ?, version = version + 1, updated_at = ? WHERE organization_id = ? AND id = ?", name, archive ? "archived" : p.status, archive ? 0 : input.isDefault === true ? 1 : p.is_default, new Date().toISOString(), ctx.organizationId, p.id),
    audit(ctx, archive ? "pipeline.archive" : "pipeline.update", p.id),
  ]);
  return { id: p.id };
}
export async function saveStage(ctx: CommercialContext, input: Record<string, unknown>) {
  requireCapability(ctx, "pipeline:write");
  requireCapability(ctx, "settings:write");
  const old = input.stageId ? await getStage(ctx, integer(input.stageId)) : undefined;
  const p = await getPipeline(ctx, old?.pipeline_id ?? text(input.pipelineId, 80));
  if (p.status !== "active") fail("PIPELINE_ARCHIVED", "Funil arquivado.", 409);
  const s = stageInput(input, old);
  const now = new Date().toISOString();
  await atomic(ctx, old ? "stage.update" : "stage.create", query(
    `EXISTS (SELECT 1 FROM pipelines WHERE organization_id = ? AND id = ? AND version = ? AND status = 'active') AND ${old ? "EXISTS (SELECT 1 FROM pipeline_stage_definitions WHERE organization_id = ? AND id = ? AND version = ? AND status = 'active')" : "(SELECT count(*) FROM pipeline_stage_definitions WHERE organization_id = ? AND pipeline_id = ?) < 50"}`,
    ctx.organizationId, p.id, p.version, ctx.organizationId, old?.id ?? p.id, ...(old ? [integer(input.version)] : []),
  ), [
    old ? query("UPDATE pipeline_stage_definitions SET name=?,color=?,probability=?,required_fields=?,sla_days=?,version=version+1,updated_at=? WHERE organization_id=? AND id=?", s.name,s.color,s.probability,JSON.stringify(s.requiredFields),s.slaDays,now,ctx.organizationId,old.id)
      : query("INSERT INTO pipeline_stage_definitions (organization_id,pipeline_id,name,color,probability,outcome,required_fields,sla_days,position) SELECT ?,?,?,?,?,?,?,?,coalesce(max(position),-1)+1 FROM pipeline_stage_definitions WHERE organization_id=? AND pipeline_id=?",ctx.organizationId,p.id,s.name,s.color,s.probability,s.outcome,JSON.stringify(s.requiredFields),s.slaDays,ctx.organizationId,p.id),
    query("UPDATE pipelines SET version=version+1,updated_at=? WHERE organization_id=? AND id=?",now,ctx.organizationId,p.id),
    audit(ctx, old ? "stage.update" : "stage.create", `${p.id}:${old?.id ?? "new"}`),
  ]);
  return { pipelineId: p.id };
}
export async function reorderStage(ctx: CommercialContext, input: Record<string, unknown>) {
  requireCapability(ctx, "pipeline:write");
  requireCapability(ctx, "settings:write");
  const target = await getStage(ctx, integer(input.stageId));
  const p = await getPipeline(ctx, target.pipeline_id);
  const stages = await rows<StageRow>(ctx, query("SELECT * FROM pipeline_stage_definitions WHERE organization_id=? AND pipeline_id=? ORDER BY position,id",ctx.organizationId,p.id));
  const ordered = stages.filter(s => s.id !== target.id);
  ordered.splice(integer(input.position,0,stages.length-1),0,target);
  const offset = Math.max(...stages.map(s => s.position))+100;
  await atomic(ctx, "stage.reorder", query("EXISTS (SELECT 1 FROM pipelines WHERE organization_id=? AND id=? AND version=? AND status='active') AND EXISTS (SELECT 1 FROM pipeline_stage_definitions WHERE organization_id=? AND id=? AND version=?)",ctx.organizationId,p.id,p.version,ctx.organizationId,target.id,integer(input.version)),[
    ...ordered.map((s,i)=>query("UPDATE pipeline_stage_definitions SET position=? WHERE organization_id=? AND id=?",offset+i,ctx.organizationId,s.id)),
    ...ordered.map((s,i)=>query("UPDATE pipeline_stage_definitions SET position=?,version=version+1 WHERE organization_id=? AND id=?",i,ctx.organizationId,s.id)),
    query("UPDATE pipelines SET version=version+1 WHERE organization_id=? AND id=?",ctx.organizationId,p.id),audit(ctx,"stage.reorder",p.id),
  ]);
  return { pipelineId: p.id };
}
