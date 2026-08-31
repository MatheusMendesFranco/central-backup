/**
 * Regras de funil: validação de transição, reordenação e fechamento.
 *
 * Substitui a lógica espalhada em `/api/workspace`, onde a etapa era resolvida por
 * nome (`status`) e o único funil vinha de um array fixo. Aqui a etapa tem ID
 * imutável e pertence a um funil, que pertence a uma empresa — as três coisas são
 * conferidas antes de qualquer movimento.
 *
 * Módulo puro: recebe o estado já lido do banco e devolve a decisão.
 */

export type StageOutcome = "open" | "won" | "lost";

export type Stage = {
  id: number;
  pipelineId: string;
  organizationId: string;
  name: string;
  position: number;
  probability: number;
  outcome: StageOutcome;
  /** Campos da negociação que precisam estar preenchidos para *entrar* nesta etapa. */
  requiredFields: string[];
  status: "active" | "archived";
};

export type Deal = {
  id: number;
  organizationId: string;
  pipelineId: string;
  stageId: number;
  outcome: StageOutcome;
  ownerId: number | null;
  amountMinor: number;
  currency: string;
  expectedCloseDate: string;
  lostReasonId: number | null;
};

export type TransitionRequest = {
  deal: Deal;
  toStage: Stage;
  organizationId: string;
  /** Valores da negociação após a alteração, para conferir os campos exigidos. */
  values: Record<string, unknown>;
  lostReasonId?: number | null;
};

export type TransitionResult =
  | { ok: true; outcome: StageOutcome; probability: number; closes: boolean; reopens: boolean }
  | { ok: false; status: 400 | 403 | 409; code: string; error: string; missingFields?: string[] };

const filled = (value: unknown) =>
  value !== null && value !== undefined && String(value).trim() !== "" && value !== 0;

/**
 * Autoriza — ou recusa — mover uma negociação para uma etapa.
 *
 * Ordem das conferências: tenant, funil, etapa arquivada, campos exigidos, motivo de
 * perda. Um erro de tenant nunca vira erro de validação, para não revelar a existência
 * de registros de outra empresa.
 */
export function validateTransition(request: TransitionRequest): TransitionResult {
  const { deal, toStage, organizationId, values } = request;

  // A negociação, a etapa e o funil precisam pertencer à mesma empresa da requisição.
  if (deal.organizationId !== organizationId || toStage.organizationId !== organizationId) {
    return { ok: false, status: 403, code: "TENANT_MISMATCH", error: "Registro não encontrado nesta empresa." };
  }
  // A etapa também precisa pertencer ao funil da negociação.
  if (toStage.pipelineId !== deal.pipelineId) {
    return {
      ok: false, status: 400, code: "STAGE_PIPELINE_MISMATCH",
      error: "Esta etapa pertence a outro funil. Mova a negociação de funil antes de escolher a etapa.",
    };
  }
  if (toStage.status === "archived") {
    return { ok: false, status: 409, code: "STAGE_ARCHIVED", error: "Esta etapa foi arquivada e não recebe novas negociações." };
  }

  const missingFields = toStage.requiredFields.filter((field) => !filled(values[field]));
  if (missingFields.length) {
    return {
      ok: false, status: 400, code: "REQUIRED_FIELDS_MISSING", missingFields,
      error: `Preencha ${missingFields.join(", ")} antes de avançar para ${toStage.name}.`,
    };
  }

  // Perda exige motivo estruturado, não texto livre.
  if (toStage.outcome === "lost" && !request.lostReasonId) {
    return { ok: false, status: 400, code: "LOST_REASON_REQUIRED", error: "Escolha o motivo da perda para fechar a negociação." };
  }

  return {
    ok: true,
    outcome: toStage.outcome,
    // A etapa define a probabilidade; ganho e perda são 100 e 0 por definição.
    probability: toStage.outcome === "won" ? 100 : toStage.outcome === "lost" ? 0 : toStage.probability,
    closes: toStage.outcome !== "open" && deal.outcome === "open",
    reopens: toStage.outcome === "open" && deal.outcome !== "open",
  };
}

/**
 * Chave de idempotência do fechamento.
 *
 * Duplo clique ou retry de rede não podem gerar duas vendas para a mesma negociação.
 * A chave é derivada da negociação e do resultado, então a repetição do mesmo
 * fechamento colide na constraint única em vez de inserir de novo.
 */
export function closeIdempotencyKey(dealId: number, outcome: StageOutcome) {
  return `deal:${dealId}:close:${outcome}`;
}

/**
 * Nova ordem das etapas depois de mover uma delas.
 *
 * Devolve a lista completa reindexada de 0 em diante: gravar todas as posições de uma
 * vez evita colidir com o índice único (funil, posição) durante a troca.
 */
export function reorderStages(stages: Stage[], stageId: number, toPosition: number) {
  const ordered = [...stages].sort((a, b) => a.position - b.position);
  const index = ordered.findIndex((stage) => stage.id === stageId);
  if (index === -1) return null;
  const [moved] = ordered.splice(index, 1);
  ordered.splice(Math.max(0, Math.min(ordered.length, toPosition)), 0, moved);
  return ordered.map((stage, position) => ({ id: stage.id, position }));
}

export type ArchiveResult =
  | { ok: true; moveToStageId: number | null }
  | { ok: false; status: 409; code: string; error: string; occupied: number };

