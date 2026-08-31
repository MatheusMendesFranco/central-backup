import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * Núcleo comercial canônico (P1 6.1 e 6.2).
 *
 * Separa o que hoje está fundido em `leads`: pessoa (`contacts`), empresa cliente
 * (`accounts`) e negociação (`deals`). `leads` e `imported_leads` continuam existindo
 * durante a coexistência — a estratégia é expandir, migrar, validar e só então
 * retirar o legado.
 *
 * Três decisões deliberadas:
 *
 * 1. Dinheiro em `amount_minor` (inteiro, centavos) mais `currency`, nunca `real`.
 *    Ver `db/money.ts` e o teste que demonstra o erro acumulado do modelo antigo.
 * 2. Integridade referencial **dentro da empresa**: as chaves estrangeiras são
 *    compostas por `(organization_id, id)`. Uma negociação não consegue apontar para
 *    o contato de outra empresa nem por engano de aplicação — o banco recusa.
 * 3. Nome nunca é identificador. A ligação é sempre por id.
 */

const timestamps = {
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
};

const tenant = () => ({
  organizationId: text("organization_id").notNull(),
});

export const pipelines = sqliteTable("pipelines", {
  id: text("id").primaryKey(),
  ...tenant(),
  version: integer("version").notNull().default(1),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  position: integer("position").notNull().default(0),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  status: text("status").notNull().default("active"), // active | archived
  ...timestamps,
}, (table) => [
  // Exigido pelas chaves estrangeiras compostas das tabelas seguintes.
  uniqueIndex("pipelines_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("pipelines_org_name_unique").on(table.organizationId, table.name),
  uniqueIndex("pipelines_active_default_unique").on(table.organizationId).where(sql`${table.isDefault} = 1 AND ${table.status} = 'active'`),
  index("pipelines_org_status_idx").on(table.organizationId, table.status),
]);

/** Etapas de um funil. O id é imutável; renomear não muda regra nem histórico. */
export const pipelineStageDefinitions = sqliteTable("pipeline_stage_definitions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  version: integer("version").notNull().default(1),
  pipelineId: text("pipeline_id").notNull(),
  name: text("name").notNull(),
  position: integer("position").notNull(),
  color: text("color").notNull().default("#6d5dfc"),
  probability: integer("probability").notNull().default(0),
  /** Resultado canônico. É ele que decide fechamento, não o nome da etapa. */
  outcome: text("outcome").notNull().default("open"), // open | won | lost
  /** Campos da negociação exigidos para entrar nesta etapa, em JSON. */
  requiredFields: text("required_fields").notNull().default("[]"),
  /** Prazo sugerido em dias, usado pelos alertas de estagnação. */
  slaDays: integer("sla_days").notNull().default(0),
  status: text("status").notNull().default("active"), // active | archived
  ...timestamps,
}, (table) => [
  uniqueIndex("stage_definitions_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("stage_definitions_pipeline_id_unique").on(table.organizationId, table.pipelineId, table.id),
  check("stage_outcome_valid", sql`${table.outcome} IN ('open', 'won', 'lost')`),
  check("stage_probability_valid", sql`${table.probability} BETWEEN 0 AND 100`),
  uniqueIndex("stage_definitions_pipeline_position_unique").on(table.organizationId, table.pipelineId, table.position),
  uniqueIndex("stage_definitions_pipeline_name_unique").on(table.organizationId, table.pipelineId, table.name),
  foreignKey({
    columns: [table.organizationId, table.pipelineId],
    foreignColumns: [pipelines.organizationId, pipelines.id],
    name: "stage_definitions_pipeline_same_org_fk",
  }).onDelete("cascade"),
]);

/** Catálogo de motivos de perda: perda exige motivo estruturado, não texto livre. */
export const lostReasons = sqliteTable("lost_reasons", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  name: text("name").notNull(),
  position: integer("position").notNull().default(0),
  status: text("status").notNull().default("active"),
  ...timestamps,
}, (table) => [
  uniqueIndex("lost_reasons_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("lost_reasons_org_name_unique").on(table.organizationId, table.name),
]);

/** Empresa cliente cadastrada no CRM — distinta da empresa assinante (`organizations`). */
export const accounts = sqliteTable("accounts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  name: text("name").notNull(),
  legalName: text("legal_name").notNull().default(""),
  cnpj: text("cnpj").notNull().default(""),
  domain: text("domain").notNull().default(""),
  site: text("site").notNull().default(""),
  phone: text("phone").notNull().default(""),
  segment: text("segment").notNull().default(""),
  city: text("city").notNull().default(""),
  state: text("state").notNull().default(""),
  ownerId: integer("owner_id"),
  source: text("source").notNull().default(""),
  status: text("status").notNull().default("active"),
  customFields: text("custom_fields").notNull().default("{}"),
  notes: text("notes").notNull().default(""),
  ...timestamps,
}, (table) => [
  uniqueIndex("accounts_org_id_unique").on(table.organizationId, table.id),
  index("accounts_org_name_idx").on(table.organizationId, table.name),
  index("accounts_org_cnpj_idx").on(table.organizationId, table.cnpj),
  index("accounts_org_domain_idx").on(table.organizationId, table.domain),
]);

