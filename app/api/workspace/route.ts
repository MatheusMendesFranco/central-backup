import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { authorizeWorkspace, defaultStages, requestedOrganization, type WorkspacePermission } from "@/db/permissions";
import {
  calendarEvents,
  documents,
  eventAuditLogs,
  eventParticipants,
  auditLogs,
  goals,
  importErrors,
  importedLeads,
  leadContactHistory,
  leadImportBatches,
  leadPipelineLinks,
  leadActivities,
  leads,
  niches,
  organizationMembers,
  organizations,
  pipelineStages,
  products,
  sales,
  settings,
  tasks,
  teamMembers,
  userSessions,
  whatsappConnections,
  whatsappMessages,
} from "@/db/schema";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { toCentralDate } from "@/app/timezone";
import { encryptSecret } from "@/db/secrets";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { clientAddress, sameOriginRequest } from "@/lib/security/request";
import { getAccessConfig } from "@/db/runtime";
import { isActiveAdministrator, validateTenantMembershipChange } from "@/lib/security/membership-admin";

export const dynamic = "force-dynamic";

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const number = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const cleanPhone = (value: unknown) => text(value).replace(/\D/g, "");
const cleanEmail = (value: unknown) => text(value).toLowerCase();
const cleanKey = (value: unknown) => text(value).toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
const validContactStatus = (value: unknown) => {
  const status = text(value);
  return status.length > 0 && status.length <= 60;
};
const cleanCustomFields = (value: unknown) => {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "{}";
    return JSON.stringify(Object.fromEntries(Object.entries(parsed as Record<string, unknown>).slice(0, 50).map(([key, field]) => [key.slice(0, 80), String(field ?? "").slice(0, 2000)])));
  } catch {
    return "{}";
  }
};

async function actorName() {
  const user = await getChatGPTUser();
  if (!user) throw new Error("Uma ação autenticada tentou registrar um ator ausente.");
  return user.displayName || user.email;
}

const entityPermissions: Record<"POST" | "PATCH" | "DELETE", Partial<Record<string, WorkspacePermission>>> = {
  POST: {
    organization: "organizations:write", organizationMember: "users:write", pipelineStage: "pipeline:write",
    whatsappConnection: "whatsapp:settings", whatsappMessage: "whatsapp:write", teamMember: "team:write",
    calendarEvent: "calendar:write", setting: "settings:write", product: "commercial:write",
    lead: "commercial:write", sale: "commercial:write", task: "commercial:write", goal: "commercial:write",
    niche: "commercial:write", importedLead: "commercial:write", leadImport: "commercial:write",
    pipelineFromBase: "commercial:write", bulkImportedLead: "commercial:write",
    bulkPipelineFromBase: "commercial:write", bulkDeleteImportedLead: "commercial:delete",
  },
  PATCH: {
    organizationMember: "users:write", pipelineStage: "pipeline:write", whatsappConnection: "whatsapp:settings",
    lead: "commercial:write", teamMember: "team:write", calendarEvent: "calendar:write",
    niche: "commercial:write", importedLead: "commercial:write", product: "commercial:write",
    goal: "commercial:write", sale: "commercial:write", task: "commercial:write",
  },
  DELETE: {
    organizationMember: "users:write", pipelineStage: "pipeline:write", whatsappConnection: "whatsapp:settings",
    product: "commercial:delete", lead: "commercial:delete", sale: "commercial:delete",
    task: "commercial:delete", goal: "commercial:delete", importedLead: "commercial:delete",
    calendarEvent: "calendar:write", niche: "commercial:delete",
  },
};

function permissionFor(entity: string, method: "POST" | "PATCH" | "DELETE"): WorkspacePermission | null {
  return entityPermissions[method][entity] || null;
}

function denied(authorization: Awaited<ReturnType<typeof authorizeWorkspace>>) {
  return Response.json({ error: authorization.error }, { status: authorization.status });
}

async function logAction(
  organizationId: string,
  action: string,
  entity: string,
  recordId: number | null,
  detail: string,
) {
  const db = getDb();
  await db.insert(auditLogs).values({
    organizationId,
    actor: await actorName(),
    action,
    entity,
    recordId,
    detail,
  });
}

function errorResponse(error: unknown) {
  const incidentId = crypto.randomUUID();
  const reason = error instanceof Error ? error.name : "unknown";
  console.error(JSON.stringify({ level: "error", event: "workspace_operation_failed", incidentId, reason }));
  return Response.json({ error: "Não foi possível concluir a operação.", incidentId }, { status: 500 });
}