/**
 * Arquivar uma etapa ocupada exige destino válido — no mesmo funil e não arquivado.
 * Sem isso, negociações ficariam apontando para uma etapa que sumiu da interface.
 */
export function planStageArchive(stage: Stage, occupied: number, destination: Stage | null): ArchiveResult {
  if (!occupied) return { ok: true, moveToStageId: null };
  if (!destination || destination.id === stage.id) {
    return {
      ok: false, status: 409, code: "STAGE_DESTINATION_REQUIRED", occupied,
      error: `Esta etapa possui ${occupied} negociação(ões). Escolha para qual etapa movê-las antes de arquivar.`,
    };
  }
  if (destination.pipelineId !== stage.pipelineId || destination.organizationId !== stage.organizationId) {
    return { ok: false, status: 409, code: "STAGE_DESTINATION_INVALID", occupied, error: "A etapa de destino precisa pertencer ao mesmo funil." };
  }
  if (destination.status === "archived") {
    return { ok: false, status: 409, code: "STAGE_DESTINATION_INVALID", occupied, error: "A etapa de destino também está arquivada." };
  }
  return { ok: true, moveToStageId: destination.id };
}

/** Modelos de funil instaláveis e editáveis. Nenhum contém dado sensível por padrão. */
export const PIPELINE_TEMPLATES = {
  consultiva: {
    name: "Vendas consultivas",
    description: "Prospecção com qualificação, reunião e proposta.",
    stages: [
      { name: "Novo", color: "#667085", probability: 5, outcome: "open", requiredFields: [] },
      { name: "Contatado", color: "#3478eb", probability: 15, outcome: "open", requiredFields: [] },
      { name: "Qualificado", color: "#6d5dfc", probability: 30, outcome: "open", requiredFields: ["ownerId"] },
      { name: "Reunião realizada", color: "#0ea5e9", probability: 50, outcome: "open", requiredFields: ["ownerId"] },
      { name: "Proposta enviada", color: "#db8a19", probability: 70, outcome: "open", requiredFields: ["amountMinor", "expectedCloseDate"] },
      { name: "Negociação", color: "#f97316", probability: 85, outcome: "open", requiredFields: ["amountMinor", "expectedCloseDate"] },
      { name: "Ganho", color: "#0f9f6e", probability: 100, outcome: "won", requiredFields: ["amountMinor"] },
      { name: "Perdido", color: "#d64545", probability: 0, outcome: "lost", requiredFields: [] },
    ],
  },
  servicos: {
    name: "Serviços",
    description: "Diagnóstico, escopo e contrato.",
    stages: [
      { name: "Solicitação", color: "#667085", probability: 10, outcome: "open", requiredFields: [] },
      { name: "Diagnóstico", color: "#3478eb", probability: 30, outcome: "open", requiredFields: ["ownerId"] },
      { name: "Escopo definido", color: "#6d5dfc", probability: 55, outcome: "open", requiredFields: ["amountMinor"] },
      { name: "Contrato enviado", color: "#db8a19", probability: 80, outcome: "open", requiredFields: ["amountMinor", "expectedCloseDate"] },
      { name: "Ganho", color: "#0f9f6e", probability: 100, outcome: "won", requiredFields: ["amountMinor"] },
      { name: "Perdido", color: "#d64545", probability: 0, outcome: "lost", requiredFields: [] },
    ],
  },
  comercio: {
    name: "Comércio",
    description: "Atendimento, orçamento e pedido.",
    stages: [
      { name: "Atendimento", color: "#667085", probability: 15, outcome: "open", requiredFields: [] },
      { name: "Orçamento", color: "#3478eb", probability: 45, outcome: "open", requiredFields: ["amountMinor"] },
      { name: "Aguardando decisão", color: "#db8a19", probability: 70, outcome: "open", requiredFields: ["amountMinor", "expectedCloseDate"] },
      { name: "Ganho", color: "#0f9f6e", probability: 100, outcome: "won", requiredFields: ["amountMinor"] },
      { name: "Perdido", color: "#d64545", probability: 0, outcome: "lost", requiredFields: [] },
    ],
  },
  imobiliario: {
    name: "Imobiliário",
    description: "Captação, visita, proposta e fechamento.",
    stages: [
      { name: "Interesse", color: "#667085", probability: 10, outcome: "open", requiredFields: [] },
      { name: "Visita agendada", color: "#3478eb", probability: 30, outcome: "open", requiredFields: ["ownerId"] },
      { name: "Visita realizada", color: "#0ea5e9", probability: 50, outcome: "open", requiredFields: ["ownerId"] },
      { name: "Proposta", color: "#db8a19", probability: 75, outcome: "open", requiredFields: ["amountMinor", "expectedCloseDate"] },
      { name: "Ganho", color: "#0f9f6e", probability: 100, outcome: "won", requiredFields: ["amountMinor"] },
      { name: "Perdido", color: "#d64545", probability: 0, outcome: "lost", requiredFields: [] },
    ],
  },
  branco: {
    name: "Funil em branco",
    description: "Apenas início, ganho e perda, para montar do zero.",
    stages: [
      { name: "Novo", color: "#667085", probability: 10, outcome: "open", requiredFields: [] },
      { name: "Ganho", color: "#0f9f6e", probability: 100, outcome: "won", requiredFields: [] },
      { name: "Perdido", color: "#d64545", probability: 0, outcome: "lost", requiredFields: [] },
    ],
  },
} as const;

export type PipelineTemplateKey = keyof typeof PIPELINE_TEMPLATES;