/** Pessoa. Vários contatos podem pertencer à mesma empresa cliente. */
export const contacts = sqliteTable("contacts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  accountId: integer("account_id"),
  name: text("name").notNull(),
  jobTitle: text("job_title").notNull().default(""),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
  whatsapp: text("whatsapp").notNull().default(""),
  instagram: text("instagram").notNull().default(""),
  city: text("city").notNull().default(""),
  state: text("state").notNull().default(""),
  ownerId: integer("owner_id"),
  source: text("source").notNull().default(""),
  /** Ciclo do lead unificado: novo → qualificado → convertido | descartado. */
  lifecycleStage: text("lifecycle_stage").notNull().default("novo"),
  status: text("status").notNull().default("active"),
  /** Consentimento por canal, revalidado antes de qualquer envio (P1 8.2). */
  whatsappOptIn: integer("whatsapp_opt_in", { mode: "boolean" }).notNull().default(false),
  whatsappOptInAt: text("whatsapp_opt_in_at").notNull().default(""),
  whatsappOptOutAt: text("whatsapp_opt_out_at").notNull().default(""),
  customFields: text("custom_fields").notNull().default("{}"),
  notes: text("notes").notNull().default(""),
  ...timestamps,
}, (table) => [
  uniqueIndex("contacts_org_id_unique").on(table.organizationId, table.id),
  foreignKey({
    columns: [table.organizationId, table.accountId],
    foreignColumns: [accounts.organizationId, accounts.id],
    name: "contacts_account_same_org_fk",
  }).onDelete("restrict"),
  index("contacts_org_account_idx").on(table.organizationId, table.accountId),
  index("contacts_org_email_idx").on(table.organizationId, table.email),
  index("contacts_org_lifecycle_idx").on(table.organizationId, table.lifecycleStage),
]);