function invalidJsonRequest(request: Request) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > 1024 * 1024) return Response.json({ error: "A solicitação ultrapassa o limite de 1 MB." }, { status: 413 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
  return null;
}

async function mutationLimit(request: Request, organizationId: string, actorEmail: string) {
  return consumeRateLimit({
    action: "workspace-mutation",
    identity: `${organizationId}:${actorEmail}:${clientAddress(request)}`,
    limit: 120,
    windowSeconds: 60,
  });
}

async function findCalendarConflicts(
  organizationId: string,
  startAt: string,
  endAt: string,
  participantIds: number[],
  excludeEventId?: number,
) {
  const db = getDb();
  const uniqueParticipants = Array.from(new Set(participantIds.filter(Boolean)));
  if (!uniqueParticipants.length) return [];
  const linked = await db
    .select({ eventId: eventParticipants.eventId })
    .from(eventParticipants)
    .where(and(eq(eventParticipants.organizationId, organizationId), inArray(eventParticipants.memberId, uniqueParticipants)));
  const linkedEventIds = new Set(linked.map((item) => item.eventId));
  const candidates = await db.select().from(calendarEvents).where(eq(calendarEvents.organizationId, organizationId));
  return candidates.filter((event) =>
    event.id !== excludeEventId &&
    event.status !== "Cancelado" &&
    (uniqueParticipants.includes(event.ownerId) || linkedEventIds.has(event.id)) &&
    startAt < event.endAt &&
    endAt > event.startAt
  );
}

export async function GET(request: Request) {
  try {
    await ensureSchema();
    const authorization = await authorizeWorkspace("workspace:read", requestedOrganization(request));
    if (!authorization.allowed) return denied(authorization);
    const db = getDb();
    const organizationId = authorization.organization.id;
    const capabilities = new Set<WorkspacePermission>(authorization.capabilities);
    const can = (permission: WorkspacePermission) => capabilities.has(permission);
    const maybe = async <T>(permission: WorkspacePermission, query: () => PromiseLike<T[]>): Promise<T[]> =>
      can(permission) ? await query() : [];
    const [productRows, leadRows, saleRows, taskRows, goalRows, settingRows, logRows, nicheRows, importedLeadRows, batchRows, importErrorRows, historyRows, memberRows, eventRows, participantRows, eventHistoryRows, documentRows, stageRows, connectionRows, messageRows, activityRows] =
      await Promise.all([
        maybe("commercial:read", () => db.select().from(products).where(eq(products.organizationId, organizationId)).orderBy(desc(products.updatedAt))),
        maybe("commercial:read", () => db.select().from(leads).where(eq(leads.organizationId, organizationId)).orderBy(desc(leads.updatedAt))),
        maybe("commercial:read", () => db.select().from(sales).where(eq(sales.organizationId, organizationId)).orderBy(desc(sales.date), desc(sales.id))),
        maybe("commercial:read", () => db.select().from(tasks).where(eq(tasks.organizationId, organizationId)).orderBy(desc(tasks.updatedAt))),
        maybe("commercial:read", () => db.select().from(goals).where(eq(goals.organizationId, organizationId)).orderBy(desc(goals.updatedAt))),
        maybe("settings:read", () => db.select().from(settings).where(eq(settings.organizationId, organizationId))),
        maybe("audit:read", () => db.select().from(auditLogs).where(eq(auditLogs.organizationId, organizationId)).orderBy(desc(auditLogs.createdAt)).limit(40)),
        maybe("commercial:read", () => db.select().from(niches).where(eq(niches.organizationId, organizationId)).orderBy(desc(niches.updatedAt))),
        maybe("commercial:read", () => db.select().from(importedLeads).where(eq(importedLeads.organizationId, organizationId)).orderBy(desc(importedLeads.updatedAt))),
        maybe("commercial:read", () => db.select().from(leadImportBatches).where(eq(leadImportBatches.organizationId, organizationId)).orderBy(desc(leadImportBatches.createdAt)).limit(30)),
        maybe("commercial:read", () => db.select().from(importErrors).where(eq(importErrors.organizationId, organizationId)).orderBy(desc(importErrors.createdAt)).limit(500)),
        maybe("commercial:read", () => db.select().from(leadContactHistory).where(eq(leadContactHistory.organizationId, organizationId)).orderBy(desc(leadContactHistory.createdAt)).limit(200)),
        maybe("team:read", () => db.select().from(teamMembers).where(eq(teamMembers.organizationId, organizationId)).orderBy(teamMembers.id)),
        maybe("calendar:read", () => db.select().from(calendarEvents).where(eq(calendarEvents.organizationId, organizationId)).orderBy(calendarEvents.startAt)),
        maybe("calendar:read", () => db.select().from(eventParticipants).where(eq(eventParticipants.organizationId, organizationId))),
        maybe("calendar:read", () => db.select().from(eventAuditLogs).where(eq(eventAuditLogs.organizationId, organizationId)).orderBy(desc(eventAuditLogs.createdAt)).limit(100)),
        maybe("documents:read", () => db.select().from(documents).where(eq(documents.organizationId, organizationId)).orderBy(desc(documents.updatedAt))),
        maybe("pipeline:read", () => db.select().from(pipelineStages).where(eq(pipelineStages.organizationId, organizationId)).orderBy(pipelineStages.position)),
        maybe("whatsapp:read", () => db.select().from(whatsappConnections).where(eq(whatsappConnections.organizationId, organizationId))),
        maybe("whatsapp:read", () => db.select().from(whatsappMessages).where(eq(whatsappMessages.organizationId, organizationId)).orderBy(desc(whatsappMessages.createdAt)).limit(200)),
        maybe("commercial:read", () => db.select().from(leadActivities).where(eq(leadActivities.organizationId, organizationId)).orderBy(desc(leadActivities.createdAt)).limit(300)),
      ]);

    const signedInUser = authorization.user;
    const currentMember = authorization.member;
    const visibleMembers = can("users:read")
      ? memberRows
      : memberRows.map((member) => ({ ...member, email: "", permissions: "" }));
    const visibleEvents = eventRows.filter((event) =>
      event.visibility !== "Privado" || (currentMember && event.ownerId === currentMember.id),
    );
    const visibleDocuments = documentRows.filter((document) =>
      document.visibility !== "Privado" || document.uploadedBy === signedInUser.email || document.uploadedBy === signedInUser.displayName,
    );
    const visibleEventIds = new Set(visibleEvents.map((event) => event.id));

    return Response.json({
      products: productRows,
      leads: leadRows,
      sales: can("commercial:read_cost") ? saleRows : saleRows.map((sale) => ({ ...sale, cost: 0 })),
      tasks: taskRows,
      goals: goalRows,
      settings: Object.fromEntries(settingRows.map((item) => [item.key, item.value])),
      auditLogs: logRows,
      niches: nicheRows,
      importedLeads: importedLeadRows,
      importBatches: batchRows,
      importErrors: importErrorRows,
      contactHistory: historyRows,
      teamMembers: visibleMembers,
      calendarEvents: visibleEvents,
      eventParticipants: participantRows.filter((item) => visibleEventIds.has(item.eventId)),
      eventHistory: eventHistoryRows.filter((item) => visibleEventIds.has(item.eventId)),
      documents: visibleDocuments,
      pipelineStages: stageRows,
      whatsappConnections: connectionRows.map(({ secretCiphertext: cipher, secretIv: iv, apiBaseUrl, ...connection }) => ({
        ...connection,
        ...(can("whatsapp:settings") ? { apiBaseUrl } : {}),
        hasSecret: Boolean(cipher && iv),
      })),
      whatsappMessages: messageRows,
      leadActivities: can("whatsapp:read") ? activityRows : activityRows.filter((activity) => activity.channel !== "whatsapp"),
      currentOrganization: authorization.organization,
      availableOrganizations: authorization.availableOrganizations,
      currentMembership: authorization.membership,
      platformAdmin: authorization.platformAdmin,
      temporaryAdministrativeAccess: authorization.temporaryAdministrativeAccess,
      organizationMembers: can("users:read")
        ? await db.select().from(organizationMembers).where(eq(organizationMembers.organizationId, organizationId))
        : [],
      organizations: authorization.availableOrganizations,
      currentMemberId: currentMember?.id || null,
      capabilities: authorization.capabilities,
      temporaryOpenAccess: false,
      syncedAt: new Date().toISOString(),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    await ensureSchema();
    const invalidRequest = invalidJsonRequest(request);
    if (invalidRequest) return invalidRequest;
    const payload = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!payload || Array.isArray(payload)) return Response.json({ error: "Envie um objeto JSON válido." }, { status: 400 });
    const entity = text(payload.entity);
    const permission = permissionFor(entity, "POST");
    if (!permission) return Response.json({ error: "Tipo de registro inválido." }, { status: 400 });
    const authorization = await authorizeWorkspace(permission, requestedOrganization(request));
    if (!authorization.allowed) return denied(authorization);
    const rateLimit = await mutationLimit(request, authorization.organization.id, authorization.user.email);
    if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);
    const db = getDb();
    const organizationId = authorization.organization.id;

    if (entity === "organization") {
      if (!authorization.platformAdmin) return Response.json({ error: "Somente o administrador da plataforma pode criar empresas." }, { status: 403 });
      const name = text(payload.name);
      const slug = text(payload.slug).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (!name || slug.length < 3) return Response.json({ error: "Informe nome e identificador válido para a empresa." }, { status: 400 });
      const id = crypto.randomUUID();
      const actor = await actorName();
      const results = await db.batch([
        db.insert(organizations).values({ id, name, slug, plan: text(payload.plan) || "Essencial" }).returning(),
        db.insert(pipelineStages).values(defaultStages.map(([stageName, color, probability, outcome], position) => ({ organizationId: id, name: stageName, color, probability, outcome, position }))),
        db.insert(auditLogs).values({ organizationId, actor, action: "criou", entity: "empresa", recordId: null, detail: `Empresa ${name} criada na plataforma.` }),
      ]);
      const [record] = results[0];
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "organizationMember") {
      if (getAccessConfig().authMode === "password") return Response.json({ error: "Na VPS, conceda acesso por convite para criar a conta com segurança." }, { status: 409 });
      const targetOrganizationId = text(payload.organizationId) || organizationId;
      if (!authorization.platformAdmin && targetOrganizationId !== organizationId) return Response.json({ error: "Você não pode administrar usuários de outra empresa." }, { status: 403 });
      const userEmail = cleanEmail(payload.userEmail);
      const displayName = text(payload.displayName);
      if (!userEmail || !displayName) return Response.json({ error: "Informe nome e e-mail do usuário." }, { status: 400 });
      const role = text(payload.role) || "Vendedor";
      if (role === "Super administrador" && !authorization.platformAdmin) return Response.json({ error: "Somente o super administrador pode conceder acesso à plataforma inteira." }, { status: 403 });
      const permissions = text(payload.permissions) || "workspace:read,commercial:write,pipeline:write,whatsapp:read";
      const actor = await actorName();
      const results = await db.batch([
        db.insert(organizationMembers).values({ organizationId: targetOrganizationId, userEmail, displayName, role, permissions }).returning(),
        db.insert(teamMembers).values({ organizationId: targetOrganizationId, name: displayName, email: userEmail, role: role === "Super administrador" ? "Administrador" : role, permissions, color: text(payload.color) || "#6d5dfc" }).onConflictDoUpdate({
          target: [teamMembers.organizationId, teamMembers.email],
          targetWhere: sql`${teamMembers.email} <> ''`,
          set: { name: displayName, role: role === "Super administrador" ? "Administrador" : role, permissions, status: "Ativo", updatedAt: new Date().toISOString() },
        }),
        db.insert(auditLogs).values({ organizationId, actor, action: "criou", entity: "usuário", recordId: null, detail: `${displayName} recebeu acesso à empresa.` }),
      ]);
      const [record] = results[0];
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "pipelineStage") {
      const name = text(payload.name);
      if (!name) return Response.json({ error: "Informe o nome da etapa." }, { status: 400 });
      const existing = await db.select().from(pipelineStages).where(eq(pipelineStages.organizationId, organizationId));
      const [record] = await db.insert(pipelineStages).values({ organizationId, name, color: text(payload.color) || "#6d5dfc", probability: Math.max(0, Math.min(100, number(payload.probability))), outcome: text(payload.outcome) || "open", position: existing.length }).returning();
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "whatsappConnection") {
      const provider = text(payload.provider) || "meta_cloud";
      const token = text(payload.token);
      if (!token) return Response.json({ error: "Informe o token da API para armazená-lo de forma criptografada." }, { status: 400 });
      const encrypted = await encryptSecret(token);
      const [record] = await db.insert(whatsappConnections).values({
        organizationId,
        provider,
        displayName: text(payload.displayName) || "WhatsApp principal",
        phoneNumberId: text(payload.phoneNumberId),
        businessAccountId: text(payload.businessAccountId),
        apiBaseUrl: text(payload.apiBaseUrl) || (provider === "evolution" ? "" : "https://graph.facebook.com/v23.0"),
        secretCiphertext: encrypted.ciphertext,
        secretIv: encrypted.iv,
        status: "Configurada",
      }).returning();
      const { secretCiphertext, secretIv, ...safeRecord } = record;
      return Response.json({ record: { ...safeRecord, hasSecret: Boolean(secretCiphertext && secretIv) } }, { status: 201 });
    }

    if (entity === "product") {
      const name = text(payload.name);
      if (!name) return Response.json({ error: "Informe o nome do produto." }, { status: 400 });
      const [record] = await db.insert(products).values({
        organizationId,
        name,
        category: text(payload.category) || "Sem categoria",
        description: text(payload.description),
        price: number(payload.price),
        promotionalPrice: payload.promotionalPrice ? number(payload.promotionalPrice) : null,
        minimumPrice: number(payload.minimumPrice),
        cost: number(payload.cost),
        status: text(payload.status) || "Ativo",
        deliveryDays: number(payload.deliveryDays),
        targetAudience: text(payload.targetAudience),
        problemSolved: text(payload.problemSolved),
        salesArguments: text(payload.salesArguments),
        objections: text(payload.objections),
        notes: text(payload.notes),
      }).returning();
      await logAction(organizationId, "criou", "produto", record.id, `Produto ${record.name} criado.`);
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "lead") {
      const name = text(payload.name);
      if (!name) return Response.json({ error: "Informe o nome do lead." }, { status: 400 });
      const requestedStageName = text(payload.status) || "Novo";
      const initialStage = (await db.select().from(pipelineStages).where(and(eq(pipelineStages.organizationId, organizationId), eq(pipelineStages.name, requestedStageName))).limit(1))[0];
      const [record] = await db.insert(leads).values({
        organizationId,
        name,
        company: text(payload.company),
        phone: text(payload.phone),
        whatsapp: text(payload.whatsapp),
        email: text(payload.email),
        instagram: text(payload.instagram),
        site: text(payload.site),
        city: text(payload.city),
        segment: text(payload.segment),
        source: text(payload.source) || "Indicação",
        productInterest: text(payload.productInterest),
        responsible: text(payload.responsible),
        status: initialStage?.name || requestedStageName,
        pipelineStageId: initialStage?.id || null,
        probability: initialStage?.probability || 0,
        potentialValue: number(payload.potentialValue),
        firstContact: text(payload.firstContact),
        lastContact: text(payload.lastContact),
        nextFollowup: text(payload.nextFollowup),
        notes: text(payload.notes),
      }).returning();
      await logAction(organizationId, "criou", "lead", record.id, `Lead ${record.name} adicionado.`);
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "sale") {
      const client = text(payload.client);
      const productName = text(payload.productName);
      if (!client || !productName) {
        return Response.json({ error: "Informe cliente e produto." }, { status: 400 });
      }
      const grossValue = number(payload.grossValue);
      const discount = number(payload.discount);
      const [record] = await db.insert(sales).values({
        organizationId,
        client,
        productId: payload.productId ? number(payload.productId) : null,
        productName,
        seller: text(payload.seller),
        grossValue,
        discount,
        finalValue: Math.max(0, grossValue - discount),
        cost: number(payload.cost),
        paymentMethod: text(payload.paymentMethod) || "Pix",
        date: text(payload.date) || toCentralDate(),
        status: text(payload.status) || "Pendente",
        notes: text(payload.notes),
      }).returning();
      await logAction(organizationId, "registrou", "venda", record.id, `Venda de ${record.productName} para ${record.client}.`);
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "task") {
      const title = text(payload.title);
      if (!title) return Response.json({ error: "Informe o título da tarefa." }, { status: 400 });
      const startAt = text(payload.startAt);
      const endAt = text(payload.endAt);
      if (startAt && endAt && new Date(endAt).getTime() <= new Date(startAt).getTime()) return Response.json({ error: "O término da tarefa deve ser posterior ao início." }, { status: 400 });
      const actor = await actorName();
      const [record] = await db.insert(tasks).values({
        organizationId,
        title,
        description: text(payload.description),
        responsible: text(payload.responsible),
        dueDate: text(payload.dueDate) || startAt.slice(0, 10),
        startAt,
        endAt,
        allDay: payload.allDay === true || payload.allDay === "true" || payload.allDay === "on",
        calendarColor: text(payload.calendarColor) || "#db8a19",
        reminderMinutes: "reminderMinutes" in payload ? number(payload.reminderMinutes) : 15,
        priority: text(payload.priority) || "Média",
        status: text(payload.status) || "A fazer",
        leadId: payload.leadId ? number(payload.leadId) : null,
        updatedBy: actor,
      }).returning();
      await logAction(organizationId, "criou", "tarefa", record.id, `Tarefa ${record.title} criada.`);
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "goal") {
      const name = text(payload.name);
      if (!name) return Response.json({ error: "Informe um nome para a meta." }, { status: 400 });
      const [record] = await db.insert(goals).values({
        organizationId,
        name,
        scope: text(payload.scope) || "Empresa",
        ownerName: text(payload.ownerName) || "Empresa",
        periodType: text(payload.periodType) || "Mensal",
        revenueTarget: number(payload.revenueTarget),
        salesTarget: number(payload.salesTarget),
        leadsTarget: number(payload.leadsTarget),
        meetingsTarget: number(payload.meetingsTarget),
        proposalsTarget: number(payload.proposalsTarget),
        startDate: text(payload.startDate),
        endDate: text(payload.endDate),
      }).returning();
      await logAction(organizationId, "criou", "meta", record.id, `Meta ${record.name} criada.`);
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "setting") {
      const key = text(payload.key);
      const value = text(payload.value);
      if (!key) return Response.json({ error: "Configuração inválida." }, { status: 400 });
      await db.insert(settings).values({ organizationId, key, value }).onConflictDoUpdate({
        target: [settings.organizationId, settings.key],
        set: { value, updatedAt: new Date().toISOString() },
      });
      await logAction(organizationId, "alterou", "configuração", null, `Configuração ${key} atualizada.`);
      return Response.json({ record: { key, value } });
    }

    if (entity === "teamMember") {
      const name = text(payload.name);
      if (!name) return Response.json({ error: "Informe o nome do integrante." }, { status: 400 });
      const [record] = await db.insert(teamMembers).values({
        organizationId,
        name,
        email: cleanEmail(payload.email),
        color: text(payload.color) || "#6d5dfc",
        role: text(payload.role) || "Vendedor",
        permissions: text(payload.permissions) || "calendar:write,documents:read,ai:read",
        status: text(payload.status) || "Ativo",
      }).returning();
      await logAction(organizationId, "criou", "integrante", record.id, `Perfil de ${record.name} criado.`);
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "calendarEvent") {
      const title = text(payload.title);
      const startAt = text(payload.startAt);
      const endAt = text(payload.endAt);
      const ownerId = number(payload.ownerId);
      if (!title || !startAt || !endAt || !ownerId) return Response.json({ error: "Informe título, início, fim e responsável." }, { status: 400 });
      if (new Date(endAt).getTime() <= new Date(startAt).getTime()) return Response.json({ error: "O horário de término deve ser posterior ao início." }, { status: 400 });
      const owner = (await db.select().from(teamMembers).where(and(eq(teamMembers.organizationId, organizationId), eq(teamMembers.id, ownerId))).limit(1))[0];
      if (!owner) return Response.json({ error: "Responsável inválido." }, { status: 400 });
      const participants = Array.from(new Set([
        ownerId,
        ...(Array.isArray(payload.participantIds) ? payload.participantIds.map(number).filter(Boolean) : []),
      ]));
      const validParticipants = await db.select({ id: teamMembers.id }).from(teamMembers).where(and(eq(teamMembers.organizationId, organizationId), inArray(teamMembers.id, participants)));
      if (validParticipants.length !== participants.length) return Response.json({ error: "Há um participante inválido neste evento." }, { status: 400 });
      const conflicts = await findCalendarConflicts(organizationId, startAt, endAt, participants);
      if (conflicts.length && payload.allowConflict !== true) return Response.json({
        error: `Conflito com ${conflicts[0].title}. Deseja salvar mesmo assim?`,
        code: "CALENDAR_CONFLICT",
        conflicts: conflicts.map((event) => ({ id: event.id, title: event.title, startAt: event.startAt, endAt: event.endAt })),
      }, { status: 409 });
      const actor = await actorName();
      const eventInsert = db.insert(calendarEvents).values({
        organizationId,
        title,
        description: text(payload.description),
        startAt,
        endAt,
        allDay: payload.allDay === true || payload.allDay === "true" || payload.allDay === "on",
        ownerId,
        visibility: text(payload.visibility) === "Privado" ? "Privado" : "Equipe",
        category: text(payload.category) || "Reunião",
        color: text(payload.color) || owner.color,
        location: text(payload.location),
        meetingLink: text(payload.meetingLink),
        leadId: number(payload.leadId) || null,
        taskId: number(payload.taskId) || null,
        followupLeadId: number(payload.followupLeadId) || null,
        recurrence: text(payload.recurrence) || "Nenhuma",
        reminderMinutes: number(payload.reminderMinutes),
        status: text(payload.status) || "Agendado",
        createdBy: actor,
        updatedBy: actor,
      }).returning();
      const [record] = await eventInsert;
      try {
        await db.batch([
          db.insert(eventParticipants).values(participants.map((memberId) => ({ organizationId, eventId: record.id, memberId }))),
          db.insert(eventAuditLogs).values({ organizationId, eventId: record.id, actor, action: "criou", detail: `Evento ${record.title} criado.` }),
          db.insert(auditLogs).values({ organizationId, actor, action: "criou", entity: "evento", recordId: record.id, detail: `Evento ${record.title} criado para ${owner.name}.` }),
        ]);
      } catch (error) {
        await db.delete(calendarEvents).where(and(eq(calendarEvents.organizationId, organizationId), eq(calendarEvents.id, record.id))).catch(() => undefined);
        throw error;
      }
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "niche") {
      const name = text(payload.name);
      if (!name) return Response.json({ error: "Informe o nome do nicho." }, { status: 400 });
      const existing = await db.select({ id: niches.id }).from(niches).where(and(eq(niches.organizationId, organizationId), eq(niches.name, name))).limit(1);
      if (existing.length) return Response.json({ error: "Já existe um nicho com esse nome." }, { status: 409 });
      const [record] = await db.insert(niches).values({
        organizationId,
        name,
        description: text(payload.description),
        color: text(payload.color) || "#6d5dfc",
        status: text(payload.status) || "Ativo",
        defaultResponsible: text(payload.defaultResponsible),
        recommendedProduct: text(payload.recommendedProduct),
      }).returning();
      await logAction(organizationId, "criou", "nicho", record.id, `Nicho ${record.name} criado.`);
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "importedLead") {
      const name = text(payload.name);
      const company = text(payload.company);
      if (!name && !company) return Response.json({ error: "Informe o nome ou a empresa." }, { status: 400 });
      const nicheId = number(payload.nicheId) || null;
      const niche = nicheId ? (await db.select().from(niches).where(and(eq(niches.organizationId, organizationId), eq(niches.id, nicheId))).limit(1))[0] : null;
      const [record] = await db.insert(importedLeads).values({
        organizationId,
        name, company, nicheId, nicheName: niche?.name || text(payload.nicheName) || "Sem nicho",
        phone: text(payload.phone), whatsapp: text(payload.whatsapp), email: cleanEmail(payload.email),
        instagram: text(payload.instagram), site: text(payload.site), city: text(payload.city), state: text(payload.state),
        source: text(payload.source) || "Cadastro manual", responsible: text(payload.responsible) || niche?.defaultResponsible || "",
        contactStatus: validContactStatus(payload.contactStatus) ? text(payload.contactStatus) : "Não contatado",
        productInterest: text(payload.productInterest) || niche?.recommendedProduct || "",
        potentialValue: number(payload.potentialValue), lastContact: text(payload.lastContact), nextFollowup: text(payload.nextFollowup),
        notes: text(payload.notes), customFields: cleanCustomFields(payload.customFields),
      }).returning();
      await logAction(organizationId, "criou", "lead da base", record.id, `${record.company || record.name} adicionado à Base de Leads.`);
      return Response.json({ record }, { status: 201 });
    }

    if (entity === "leadImport") {
      const rows = Array.isArray(payload.rows) ? payload.rows.slice(0, 2000) as Record<string, unknown>[] : [];
      if (!rows.length) return Response.json({ error: "Nenhuma linha válida para importar." }, { status: 400 });
      if ((payload.rows as unknown[]).length > 2000) return Response.json({ error: "O limite é de 2.000 leads por importação." }, { status: 400 });
      const duplicateStrategy = ["skip", "fill", "keep"].includes(text(payload.duplicateStrategy)) ? text(payload.duplicateStrategy) : "skip";
      const actor = await actorName();
      const [batch] = await db.insert(leadImportBatches).values({
        organizationId,
        fileName: text(payload.fileName) || "Colagem manual",
        source: text(payload.source) || "Colagem",
        importedBy: actor,
        totalRows: rows.length,
      }).returning();
      const current = await db.select().from(importedLeads).where(eq(importedLeads.organizationId, organizationId));
      const currentNiches = await db.select().from(niches).where(eq(niches.organizationId, organizationId));
      const nicheMap = new Map(currentNiches.map(item => [item.name.toLowerCase(), item]));
      const working = [...current];
      let imported = 0, duplicates = 0, skipped = 0, errors = 0;
      const foundNiches = new Set<string>();

      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        const rowStrategy = ["skip", "fill", "keep"].includes(text(row.duplicateAction)) ? text(row.duplicateAction) : duplicateStrategy;
        const name = text(row.name), company = text(row.company);
        if (!name && !company) {
          errors += 1;
          await db.insert(importErrors).values({ organizationId, batchId: batch.id, rowNumber: index + 2, error: "Nome ou empresa ausente", rawData: JSON.stringify(row).slice(0, 4000) });
          continue;
        }
        let nicheName = text(row.nicheName) || "Sem nicho";
        let niche = nicheMap.get(nicheName.toLowerCase());
        if (!niche && nicheName !== "Sem nicho") {
          const [created] = await db.insert(niches).values({ organizationId, name: nicheName }).returning();
          niche = created;
          nicheMap.set(nicheName.toLowerCase(), created);
        }
        if (niche) { nicheName = niche.name; foundNiches.add(niche.name); }
        const email = cleanEmail(row.email), phone = cleanPhone(row.phone), whatsapp = cleanPhone(row.whatsapp);
        const site = cleanKey(row.site), instagram = cleanKey(row.instagram), companyKey = cleanKey(company), nameKey = cleanKey(name);
        const duplicate = working.find(item =>
          (email && cleanEmail(item.email) === email) ||
          (whatsapp && cleanPhone(item.whatsapp) === whatsapp) ||
          (phone && cleanPhone(item.phone) === phone) ||
          (site && cleanKey(item.site) === site) ||
          (instagram && cleanKey(item.instagram) === instagram) ||
          (companyKey && nameKey && cleanKey(item.company) === companyKey && cleanKey(item.name) === nameKey)
        );
        if (duplicate) {
          duplicates += 1;
          if (rowStrategy === "skip") { skipped += 1; continue; }
          if (rowStrategy === "fill") {
            const fill: Partial<typeof importedLeads.$inferInsert> = { updatedAt: new Date().toISOString() };
            const values: Record<string, string | number> = {
              name, company, phone: text(row.phone), whatsapp: text(row.whatsapp), email,
              instagram: text(row.instagram), site: text(row.site), city: text(row.city), state: text(row.state),
              source: text(row.source), responsible: text(row.responsible), productInterest: text(row.productInterest),
              lastContact: text(row.lastContact), nextFollowup: text(row.nextFollowup), notes: text(row.notes),
              customFields: cleanCustomFields(row.customFields),
            };
            Object.entries(values).forEach(([key, value]) => {
              const field = key as keyof typeof duplicate;
              if (!duplicate[field] && value) (fill as Record<string, unknown>)[key] = value;
            });
            const incomingCustom = cleanCustomFields(row.customFields);
            if (incomingCustom !== "{}") fill.customFields = JSON.stringify({ ...JSON.parse(cleanCustomFields(duplicate.customFields)), ...JSON.parse(incomingCustom) });
            if (!duplicate.nicheId && niche) { fill.nicheId = niche.id; fill.nicheName = niche.name; }
            if (!duplicate.potentialValue && number(row.potentialValue)) fill.potentialValue = number(row.potentialValue);
            const [updated] = await db.update(importedLeads).set(fill).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.id, duplicate.id))).returning();
            Object.assign(duplicate, updated);
            imported += 1;
            continue;
          }
        }
        const [created] = await db.insert(importedLeads).values({
          organizationId,
          batchId: batch.id, name, company, nicheId: niche?.id || null, nicheName,
          phone: text(row.phone), whatsapp: text(row.whatsapp), email,
          instagram: text(row.instagram), site: text(row.site), city: text(row.city), state: text(row.state),
          source: text(row.source) || text(payload.source) || "Importação",
          responsible: text(row.responsible) || niche?.defaultResponsible || "",
          contactStatus: validContactStatus(row.contactStatus) ? text(row.contactStatus) : "Não contatado",
          productInterest: text(row.productInterest) || niche?.recommendedProduct || "",
          potentialValue: number(row.potentialValue), lastContact: text(row.lastContact), nextFollowup: text(row.nextFollowup),
          notes: text(row.notes), customFields: cleanCustomFields(row.customFields),
        }).returning();
        working.push(created);
        imported += 1;
      }
      await db.update(leadImportBatches).set({ importedRows: imported, duplicateRows: duplicates, skippedRows: skipped, errorRows: errors, nichesFound: foundNiches.size }).where(and(eq(leadImportBatches.organizationId, organizationId), eq(leadImportBatches.id, batch.id)));
      await logAction(organizationId, "importou", "base de leads", batch.id, `${imported} leads processados; ${duplicates} duplicados; ${errors} erros.`);
      return Response.json({ record: { ...batch, importedRows: imported, duplicateRows: duplicates, skippedRows: skipped, errorRows: errors }, imported, duplicates, skipped, errors }, { status: 201 });
    }

    if (entity === "pipelineFromBase") {
      const sourceId = number(payload.id);
      const source = (await db.select().from(importedLeads).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.id, sourceId))).limit(1))[0];
      if (!source) return Response.json({ error: "Lead da base não encontrado." }, { status: 404 });
      if (source.pipelineLeadId) return Response.json({ error: "Este lead já está na pipeline." }, { status: 409 });
      const requestedStageName = text(payload.status) || "Novo";
      const initialStage = (await db.select().from(pipelineStages).where(and(eq(pipelineStages.organizationId, organizationId), eq(pipelineStages.name, requestedStageName))).limit(1))[0];
      const [pipelineLead] = await db.insert(leads).values({
        organizationId,
        name: source.name || source.company, company: source.company, phone: source.phone, whatsapp: source.whatsapp,
        email: source.email, instagram: source.instagram, site: source.site, city: source.city,
        segment: source.nicheName, source: source.source, productInterest: text(payload.productInterest) || source.productInterest,
        responsible: text(payload.responsible) || source.responsible, status: initialStage?.name || requestedStageName,
        pipelineStageId: initialStage?.id || null, probability: initialStage?.probability || 0,
        potentialValue: "potentialValue" in payload ? number(payload.potentialValue) : source.potentialValue,
        nextFollowup: text(payload.nextFollowup) || source.nextFollowup,
        notes: [source.notes, text(payload.notes)].filter(Boolean).join("\n"),
      }).returning();
      try {
        await db.batch([
          db.insert(leadPipelineLinks).values({ organizationId, importedLeadId: source.id, pipelineLeadId: pipelineLead.id }),
          db.update(importedLeads).set({ pipelineLeadId: pipelineLead.id, updatedAt: new Date().toISOString() }).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.id, source.id))),
          db.insert(auditLogs).values({ organizationId, actor: await actorName(), action: "enviou", entity: "pipeline", recordId: pipelineLead.id, detail: `${source.company || source.name} enviado da Base de Leads para a pipeline.` }),
        ]);
      } catch (error) {
        await db.delete(leads).where(and(eq(leads.organizationId, organizationId), eq(leads.id, pipelineLead.id))).catch(() => undefined);
        throw error;
      }
      return Response.json({ record: pipelineLead }, { status: 201 });
    }

    if (entity === "bulkImportedLead") {
      const ids = Array.isArray(payload.ids) ? payload.ids.map(number).filter(Boolean).slice(0, 2000) : [];
      if (!ids.length) return Response.json({ error: "Selecione ao menos um lead." }, { status: 400 });
      const updates: Partial<typeof importedLeads.$inferInsert> = { updatedAt: new Date().toISOString() };
      if ("contactStatus" in payload) {
        const status = text(payload.contactStatus);
        if (!validContactStatus(status)) return Response.json({ error: "Status inválido." }, { status: 400 });
        updates.contactStatus = status;
        if (status !== "Não contatado") updates.lastContact = toCentralDate();
      }
      if ("responsible" in payload) updates.responsible = text(payload.responsible);
      if ("nicheId" in payload) {
        const nicheId = number(payload.nicheId);
        const niche = (await db.select().from(niches).where(and(eq(niches.organizationId, organizationId), eq(niches.id, nicheId))).limit(1))[0];
        if (!niche) return Response.json({ error: "Nicho inválido." }, { status: 400 });
        updates.nicheId = niche.id; updates.nicheName = niche.name;
      }
      if (Object.keys(updates).length === 1) return Response.json({ error: "Escolha uma alteração em massa." }, { status: 400 });
      const before = updates.contactStatus ? await db.select({ id: importedLeads.id, contactStatus: importedLeads.contactStatus }).from(importedLeads).where(and(eq(importedLeads.organizationId, organizationId), inArray(importedLeads.id, ids))) : [];
      await db.update(importedLeads).set(updates).where(and(eq(importedLeads.organizationId, organizationId), inArray(importedLeads.id, ids)));
      if (updates.contactStatus) {
        const actor = await actorName();
        for (const item of before) await db.insert(leadContactHistory).values({ organizationId, importedLeadId: item.id, actor, oldStatus: item.contactStatus, newStatus: updates.contactStatus, note: "Alteração em massa" });
      }
      await logAction(organizationId, "atualizou", "base de leads", null, `${ids.length} leads atualizados em massa.`);
      return Response.json({ ok: true, count: ids.length });
    }

    if (entity === "bulkPipelineFromBase") {
      const ids = Array.isArray(payload.ids) ? payload.ids.map(number).filter(Boolean).slice(0, 200) : [];
      if (!ids.length) return Response.json({ error: "Selecione ao menos um lead." }, { status: 400 });
      const sources = await db.select().from(importedLeads).where(and(eq(importedLeads.organizationId, organizationId), inArray(importedLeads.id, ids)));
      const requestedStageName = text(payload.status) || "Novo";
      const initialStage = (await db.select().from(pipelineStages).where(and(eq(pipelineStages.organizationId, organizationId), eq(pipelineStages.name, requestedStageName))).limit(1))[0];
      let createdCount = 0;
      for (const source of sources) {
        if (source.pipelineLeadId) continue;
        const [pipelineLead] = await db.insert(leads).values({
          organizationId,
          name: source.name || source.company, company: source.company, phone: source.phone, whatsapp: source.whatsapp,
          email: source.email, instagram: source.instagram, site: source.site, city: source.city,
          segment: source.nicheName, source: source.source, productInterest: source.productInterest,
          responsible: text(payload.responsible) || source.responsible, status: initialStage?.name || requestedStageName,
          pipelineStageId: initialStage?.id || null, probability: initialStage?.probability || 0,
          potentialValue: source.potentialValue, nextFollowup: source.nextFollowup, notes: source.notes,
        }).returning();
        await db.insert(leadPipelineLinks).values({ organizationId, importedLeadId: source.id, pipelineLeadId: pipelineLead.id });
        await db.update(importedLeads).set({ pipelineLeadId: pipelineLead.id, updatedAt: new Date().toISOString() }).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.id, source.id)));
        createdCount += 1;
      }
      await logAction(organizationId, "enviou", "pipeline", null, `${createdCount} leads enviados em massa da Base de Leads.`);
      return Response.json({ ok: true, count: createdCount }, { status: 201 });
    }

    if (entity === "bulkDeleteImportedLead") {
      const ids = Array.isArray(payload.ids) ? payload.ids.map(number).filter(Boolean).slice(0, 2000) : [];
      if (payload.confirmed !== true || !ids.length) return Response.json({ error: "Confirme a exclusão dos leads selecionados." }, { status: 400 });
      await db.delete(leadContactHistory).where(and(eq(leadContactHistory.organizationId, organizationId), inArray(leadContactHistory.importedLeadId, ids)));
      await db.delete(leadPipelineLinks).where(and(eq(leadPipelineLinks.organizationId, organizationId), inArray(leadPipelineLinks.importedLeadId, ids)));
      await db.delete(importedLeads).where(and(eq(importedLeads.organizationId, organizationId), inArray(importedLeads.id, ids)));
      await logAction(organizationId, "excluiu", "base de leads", null, `${ids.length} leads excluídos em massa após confirmação.`);
      return Response.json({ ok: true, count: ids.length });
    }

    return Response.json({ error: "Tipo de registro inválido." }, { status: 400 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    await ensureSchema();
    const invalidRequest = invalidJsonRequest(request);
    if (invalidRequest) return invalidRequest;
    const payload = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!payload || Array.isArray(payload)) return Response.json({ error: "Envie um objeto JSON válido." }, { status: 400 });
    const entity = text(payload.entity);
    const permission = permissionFor(entity, "PATCH");
    if (!permission) return Response.json({ error: "Tipo de registro inválido." }, { status: 400 });
    const authorization = await authorizeWorkspace(permission, requestedOrganization(request));
    if (!authorization.allowed) return denied(authorization);
    const rateLimit = await mutationLimit(request, authorization.organization.id, authorization.user.email);
    if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);
    const id = number(payload.id);
    if (!id) return Response.json({ error: "Registro inválido." }, { status: 400 });
    const db = getDb();
    const organizationId = authorization.organization.id;

    if (entity === "organizationMember") {
      const current = (await db.select().from(organizationMembers).where(eq(organizationMembers.id, id)).limit(1))[0];
      if (!current || current.organizationId !== organizationId) return Response.json({ error: "Usuário não encontrado nesta empresa." }, { status: 404 });
      if (current.platformAdmin || current.role === "Super administrador") return Response.json({ error: "A identidade mestre não pode ser alterada dentro de uma empresa." }, { status: 403 });
      if ("userEmail" in payload && cleanEmail(payload.userEmail) !== current.userEmail) return Response.json({ error: "O identificador de acesso não pode ser alterado por esta operação." }, { status: 400 });
      const requestedRole = "role" in payload ? text(payload.role) : current.role;
      const requestedStatus = "status" in payload ? text(payload.status) : current.status;
      const members = await db.select({ role: organizationMembers.role, status: organizationMembers.status, id: organizationMembers.id })
        .from(organizationMembers).where(eq(organizationMembers.organizationId, organizationId));
      const validation = validateTenantMembershipChange({
        actorEmail: authorization.user.email,
        targetEmail: current.userEmail,
        targetRole: current.role,
        targetStatus: current.status,
        ownerEmail: authorization.organization.ownerEmail,
        requestedRole,
        requestedStatus,
        activeAdministratorsWithoutTarget: members.filter((member) => member.id !== current.id && isActiveAdministrator(member.role, member.status)).length,
        platformAdministrator: authorization.platformAdmin,
      });
      if (!validation.allowed) return Response.json({ error: validation.error }, { status: validation.status });
      const displayName = "displayName" in payload ? text(payload.displayName).slice(0, 120) : current.displayName;
      const updatedAt = new Date().toISOString();
      const administratorGuard = isActiveAdministrator(validation.role, validation.status)
        ? sql`1 = 1`
        : sql`EXISTS (SELECT 1 FROM organization_members other WHERE other.organization_id = ${organizationId} AND other.id <> ${id} AND other.status = 'Ativo' AND other.role IN ('Proprietário', 'Administrador'))`;
      const [record] = await db.update(organizationMembers).set({ displayName, role: validation.role, permissions: validation.permissions, status: validation.status, updatedAt })
        .where(and(eq(organizationMembers.id, id), eq(organizationMembers.organizationId, current.organizationId), administratorGuard)).returning();
      if (!record) return Response.json({ error: "A empresa precisa manter pelo menos um administrador ativo." }, { status: 409 });
      await db.update(teamMembers).set({ name: displayName, role: validation.role, permissions: validation.permissions, status: validation.status, updatedAt })
        .where(and(eq(teamMembers.organizationId, organizationId), eq(teamMembers.email, current.userEmail)));
      if (record?.status !== "Ativo") await db.update(userSessions).set({ revokedAt: new Date().toISOString() }).where(eq(userSessions.userEmail, record.userEmail));
      await logAction(organizationId, "atualizou", "usuário", id, `Acesso de ${record?.displayName || current.displayName} atualizado.`);
      return Response.json({ record });
    }

    if (entity === "pipelineStage") {
      const updates: Partial<typeof pipelineStages.$inferInsert> = { updatedAt: new Date().toISOString() };
      if ("name" in payload) updates.name = text(payload.name);
      if ("color" in payload) updates.color = text(payload.color);
      if ("probability" in payload) updates.probability = Math.max(0, Math.min(100, number(payload.probability)));
      if ("position" in payload) updates.position = number(payload.position);
      if ("outcome" in payload) updates.outcome = text(payload.outcome);
      const [record] = await db.update(pipelineStages).set(updates).where(and(eq(pipelineStages.organizationId, organizationId), eq(pipelineStages.id, id))).returning();
      if (!record) return Response.json({ error: "Etapa não encontrada." }, { status: 404 });
      return Response.json({ record });
    }

    if (entity === "whatsappConnection") {
      const updates: Partial<typeof whatsappConnections.$inferInsert> = { updatedAt: new Date().toISOString() };
      const fields = ["provider", "displayName", "phoneNumberId", "businessAccountId", "apiBaseUrl", "status"] as const;
      fields.forEach((field) => { if (field in payload) updates[field] = text(payload[field]); });
      if (text(payload.token)) {
        const encrypted = await encryptSecret(text(payload.token));
        updates.secretCiphertext = encrypted.ciphertext;
        updates.secretIv = encrypted.iv;
      }
      const [record] = await db.update(whatsappConnections).set(updates).where(and(eq(whatsappConnections.organizationId, organizationId), eq(whatsappConnections.id, id))).returning();
      if (!record) return Response.json({ error: "Conexão não encontrada." }, { status: 404 });
      const { secretCiphertext: cipher, secretIv: iv, ...safeRecord } = record;
      return Response.json({ record: { ...safeRecord, hasSecret: Boolean(cipher && iv) } });
    }

    if (entity === "lead") {
      const updates: Partial<typeof leads.$inferInsert> = { updatedAt: new Date().toISOString() };
      const fields = ["name", "company", "phone", "whatsapp", "email", "instagram", "site", "city", "segment", "source", "productInterest", "responsible", "status", "firstContact", "lastContact", "nextFollowup", "notes"] as const;
      fields.forEach((field) => { if (field in payload) updates[field] = text(payload[field]); });
      if ("potentialValue" in payload) updates.potentialValue = number(payload.potentialValue);
      if ("lostReason" in payload) updates.lostReason = text(payload.lostReason);
      if ("pipelineStageId" in payload) {
        const stageId = number(payload.pipelineStageId);
        const stage = (await db.select().from(pipelineStages).where(and(eq(pipelineStages.organizationId, organizationId), eq(pipelineStages.id, stageId))).limit(1))[0];
        if (!stage) return Response.json({ error: "Etapa do funil inválida." }, { status: 400 });
        updates.pipelineStageId = stage.id;
        updates.status = stage.name;
        updates.probability = stage.probability;
      }
      const [record] = await db.update(leads).set(updates).where(and(eq(leads.organizationId, organizationId), eq(leads.id, id))).returning();
      if (!record) return Response.json({ error: "Lead não encontrado nesta empresa." }, { status: 404 });
      await logAction(organizationId, "atualizou", "lead", id, `Lead ${record?.name || id} atualizado.`);
      return Response.json({ record });
    }

    if (entity === "teamMember") {
      const updates: Partial<typeof teamMembers.$inferInsert> = { updatedAt: new Date().toISOString() };
      if (["email", "role", "permissions", "status"].some((field) => field in payload)) return Response.json({ error: "Função, status e acesso devem ser alterados no gerenciamento de usuários." }, { status: 400 });
      const fields = ["name", "color"] as const;
      fields.forEach((field) => { if (field in payload) updates[field] = text(payload[field]); });
      const [record] = await db.update(teamMembers).set(updates).where(and(eq(teamMembers.organizationId, organizationId), eq(teamMembers.id, id))).returning();
      if (!record) return Response.json({ error: "Integrante não encontrado." }, { status: 404 });
      await logAction(organizationId, "atualizou", "integrante", id, `Perfil de ${record.name} atualizado.`);
      return Response.json({ record });
    }

    if (entity === "calendarEvent") {
      const current = (await db.select().from(calendarEvents).where(and(eq(calendarEvents.organizationId, organizationId), eq(calendarEvents.id, id))).limit(1))[0];
      if (!current) return Response.json({ error: "Evento não encontrado." }, { status: 404 });
      if (payload.version && number(payload.version) !== current.version) return Response.json({ error: "Este evento foi alterado por outra pessoa. Atualize a agenda antes de salvar.", code: "VERSION_CONFLICT" }, { status: 409 });
      const startAt = "startAt" in payload ? text(payload.startAt) : current.startAt;
      const endAt = "endAt" in payload ? text(payload.endAt) : current.endAt;
      const ownerId = "ownerId" in payload ? number(payload.ownerId) : current.ownerId;
      if (!startAt || !endAt || new Date(endAt).getTime() <= new Date(startAt).getTime()) return Response.json({ error: "O horário de término deve ser posterior ao início." }, { status: 400 });
      const currentParticipants = await db.select({ memberId: eventParticipants.memberId }).from(eventParticipants).where(and(eq(eventParticipants.organizationId, organizationId), eq(eventParticipants.eventId, id)));
      const requestedParticipants = Array.isArray(payload.participantIds)
        ? payload.participantIds.map(number).filter(Boolean)
        : currentParticipants.map((item) => item.memberId);
      const participants = Array.from(new Set([ownerId, ...requestedParticipants]));
      const validParticipants = await db.select({ id: teamMembers.id }).from(teamMembers).where(and(eq(teamMembers.organizationId, organizationId), inArray(teamMembers.id, participants)));
      if (validParticipants.length !== participants.length) return Response.json({ error: "Há um participante inválido neste evento." }, { status: 400 });
      const conflicts = await findCalendarConflicts(organizationId, startAt, endAt, participants, id);
      if (conflicts.length && payload.allowConflict !== true) return Response.json({ error: `Conflito com ${conflicts[0].title}. Deseja salvar mesmo assim?`, code: "CALENDAR_CONFLICT", conflicts }, { status: 409 });
      const actor = await actorName();
      const updates: Partial<typeof calendarEvents.$inferInsert> = { updatedAt: new Date().toISOString(), updatedBy: actor, version: current.version + 1 };
      const fields = ["title", "description", "startAt", "endAt", "visibility", "category", "color", "location", "meetingLink", "recurrence", "status"] as const;
      fields.forEach((field) => { if (field in payload) updates[field] = text(payload[field]); });
      if ("allDay" in payload) updates.allDay = payload.allDay === true || payload.allDay === "true" || payload.allDay === "on";
      if ("ownerId" in payload) updates.ownerId = ownerId;
      if ("reminderMinutes" in payload) updates.reminderMinutes = number(payload.reminderMinutes);
      if ("leadId" in payload) updates.leadId = number(payload.leadId) || null;
      if ("taskId" in payload) updates.taskId = number(payload.taskId) || null;
      if ("followupLeadId" in payload) updates.followupLeadId = number(payload.followupLeadId) || null;
      const [record] = await db.update(calendarEvents).set(updates).where(and(eq(calendarEvents.organizationId, organizationId), eq(calendarEvents.id, id))).returning();
      if (Array.isArray(payload.participantIds)) {
        await db.delete(eventParticipants).where(and(eq(eventParticipants.organizationId, organizationId), eq(eventParticipants.eventId, id)));
        if (participants.length) await db.insert(eventParticipants).values(participants.map((memberId) => ({ organizationId, eventId: id, memberId })));
      }
      await db.insert(eventAuditLogs).values({ organizationId, eventId: id, actor, action: "atualizou", detail: `Evento ${record.title} atualizado (versão ${record.version}).` });
      await logAction(organizationId, "atualizou", "evento", id, `Evento ${record.title} atualizado.`);
      return Response.json({ record });
    }

    if (entity === "niche") {
      const updates: Partial<typeof niches.$inferInsert> = { updatedAt: new Date().toISOString() };
      const fields = ["name", "description", "color", "status", "defaultResponsible", "recommendedProduct"] as const;
      fields.forEach((field) => { if (field in payload) updates[field] = text(payload[field]); });
      if (updates.name) {
        const same = await db.select({ id: niches.id }).from(niches).where(and(eq(niches.organizationId, organizationId), eq(niches.name, updates.name))).limit(1);
        if (same.length && same[0].id !== id) return Response.json({ error: "Já existe um nicho com esse nome." }, { status: 409 });
      }
      const [record] = await db.update(niches).set(updates).where(and(eq(niches.organizationId, organizationId), eq(niches.id, id))).returning();
      if (!record) return Response.json({ error: "Nicho não encontrado." }, { status: 404 });
      if (updates.name) await db.update(importedLeads).set({ nicheName: updates.name, updatedAt: new Date().toISOString() }).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.nicheId, id)));
      await logAction(organizationId, "atualizou", "nicho", id, `Nicho ${record.name} atualizado.`);
      return Response.json({ record });
    }

    if (entity === "importedLead") {
      const current = (await db.select().from(importedLeads).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.id, id))).limit(1))[0];
      if (!current) return Response.json({ error: "Lead da base não encontrado." }, { status: 404 });
      const updates: Partial<typeof importedLeads.$inferInsert> = { updatedAt: new Date().toISOString() };
      const fields = ["name", "company", "phone", "whatsapp", "email", "instagram", "site", "city", "state", "source", "responsible", "contactStatus", "productInterest", "lastContact", "nextFollowup", "notes"] as const;
      fields.forEach((field) => { if (field in payload) updates[field] = text(payload[field]); });
      if (updates.contactStatus && !validContactStatus(updates.contactStatus)) return Response.json({ error: "Status inválido." }, { status: 400 });
      if ("customFields" in payload) updates.customFields = cleanCustomFields(payload.customFields);
      if (updates.contactStatus && updates.contactStatus !== "Não contatado" && !("lastContact" in payload)) updates.lastContact = toCentralDate();
      if ("potentialValue" in payload) updates.potentialValue = number(payload.potentialValue);
      if ("nicheId" in payload) {
        const nicheId = number(payload.nicheId);
        if (nicheId) {
          const niche = (await db.select().from(niches).where(and(eq(niches.organizationId, organizationId), eq(niches.id, nicheId))).limit(1))[0];
          if (!niche) return Response.json({ error: "Nicho inválido." }, { status: 400 });
          updates.nicheId = niche.id; updates.nicheName = niche.name;
        } else { updates.nicheId = null; updates.nicheName = "Sem nicho"; }
      }
      const [record] = await db.update(importedLeads).set(updates).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.id, id))).returning();
      if (updates.contactStatus && updates.contactStatus !== current.contactStatus) {
        await db.insert(leadContactHistory).values({ organizationId, importedLeadId: id, actor: await actorName(), oldStatus: current.contactStatus, newStatus: updates.contactStatus, note: text(payload.statusNote) });
      }
      await logAction(organizationId, "atualizou", "lead da base", id, `${record.company || record.name} atualizado.`);
      return Response.json({ record });
    }

    if (entity === "product") {
      const updates: Partial<typeof products.$inferInsert> = { updatedAt: new Date().toISOString() };
      const textFields = ["name", "category", "description", "status", "targetAudience", "problemSolved", "salesArguments", "objections", "notes"] as const;
      textFields.forEach((field) => { if (field in payload) updates[field] = text(payload[field]); });
      const numericFields = ["price", "promotionalPrice", "minimumPrice", "cost", "deliveryDays"] as const;
      numericFields.forEach((field) => { if (field in payload) updates[field] = number(payload[field]); });
      const [record] = await db.update(products).set(updates).where(and(eq(products.organizationId, organizationId), eq(products.id, id))).returning();
      await logAction(organizationId, "atualizou", "produto", id, `Produto ${record?.name || id} atualizado.`);
      return Response.json({ record });
    }

    if (entity === "goal") {
      const updates: Partial<typeof goals.$inferInsert> = { updatedAt: new Date().toISOString() };
      const textFields = ["name", "scope", "ownerName", "periodType", "startDate", "endDate"] as const;
      const numericFields = ["revenueTarget", "salesTarget", "leadsTarget", "meetingsTarget", "proposalsTarget"] as const;
      textFields.forEach((field) => { if (field in payload) updates[field] = text(payload[field]); });
      numericFields.forEach((field) => { if (field in payload) updates[field] = number(payload[field]); });
      if ("name" in payload && !updates.name) return Response.json({ error: "Informe um nome para a meta." }, { status: 400 });
      const [record] = await db.update(goals).set(updates).where(and(eq(goals.organizationId, organizationId), eq(goals.id, id))).returning();
      if (!record) return Response.json({ error: "Meta não encontrada." }, { status: 404 });
      await logAction(organizationId, "atualizou", "meta", id, `Meta ${record.name} atualizada.`);
      return Response.json({ record });
    }

    if (entity === "sale") {
      const updates: Partial<typeof sales.$inferInsert> = { updatedAt: new Date().toISOString() };
      const textFields = ["client", "productName", "seller", "paymentMethod", "date", "status", "notes"] as const;
      textFields.forEach((field) => { if (field in payload) updates[field] = text(payload[field]); });
      const numericFields = ["grossValue", "discount", "cost"] as const;
      numericFields.forEach((field) => { if (field in payload) updates[field] = number(payload[field]); });
      const current = await db.select().from(sales).where(and(eq(sales.organizationId, organizationId), eq(sales.id, id))).limit(1);
      const gross = updates.grossValue ?? current[0]?.grossValue ?? 0;
      const discount = updates.discount ?? current[0]?.discount ?? 0;
      updates.finalValue = Math.max(0, gross - discount);
      const [record] = await db.update(sales).set(updates).where(and(eq(sales.organizationId, organizationId), eq(sales.id, id))).returning();
      await logAction(organizationId, "atualizou", "venda", id, `Venda ${id} atualizada para ${record?.status || "novo status"}.`);
      return Response.json({ record });
    }

    if (entity === "task") {
      const current = (await db.select().from(tasks).where(and(eq(tasks.organizationId, organizationId), eq(tasks.id, id))).limit(1))[0];
      if (!current) return Response.json({ error: "Tarefa não encontrada." }, { status: 404 });
      const updates: Partial<typeof tasks.$inferInsert> = { updatedAt: new Date().toISOString(), updatedBy: await actorName() };
      const fields = ["title", "description", "responsible", "dueDate", "startAt", "endAt", "calendarColor", "priority", "status"] as const;
      fields.forEach((field) => { if (field in payload) updates[field] = text(payload[field]); });
      if ("allDay" in payload) updates.allDay = payload.allDay === true || payload.allDay === "true" || payload.allDay === "on";
      if ("reminderMinutes" in payload) updates.reminderMinutes = number(payload.reminderMinutes);
      if ("leadId" in payload) updates.leadId = number(payload.leadId) || null;
      const nextStart = updates.startAt ?? current.startAt;
      const nextEnd = updates.endAt ?? current.endAt;
      if (nextStart && nextEnd && new Date(nextEnd).getTime() <= new Date(nextStart).getTime()) return Response.json({ error: "O término da tarefa deve ser posterior ao início." }, { status: 400 });
      if (updates.startAt && !("dueDate" in payload)) updates.dueDate = updates.startAt.slice(0, 10);
      const [record] = await db.update(tasks).set(updates).where(and(eq(tasks.organizationId, organizationId), eq(tasks.id, id))).returning();
      await logAction(organizationId, "atualizou", "tarefa", id, `Tarefa ${record?.title || id} atualizada.`);
      return Response.json({ record });
    }

    return Response.json({ error: "Tipo de registro inválido." }, { status: 400 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    await ensureSchema();
    const invalidRequest = invalidJsonRequest(request);
    if (invalidRequest) return invalidRequest;
    const payload = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!payload || Array.isArray(payload)) return Response.json({ error: "Envie um objeto JSON válido." }, { status: 400 });
    const entity = text(payload.entity);
    const permission = permissionFor(entity, "DELETE");
    if (!permission) return Response.json({ error: "Tipo de registro inválido." }, { status: 400 });
    const authorization = await authorizeWorkspace(permission, requestedOrganization(request));
    if (!authorization.allowed) return denied(authorization);
    const rateLimit = await mutationLimit(request, authorization.organization.id, authorization.user.email);
    if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);
    const id = number(payload.id);
    if (!id) return Response.json({ error: "Registro inválido." }, { status: 400 });
    const db = getDb();
    const organizationId = authorization.organization.id;

    if (entity === "organizationMember") {
      const current = (await db.select().from(organizationMembers).where(eq(organizationMembers.id, id)).limit(1))[0];
      if (!current || current.organizationId !== organizationId) return Response.json({ error: "Usuário não encontrado." }, { status: 404 });
      if (current.platformAdmin || current.role === "Super administrador") return Response.json({ error: "A identidade mestre não pode ser removida dentro de uma empresa." }, { status: 403 });
      const members = await db.select({ role: organizationMembers.role, status: organizationMembers.status, id: organizationMembers.id })
        .from(organizationMembers).where(eq(organizationMembers.organizationId, organizationId));
      const validation = validateTenantMembershipChange({
        actorEmail: authorization.user.email,
        targetEmail: current.userEmail,
        targetRole: current.role,
        targetStatus: current.status,
        ownerEmail: authorization.organization.ownerEmail,
        requestedRole: current.role,
        requestedStatus: "Inativo",
        activeAdministratorsWithoutTarget: members.filter((member) => member.id !== current.id && isActiveAdministrator(member.role, member.status)).length,
        platformAdministrator: authorization.platformAdmin,
      });
      if (!validation.allowed) return Response.json({ error: validation.error }, { status: validation.status });
      const updatedAt = new Date().toISOString();
      const [record] = await db.update(organizationMembers).set({ status: "Inativo", updatedAt }).where(and(
        eq(organizationMembers.id, id),
        eq(organizationMembers.organizationId, current.organizationId),
        sql`EXISTS (SELECT 1 FROM organization_members other WHERE other.organization_id = ${organizationId} AND other.id <> ${id} AND other.status = 'Ativo' AND other.role IN ('Proprietário', 'Administrador'))`,
      )).returning({ id: organizationMembers.id });
      if (!record) return Response.json({ error: "A empresa precisa manter pelo menos um administrador ativo." }, { status: 409 });
      await db.update(teamMembers).set({ status: "Inativo", updatedAt }).where(and(eq(teamMembers.organizationId, organizationId), eq(teamMembers.email, current.userEmail)));
      await db.update(userSessions).set({ revokedAt: new Date().toISOString() }).where(eq(userSessions.userEmail, current.userEmail));
      await logAction(organizationId, "removeu", "usuário", id, `Acesso de ${current.displayName} removido.`);
    }
    else if (entity === "pipelineStage") {
      const inUse = await db.select({ id: leads.id }).from(leads).where(and(eq(leads.organizationId, organizationId), eq(leads.pipelineStageId, id))).limit(1);
      if (inUse.length) return Response.json({ error: "Esta etapa possui oportunidades. Mova os leads antes de excluí-la." }, { status: 409 });
      await db.delete(pipelineStages).where(and(eq(pipelineStages.organizationId, organizationId), eq(pipelineStages.id, id)));
    }
    else if (entity === "whatsappConnection") await db.update(whatsappConnections).set({ status: "Inativa", updatedAt: new Date().toISOString() }).where(and(eq(whatsappConnections.organizationId, organizationId), eq(whatsappConnections.id, id)));
    else if (entity === "product") await db.delete(products).where(and(eq(products.organizationId, organizationId), eq(products.id, id)));
    else if (entity === "lead") {
      const linked = await db.select().from(leadPipelineLinks).where(and(eq(leadPipelineLinks.organizationId, organizationId), eq(leadPipelineLinks.pipelineLeadId, id)));
      if (linked.length) {
        const sourceIds = linked.map((item) => item.importedLeadId);
        await db.update(importedLeads).set({ pipelineLeadId: null, updatedAt: new Date().toISOString() }).where(and(eq(importedLeads.organizationId, organizationId), inArray(importedLeads.id, sourceIds)));
        await db.delete(leadPipelineLinks).where(and(eq(leadPipelineLinks.organizationId, organizationId), eq(leadPipelineLinks.pipelineLeadId, id)));
      }
      await db.delete(leads).where(and(eq(leads.organizationId, organizationId), eq(leads.id, id)));
    }
    else if (entity === "sale") await db.delete(sales).where(and(eq(sales.organizationId, organizationId), eq(sales.id, id)));
    else if (entity === "task") await db.delete(tasks).where(and(eq(tasks.organizationId, organizationId), eq(tasks.id, id)));
    else if (entity === "goal") await db.delete(goals).where(and(eq(goals.organizationId, organizationId), eq(goals.id, id)));
    else if (entity === "importedLead") {
      await db.delete(leadContactHistory).where(and(eq(leadContactHistory.organizationId, organizationId), eq(leadContactHistory.importedLeadId, id)));
      await db.delete(leadPipelineLinks).where(and(eq(leadPipelineLinks.organizationId, organizationId), eq(leadPipelineLinks.importedLeadId, id)));
      await db.delete(importedLeads).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.id, id)));
    }
    else if (entity === "calendarEvent") {
      const current = (await db.select().from(calendarEvents).where(and(eq(calendarEvents.organizationId, organizationId), eq(calendarEvents.id, id))).limit(1))[0];
      if (!current) return Response.json({ error: "Evento não encontrado." }, { status: 404 });
      const actor = await actorName();
      await db.insert(eventAuditLogs).values({ organizationId, eventId: id, actor, action: "excluiu", detail: `Evento ${current.title} excluído.` });
      await db.delete(eventParticipants).where(and(eq(eventParticipants.organizationId, organizationId), eq(eventParticipants.eventId, id)));
      await db.delete(calendarEvents).where(and(eq(calendarEvents.organizationId, organizationId), eq(calendarEvents.id, id)));
    }
    else if (entity === "niche") {
      const used = await db.select({ id: importedLeads.id }).from(importedLeads).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.nicheId, id))).limit(1);
      if (used.length) {
        const replacementId = number(payload.replacementNicheId);
        if (!replacementId || replacementId === id) return Response.json({ error: "Este nicho possui leads. Escolha um nicho de destino antes de excluir." }, { status: 409 });
        const replacement = (await db.select().from(niches).where(and(eq(niches.organizationId, organizationId), eq(niches.id, replacementId))).limit(1))[0];
        if (!replacement) return Response.json({ error: "Nicho de destino inválido." }, { status: 400 });
        await db.update(importedLeads).set({ nicheId: replacement.id, nicheName: replacement.name, updatedAt: new Date().toISOString() }).where(and(eq(importedLeads.organizationId, organizationId), eq(importedLeads.nicheId, id)));
      }
      await db.delete(niches).where(and(eq(niches.organizationId, organizationId), eq(niches.id, id)));
    }
    else return Response.json({ error: "Tipo de registro inválido." }, { status: 400 });

    await logAction(organizationId, "excluiu", entity, id, `Registro ${id} excluído.`);
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
