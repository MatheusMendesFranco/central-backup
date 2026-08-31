import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./load-ts.mjs";

const funil = await loadModule("db/pipeline.ts");
const { validateTransition, reorderStages, planStageArchive, closeIdempotencyKey, PIPELINE_TEMPLATES } = funil;

const stage = (over = {}) => ({
  id: 1, pipelineId: "fun-a", organizationId: "org-a", name: "Proposta enviada",
  position: 3, probability: 70, outcome: "open", requiredFields: [], status: "active", ...over,
});
const deal = (over = {}) => ({
  id: 10, organizationId: "org-a", pipelineId: "fun-a", stageId: 1, outcome: "open",
  ownerId: 5, amountMinor: 500000, currency: "BRL", expectedCloseDate: "2026-09-30", lostReasonId: null, ...over,
});
const values = { ownerId: 5, amountMinor: 500000, expectedCloseDate: "2026-09-30" };

test("transição válida devolve o resultado e a probabilidade da etapa", () => {
  const resultado = validateTransition({ deal: deal(), toStage: stage({ id: 2 }), organizationId: "org-a", values });
  assert.equal(resultado.ok, true);
  assert.equal(resultado.outcome, "open");
  assert.equal(resultado.probability, 70);
  assert.equal(resultado.closes, false);
});

// Aceite do escopo: "etapa de outra empresa é recusada".
test("etapa de outra empresa é recusada como não encontrada, sem vazar existência", () => {
  const resultado = validateTransition({
    deal: deal(), toStage: stage({ organizationId: "org-b" }), organizationId: "org-a", values,
  });
  assert.equal(resultado.ok, false);
  assert.equal(resultado.status, 403);
  assert.equal(resultado.code, "TENANT_MISMATCH");
  assert.match(resultado.error, /não encontrado/i);
});

test("etapa de outro funil é recusada mesmo dentro da mesma empresa", () => {
  const resultado = validateTransition({
    deal: deal(), toStage: stage({ pipelineId: "fun-b" }), organizationId: "org-a", values,
  });
  assert.equal(resultado.ok, false);
  assert.equal(resultado.code, "STAGE_PIPELINE_MISMATCH");
});

// Aceite do escopo: "obrigatório faltante bloqueia avanço".
test("campo exigido em branco bloqueia o avanço e diz qual falta", () => {
  const resultado = validateTransition({
    deal: deal(),
    toStage: stage({ requiredFields: ["amountMinor", "expectedCloseDate"] }),
    organizationId: "org-a",
    values: { ...values, amountMinor: 0, expectedCloseDate: "" },
  });
  assert.equal(resultado.ok, false);
  assert.equal(resultado.code, "REQUIRED_FIELDS_MISSING");
  assert.deepEqual(resultado.missingFields, ["amountMinor", "expectedCloseDate"]);
});

test("etapa arquivada não recebe negociação", () => {
  const resultado = validateTransition({ deal: deal(), toStage: stage({ status: "archived" }), organizationId: "org-a", values });
  assert.equal(resultado.code, "STAGE_ARCHIVED");
});

test("perda exige motivo estruturado", () => {
  const perder = (lostReasonId) => validateTransition({
    deal: deal(), toStage: stage({ id: 9, outcome: "lost", probability: 0 }), organizationId: "org-a", values, lostReasonId,
  });
  assert.equal(perder(null).code, "LOST_REASON_REQUIRED");
  const comMotivo = perder(3);
  assert.equal(comMotivo.ok, true);
  assert.equal(comMotivo.probability, 0);
  assert.equal(comMotivo.closes, true);
});

// Aceite do escopo: 'renomear "Ganho" não altera a regra'.
test("o resultado vem do campo outcome, não do nome da etapa", () => {
  const renomeada = stage({ id: 8, name: "Fechamos!", outcome: "won", probability: 42 });
  const resultado = validateTransition({ deal: deal(), toStage: renomeada, organizationId: "org-a", values });
  assert.equal(resultado.ok, true);
  assert.equal(resultado.outcome, "won");
  assert.equal(resultado.probability, 100, "ganho é 100 por definição, não pelo campo da etapa");
  assert.equal(resultado.closes, true);

  // E uma etapa aberta chamada "Ganho" não fecha nada.
  const enganosa = stage({ id: 7, name: "Ganho", outcome: "open", probability: 60 });
  assert.equal(validateTransition({ deal: deal(), toStage: enganosa, organizationId: "org-a", values }).closes, false);
});

test("negociação já fechada que volta para etapa aberta é reabertura", () => {
  const resultado = validateTransition({
    deal: deal({ outcome: "won" }), toStage: stage({ id: 2, outcome: "open" }), organizationId: "org-a", values,
  });
  assert.equal(resultado.reopens, true);
  assert.equal(resultado.closes, false, "reabrir não conta como novo fechamento");
});

// Aceite do escopo: "duplo clique/retry não duplica venda ou automação".
test("a chave de idempotência do fechamento é estável e distingue ganho de perda", () => {
  assert.equal(closeIdempotencyKey(10, "won"), closeIdempotencyKey(10, "won"));
  assert.notEqual(closeIdempotencyKey(10, "won"), closeIdempotencyKey(10, "lost"));
  assert.notEqual(closeIdempotencyKey(10, "won"), closeIdempotencyKey(11, "won"));
});

test("reordenar devolve todas as posições reindexadas, sem colidir na unicidade", () => {
  const etapas = [0, 1, 2, 3].map((position) => stage({ id: position + 1, position }));
  const nova = reorderStages(etapas, 4, 1);
  assert.deepEqual(nova, [{ id: 1, position: 0 }, { id: 4, position: 1 }, { id: 2, position: 2 }, { id: 3, position: 3 }]);
  assert.equal(new Set(nova.map((item) => item.position)).size, nova.length, "posições precisam ser únicas");
  assert.equal(reorderStages(etapas, 99, 0), null);
});

// Aceite do escopo: "arquivar etapa ocupada exige destino válido".
test("arquivar etapa ocupada exige destino válido no mesmo funil", () => {
  const alvo = stage({ id: 3 });
  assert.deepEqual(planStageArchive(alvo, 0, null), { ok: true, moveToStageId: null });
  assert.equal(planStageArchive(alvo, 12, null).code, "STAGE_DESTINATION_REQUIRED");
  assert.equal(planStageArchive(alvo, 12, stage({ id: 4, pipelineId: "fun-b" })).code, "STAGE_DESTINATION_INVALID");
  assert.equal(planStageArchive(alvo, 12, stage({ id: 4, status: "archived" })).code, "STAGE_DESTINATION_INVALID");
  assert.deepEqual(planStageArchive(alvo, 12, stage({ id: 4 })), { ok: true, moveToStageId: 4 });
});

test("todo modelo de funil tem exatamente um ganho e um perdido", () => {
  for (const [chave, modelo] of Object.entries(PIPELINE_TEMPLATES)) {
    const won = modelo.stages.filter((item) => item.outcome === "won");
    const lost = modelo.stages.filter((item) => item.outcome === "lost");
    assert.equal(won.length, 1, `${chave} precisa de exatamente uma etapa de ganho`);
    assert.equal(lost.length, 1, `${chave} precisa de exatamente uma etapa de perda`);
    assert.equal(won[0].probability, 100);
    assert.equal(lost[0].probability, 0);
  }
});