/** Negociação. O status comercial é separado do pagamento, que segue em `sales`. */
export const deals = sqliteTable("deals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  version: integer("version").notNull().default(1),
  creationKey: text("creation_key"),
  title: text("title").notNull(),
  pipelineId: text("pipeline_id").notNull(),
  stageId: integer("stage_id").notNull(),
  accountId: integer("account_id"),
  primaryContactId: integer("primary_contact_id"),
  /** Responsável é um id de `team_members`, nunca um nome digitado. */
  ownerId: integer("owner_id"),
  amountMinor: integer("amount_minor").notNull().default(0),
  currency: text("currency").notNull().default("BRL"),
  probability: integer("probability").notNull().default(0),
  expectedCloseDate: text("expected_close_date").notNull().default(""),
  outcome: text("outcome").notNull().default("open"), // open | won | lost
  closedAt: text("closed_at").notNull().default(""),
  lostReasonId: integer("lost_reason_id"),
  lostReasonDetail: text("lost_reason_detail").notNull().default(""),
  source: text("source").notNull().default(""),
  stageEnteredAt: text("stage_entered_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  customFields: text("custom_fields").notNull().default("{}"),
  ...timestamps,
}, (table) => [
  uniqueIndex("deals_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("deals_creation_key_unique").on(table.organizationId, table.creationKey),
  check("deal_outcome_valid", sql`${table.outcome} IN ('open', 'won', 'lost')`),
  check("deal_amount_valid", sql`${table.amountMinor} >= 0 AND ${table.amountMinor} <= 9000000000000`),
  foreignKey({
    columns: [table.organizationId, table.pipelineId],
    foreignColumns: [pipelines.organizationId, pipelines.id],
    name: "deals_pipeline_same_org_fk",
  }),
  foreignKey({
    columns: [table.organizationId, table.pipelineId, table.stageId],
    foreignColumns: [pipelineStageDefinitions.organizationId, pipelineStageDefinitions.pipelineId, pipelineStageDefinitions.id],
    name: "deals_stage_same_org_fk",
  }),
  foreignKey({
    columns: [table.organizationId, table.accountId],
    foreignColumns: [accounts.organizationId, accounts.id],
    name: "deals_account_same_org_fk",
  }).onDelete("restrict"),
  foreignKey({
    columns: [table.organizationId, table.primaryContactId],
    foreignColumns: [contacts.organizationId, contacts.id],
    name: "deals_contact_same_org_fk",
  }).onDelete("restrict"),
  foreignKey({
    columns: [table.organizationId, table.lostReasonId],
    foreignColumns: [lostReasons.organizationId, lostReasons.id],
    name: "deals_lost_reason_same_org_fk",
  }).onDelete("restrict"),
  index("deals_org_pipeline_stage_idx").on(table.organizationId, table.pipelineId, table.stageId),
  index("deals_org_outcome_idx").on(table.organizationId, table.outcome),
  index("deals_org_owner_idx").on(table.organizationId, table.ownerId),
  index("deals_org_close_idx").on(table.organizationId, table.expectedCloseDate),
]);

/** Vários contatos participam de uma negociação, com papel declarado. */
export const dealContacts = sqliteTable("deal_contacts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  dealId: integer("deal_id").notNull(),
  contactId: integer("contact_id").notNull(),
  role: text("role").notNull().default("participante"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("deal_contacts_unique").on(table.organizationId, table.dealId, table.contactId),
  foreignKey({
    columns: [table.organizationId, table.dealId],
    foreignColumns: [deals.organizationId, deals.id],
    name: "deal_contacts_deal_same_org_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.organizationId, table.contactId],
    foreignColumns: [contacts.organizationId, contacts.id],
    name: "deal_contacts_contact_same_org_fk",
  }).onDelete("cascade"),
]);

/**
 * Entrada e saída de cada etapa, com autor e origem. É o que permite calcular
 * conversão entre etapas e aging sem inventar histórico.
 */
export const dealStageHistory = sqliteTable("deal_stage_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  dealId: integer("deal_id").notNull(),
  pipelineId: text("pipeline_id").notNull(),
  fromStageId: integer("from_stage_id"),
  toStageId: integer("to_stage_id").notNull(),
  outcome: text("outcome").notNull().default("open"),
  actorEmail: text("actor_email").notNull().default(""),
  origin: text("origin").notNull().default("interface"), // interface | importacao | automacao | migracao
  enteredAt: text("entered_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  exitedAt: text("exited_at").notNull().default(""),
  secondsInStage: integer("seconds_in_stage"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  foreignKey({
    columns: [table.organizationId, table.dealId],
    foreignColumns: [deals.organizationId, deals.id],
    name: "deal_stage_history_deal_same_org_fk",
  }).onDelete("cascade"),
  index("deal_stage_history_org_deal_idx").on(table.organizationId, table.dealId),
  index("deal_stage_history_org_stage_idx").on(table.organizationId, table.toStageId, table.enteredAt),
]);

/**
 * Timeline unificada. Substitui `lead_activities`, `lead_contact_history` e
 * `event_audit_logs` como fonte única do histórico de um registro comercial.
 * Append-only: notas e eventos não são sobrescritos.
 */
export const activities = sqliteTable("activities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  contactId: integer("contact_id"),
  accountId: integer("account_id"),
  dealId: integer("deal_id"),
  type: text("type").notNull(), // nota | tarefa | mensagem | reuniao | etapa | documento | sistema
  channel: text("channel").notNull().default("crm"),
  direction: text("direction").notNull().default(""), // inbound | outbound | ""
  actorEmail: text("actor_email").notNull().default(""),
  actorName: text("actor_name").notNull().default(""),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  metadata: text("metadata").notNull().default("{}"),
  occurredAt: text("occurred_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("activities_org_deal_idx").on(table.organizationId, table.dealId, table.occurredAt),
  index("activities_org_contact_idx").on(table.organizationId, table.contactId, table.occurredAt),
  index("activities_org_account_idx").on(table.organizationId, table.accountId, table.occurredAt),
]);

/**
 * Índice de identidades normalizadas para deduplicação (ver `db/identity.ts`).
 * Transforma a comparação linha × base inteira, hoje O(n²), em consulta indexada.
 */
export const identityKeys = sqliteTable("identity_keys", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  entity: text("entity").notNull(), // contact | account
  entityId: integer("entity_id").notNull(),
  kind: text("kind").notNull(), // email | phone | instagram | cnpj | domain | name
  value: text("value").notNull(),
  strength: text("strength").notNull().default("forte"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("identity_keys_lookup_idx").on(table.organizationId, table.entity, table.kind, table.value),
  index("identity_keys_entity_idx").on(table.organizationId, table.entity, table.entityId),
]);

/**
 * Mapa de equivalência da migração legado → canônico.
 *
 * Preserva a rastreabilidade dos ids antigos e registra o que não pôde ser
 * reconciliado, em vez de atribuir registros órfãos a uma empresa arbitrária.
 */
export const migrationMap = sqliteTable("migration_map", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  legacyTable: text("legacy_table").notNull(),
  legacyId: integer("legacy_id").notNull(),
  targetTable: text("target_table").notNull(),
  targetId: integer("target_id"),
  status: text("status").notNull().default("migrado"), // migrado | orfao | duplicado | revisar
  detail: text("detail").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("migration_map_unique").on(table.organizationId, table.legacyTable, table.legacyId, table.targetTable),
  index("migration_map_status_idx").on(table.organizationId, table.status),
]);

/**
 * Chaves de idempotência para efeitos que não podem repetir: fechamento de
 * negociação, geração de venda, execução de automação. Duplo clique e retry colidem
 * na constraint em vez de produzir o efeito duas vezes. Ver `closeIdempotencyKey`.
 */
export const idempotencyKeys = sqliteTable("idempotency_keys", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  key: text("key").notNull(),
  scope: text("scope").notNull(),
  resultRef: text("result_ref").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [uniqueIndex("idempotency_keys_unique").on(table.organizationId, table.key)]);

/** Atomic command ledger: the CHECK aborts a D1 batch when a revision guard is stale. */
export const commercialCommands = sqliteTable("commercial_commands", {
  id: text("id").primaryKey(),
  ...tenant(),
  operation: text("operation").notNull(),
  fingerprint: text("fingerprint").notNull().default(""),
  resultRef: text("result_ref").notNull().default(""),
  valid: integer("valid").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [check("commercial_command_valid", sql`${table.valid} = 1`)]);
