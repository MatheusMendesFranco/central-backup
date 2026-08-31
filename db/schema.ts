import { sql } from "drizzle-orm";
export * from "./schema-commercial";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
};

const tenant = () => ({
  organizationId: text("organization_id").notNull().default("org-central"),
});

export const organizations = sqliteTable("organizations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  status: text("status").notNull().default("Ativa"),
  plan: text("plan").notNull().default("Essencial"),
  ownerEmail: text("owner_email").notNull().default(""),
  suspendedAt: text("suspended_at").notNull().default(""),
  deploymentStage: text("deployment_stage").notNull().default("Em implantação"),
  supportNotes: text("support_notes").notNull().default(""),
  ...timestamps,
});

export const organizationMembers = sqliteTable("organization_members", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  organizationId: text("organization_id").notNull(),
  userEmail: text("user_email").notNull(),
  displayName: text("display_name").notNull().default(""),
  role: text("role").notNull().default("Vendedor"),
  permissions: text("permissions").notNull().default("workspace:read,commercial:write,pipeline:write,whatsapp:read"),
  status: text("status").notNull().default("Ativo"),
  platformAdmin: integer("platform_admin", { mode: "boolean" }).notNull().default(false),
  lastAccessAt: text("last_access_at").notNull().default(""),
  ...timestamps,
}, (table) => [
  uniqueIndex("organization_members_org_email_unique").on(table.organizationId, table.userEmail),
  index("organization_members_email_idx").on(table.userEmail),
]);

export const organizationInvitations = sqliteTable("organization_invitations", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  email: text("email").notNull(),
  role: text("role").notNull().default("Vendedor"),
  permissions: text("permissions").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  invitedBy: text("invited_by").notNull(),
  status: text("status").notNull().default("Pendente"),
  expiresAt: text("expires_at").notNull(),
  acceptedAt: text("accepted_at").notNull().default(""),
  ...timestamps,
}, (table) => [index("organization_invitations_org_email_idx").on(table.organizationId, table.email)]);

export const platformSetup = sqliteTable("platform_setup", {
  id: integer("id").primaryKey(),
  administratorEmail: text("administrator_email").notNull(),
  bootstrapVersion: integer("bootstrap_version").notNull().default(1),
  completedAt: text("completed_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const securityRateLimits = sqliteTable("security_rate_limits", {
  key: text("key").primaryKey(),
  action: text("action").notNull(),
  count: integer("count").notNull().default(0),
  expiresAt: text("expires_at").notNull(),
  ...timestamps,
}, (table) => [index("security_rate_limits_expiry_idx").on(table.expiresAt)]);

export const userAccounts = sqliteTable("user_accounts", {
  email: text("email").primaryKey(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  passwordSalt: text("password_salt").notNull(),
  status: text("status").notNull().default("Ativo"),
  mustChangePassword: integer("must_change_password", { mode: "boolean" }).notNull().default(true),
  passwordVersion: integer("password_version").notNull().default(1),
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedUntil: text("locked_until").notNull().default(""),
  lastLoginAt: text("last_login_at").notNull().default(""),
  suspendedAt: text("suspended_at").notNull().default(""),
  passwordChangedAt: text("password_changed_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  ...timestamps,
});

export const userSessions = sqliteTable("user_sessions", {
  id: text("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  userEmail: text("user_email").notNull(),
  activeOrganizationId: text("active_organization_id").notNull().default(""),
  passwordVersion: integer("password_version").notNull().default(1),
  remembered: integer("remembered", { mode: "boolean" }).notNull().default(false),
  expiresAt: text("expires_at").notNull(),
  revokedAt: text("revoked_at").notNull().default(""),
  userAgentHash: text("user_agent_hash").notNull().default(""),
  lastSeenAt: text("last_seen_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  ...timestamps,
}, (table) => [
  index("user_sessions_email_idx").on(table.userEmail),
  index("user_sessions_expiry_idx").on(table.expiresAt),
]);

export const passwordResetTokens = sqliteTable("password_reset_tokens", {
  id: text("id").primaryKey(),
  userEmail: text("user_email").notNull().references(() => userAccounts.email, { onDelete: "cascade", onUpdate: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at").notNull().default(""),
  requestedByHash: text("requested_by_hash").notNull().default(""),
  ...timestamps,
}, (table) => [
  index("password_reset_tokens_email_idx").on(table.userEmail),
  index("password_reset_tokens_expiry_idx").on(table.expiresAt),
]);

export const organizationRoles = sqliteTable("organization_roles", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade", onUpdate: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  systemRole: integer("system_role", { mode: "boolean" }).notNull().default(false),
  status: text("status").notNull().default("Ativo"),
  ...timestamps,
}, (table) => [uniqueIndex("organization_roles_org_name_unique").on(table.organizationId, table.name)]);

export const rolePermissionAssignments = sqliteTable("role_permission_assignments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roleId: text("role_id").notNull().references(() => organizationRoles.id, { onDelete: "cascade", onUpdate: "cascade" }),
  permission: text("permission").notNull(),
  ...timestamps,
}, (table) => [uniqueIndex("role_permission_assignments_unique").on(table.roleId, table.permission)]);

export const administrativeAccessGrants = sqliteTable("administrative_access_grants", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade", onUpdate: "cascade" }),
  administratorEmail: text("administrator_email").notNull().references(() => userAccounts.email, { onDelete: "restrict", onUpdate: "cascade" }),
  reason: text("reason").notNull(),
  approvedBy: text("approved_by").notNull(),
  expiresAt: text("expires_at").notNull(),
  revokedAt: text("revoked_at").notNull().default(""),
  ...timestamps,
}, (table) => [
  index("administrative_access_grants_org_idx").on(table.organizationId),
  index("administrative_access_grants_admin_idx").on(table.administratorEmail),
  index("administrative_access_grants_expiry_idx").on(table.expiresAt),
]);

export const pipelineStages = sqliteTable("pipeline_stages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  name: text("name").notNull(),
  position: integer("position").notNull(),
  color: text("color").notNull().default("#6d5dfc"),
  probability: integer("probability").notNull().default(0),
  outcome: text("outcome").notNull().default("open"),
  ...timestamps,
}, (table) => [
  uniqueIndex("pipeline_stages_org_position_unique").on(table.organizationId, table.position),
  uniqueIndex("pipeline_stages_org_name_unique").on(table.organizationId, table.name),
]);

export const products = sqliteTable("products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  name: text("name").notNull(),
  category: text("category").notNull().default("Sem categoria"),
  description: text("description").notNull().default(""),
  price: real("price").notNull().default(0),
  promotionalPrice: real("promotional_price"),
  minimumPrice: real("minimum_price").notNull().default(0),
  cost: real("cost").notNull().default(0),
  status: text("status").notNull().default("Ativo"),
  deliveryDays: integer("delivery_days").notNull().default(0),
  targetAudience: text("target_audience").notNull().default(""),
  problemSolved: text("problem_solved").notNull().default(""),
  salesArguments: text("sales_arguments").notNull().default(""),
  objections: text("objections").notNull().default(""),
  notes: text("notes").notNull().default(""),
  ...timestamps,
}, (table) => [index("products_org_status_idx").on(table.organizationId, table.status)]);

export const leads = sqliteTable("leads", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  name: text("name").notNull(),
  company: text("company").notNull().default(""),
  phone: text("phone").notNull().default(""),
  whatsapp: text("whatsapp").notNull().default(""),
  email: text("email").notNull().default(""),
  instagram: text("instagram").notNull().default(""),
  site: text("site").notNull().default(""),
  city: text("city").notNull().default(""),
  segment: text("segment").notNull().default(""),
  source: text("source").notNull().default("Indicação"),
  productInterest: text("product_interest").notNull().default(""),
  responsible: text("responsible").notNull().default(""),
  status: text("status").notNull().default("Novo"),
  pipelineStageId: integer("pipeline_stage_id"),
  probability: integer("probability").notNull().default(0),
  potentialValue: real("potential_value").notNull().default(0),
  firstContact: text("first_contact").notNull().default(""),
  lastContact: text("last_contact").notNull().default(""),
  nextFollowup: text("next_followup").notNull().default(""),
  whatsappContactedAt: text("whatsapp_contacted_at").notNull().default(""),
  whatsappLastMessageAt: text("whatsapp_last_message_at").notNull().default(""),
  whatsappMessageCount: integer("whatsapp_message_count").notNull().default(0),
  lostReason: text("lost_reason").notNull().default(""),
  notes: text("notes").notNull().default(""),
  ...timestamps,
}, (table) => [
  index("leads_org_stage_idx").on(table.organizationId, table.pipelineStageId),
  index("leads_org_status_idx").on(table.organizationId, table.status),
]);

export const sales = sqliteTable("sales", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  client: text("client").notNull(),
  productId: integer("product_id"),
  productName: text("product_name").notNull(),
  seller: text("seller").notNull().default(""),
  grossValue: real("gross_value").notNull().default(0),
  discount: real("discount").notNull().default(0),
  finalValue: real("final_value").notNull().default(0),
  cost: real("cost").notNull().default(0),
  paymentMethod: text("payment_method").notNull().default("Pix"),
  date: text("date").notNull(),
  status: text("status").notNull().default("Pendente"),
  notes: text("notes").notNull().default(""),
  ...timestamps,
}, (table) => [index("sales_org_date_idx").on(table.organizationId, table.date)]);

export const tasks = sqliteTable("tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  responsible: text("responsible").notNull().default(""),
  dueDate: text("due_date").notNull().default(""),
  startAt: text("start_at").notNull().default(""),
  endAt: text("end_at").notNull().default(""),
  allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
  calendarColor: text("calendar_color").notNull().default("#db8a19"),
  reminderMinutes: integer("reminder_minutes").notNull().default(15),
  priority: text("priority").notNull().default("Média"),
  status: text("status").notNull().default("A fazer"),
  leadId: integer("lead_id"),
  updatedBy: text("updated_by").notNull().default("Equipe comercial"),
  ...timestamps,
}, (table) => [index("tasks_org_due_idx").on(table.organizationId, table.dueDate)]);

export const goals = sqliteTable("goals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  name: text("name").notNull(),
  scope: text("scope").notNull().default("Empresa"),
  ownerName: text("owner_name").notNull().default("Empresa"),
  periodType: text("period_type").notNull().default("Mensal"),
  revenueTarget: real("revenue_target").notNull().default(0),
  salesTarget: integer("sales_target").notNull().default(0),
  leadsTarget: integer("leads_target").notNull().default(0),
  meetingsTarget: integer("meetings_target").notNull().default(0),
  proposalsTarget: integer("proposals_target").notNull().default(0),
  startDate: text("start_date").notNull().default(""),
  endDate: text("end_date").notNull().default(""),
  ...timestamps,
});

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  key: text("key").notNull(),
  value: text("value").notNull().default(""),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [uniqueIndex("settings_org_key_unique").on(table.organizationId, table.key)]);

export const auditLogs = sqliteTable("audit_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  actor: text("actor").notNull().default("Usuário"),
  actorEmail: text("actor_email").notNull().default(""),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  recordId: integer("record_id"),
  detail: text("detail").notNull().default(""),
  requestId: text("request_id").notNull().default(""),
  ipHash: text("ip_hash").notNull().default(""),
  metadataJson: text("metadata_json").notNull().default("{}"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [index("audit_logs_org_created_idx").on(table.organizationId, table.createdAt)]);

export const niches = sqliteTable("niches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  color: text("color").notNull().default("#6d5dfc"),
  status: text("status").notNull().default("Ativo"),
  defaultResponsible: text("default_responsible").notNull().default(""),
  recommendedProduct: text("recommended_product").notNull().default(""),
  ...timestamps,
}, (table) => [uniqueIndex("niches_org_name_unique").on(table.organizationId, table.name)]);

export const leadImportBatches = sqliteTable("lead_import_batches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  fileName: text("file_name").notNull().default("Colagem manual"),
  source: text("source").notNull().default("Colagem"),
  importedBy: text("imported_by").notNull().default("Equipe comercial"),
  totalRows: integer("total_rows").notNull().default(0),
  importedRows: integer("imported_rows").notNull().default(0),
  duplicateRows: integer("duplicate_rows").notNull().default(0),
  skippedRows: integer("skipped_rows").notNull().default(0),
  errorRows: integer("error_rows").notNull().default(0),
  nichesFound: integer("niches_found").notNull().default(0),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const importedLeads = sqliteTable("imported_leads", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  batchId: integer("batch_id"),
  name: text("name").notNull().default(""),
  company: text("company").notNull().default(""),
  nicheId: integer("niche_id"),
  nicheName: text("niche_name").notNull().default("Sem nicho"),
  phone: text("phone").notNull().default(""),
  whatsapp: text("whatsapp").notNull().default(""),
  email: text("email").notNull().default(""),
  instagram: text("instagram").notNull().default(""),
  site: text("site").notNull().default(""),
  city: text("city").notNull().default(""),
  state: text("state").notNull().default(""),
  source: text("source").notNull().default("Importação"),
  responsible: text("responsible").notNull().default(""),
  contactStatus: text("contact_status").notNull().default("Não contatado"),
  productInterest: text("product_interest").notNull().default(""),
  potentialValue: real("potential_value").notNull().default(0),
  lastContact: text("last_contact").notNull().default(""),
  nextFollowup: text("next_followup").notNull().default(""),
  notes: text("notes").notNull().default(""),
  customFields: text("custom_fields").notNull().default("{}"),
  pipelineLeadId: integer("pipeline_lead_id"),
  importedAt: text("imported_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  ...timestamps,
}, (table) => [
  index("imported_leads_org_status_idx").on(table.organizationId, table.contactStatus),
  index("imported_leads_org_niche_idx").on(table.organizationId, table.nicheId),
]);

export const leadContactHistory = sqliteTable("lead_contact_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  importedLeadId: integer("imported_lead_id").notNull(),
  actor: text("actor").notNull().default("Equipe comercial"),
  oldStatus: text("old_status").notNull().default(""),
  newStatus: text("new_status").notNull(),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const leadPipelineLinks = sqliteTable("lead_pipeline_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  importedLeadId: integer("imported_lead_id").notNull(),
  pipelineLeadId: integer("pipeline_lead_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [uniqueIndex("lead_pipeline_links_org_imported_unique").on(table.organizationId, table.importedLeadId)]);

export const importErrors = sqliteTable("import_errors", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  batchId: integer("batch_id").notNull(),
  rowNumber: integer("row_number").notNull(),
  error: text("error").notNull(),
  rawData: text("raw_data").notNull().default("{}"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const teamMembers = sqliteTable("team_members", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  name: text("name").notNull(),
  email: text("email").notNull().default(""),
  color: text("color").notNull().default("#6d5dfc"),
  role: text("role").notNull().default("Vendedor"),
  permissions: text("permissions").notNull().default("calendar:write,documents:read,ai:read"),
  status: text("status").notNull().default("Ativo"),
  ...timestamps,
}, (table) => [uniqueIndex("team_members_org_email_unique").on(table.organizationId, table.email).where(sql`${table.email} <> ''`)]);

export const calendarEvents = sqliteTable("calendar_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  startAt: text("start_at").notNull(),
  endAt: text("end_at").notNull(),
  allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
  ownerId: integer("owner_id").notNull(),
  visibility: text("visibility").notNull().default("Equipe"),
  category: text("category").notNull().default("Reunião"),
  color: text("color").notNull().default("#6d5dfc"),
  location: text("location").notNull().default(""),
  meetingLink: text("meeting_link").notNull().default(""),
  leadId: integer("lead_id"),
  taskId: integer("task_id"),
  followupLeadId: integer("followup_lead_id"),
  recurrence: text("recurrence").notNull().default("Nenhuma"),
  reminderMinutes: integer("reminder_minutes").notNull().default(15),
  status: text("status").notNull().default("Agendado"),
  version: integer("version").notNull().default(1),
  createdBy: text("created_by").notNull().default("Equipe comercial"),
  updatedBy: text("updated_by").notNull().default("Equipe comercial"),
  ...timestamps,
}, (table) => [index("calendar_events_org_start_idx").on(table.organizationId, table.startAt)]);

export const eventParticipants = sqliteTable("event_participants", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  eventId: integer("event_id").notNull(),
  memberId: integer("member_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [uniqueIndex("event_participants_org_event_member_unique").on(table.organizationId, table.eventId, table.memberId)]);

export const eventAuditLogs = sqliteTable("event_audit_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  eventId: integer("event_id").notNull(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const documents = sqliteTable("documents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  objectKey: text("object_key").notNull().unique(),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull().default(0),
  category: text("category").notNull().default("Geral"),
  description: text("description").notNull().default(""),
  visibility: text("visibility").notNull().default("Equipe"),
  uploadedBy: text("uploaded_by").notNull(),
  version: integer("version").notNull().default(1),
  status: text("status").notNull().default("Disponível"),
  linkedEntity: text("linked_entity").notNull().default(""),
  linkedRecordId: integer("linked_record_id"),
  previewData: text("preview_data").notNull().default(""),
  ...timestamps,
}, (table) => [index("documents_org_updated_idx").on(table.organizationId, table.updatedAt)]);

export const documentVersions = sqliteTable("document_versions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  documentId: integer("document_id").notNull(),
  objectKey: text("object_key").notNull(),
  version: integer("version").notNull(),
  size: integer("size").notNull().default(0),
  uploadedBy: text("uploaded_by").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [uniqueIndex("document_versions_org_document_version_unique").on(table.organizationId, table.documentId, table.version)]);

export const aiConversations = sqliteTable("ai_conversations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  title: text("title").notNull().default("Nova conversa"),
  ownerEmail: text("owner_email").notNull(),
  status: text("status").notNull().default("Ativa"),
  ...timestamps,
}, (table) => [index("ai_conversations_org_owner_idx").on(table.organizationId, table.ownerEmail)]);

export const aiMessages = sqliteTable("ai_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  conversationId: integer("conversation_id").notNull(),
  role: text("role").notNull(),
  content: text("content").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [index("ai_messages_org_conversation_idx").on(table.organizationId, table.conversationId)]);

export const aiUsageLogs = sqliteTable("ai_usage_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  conversationId: integer("conversation_id"),
  actorEmail: text("actor_email").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  status: text("status").notNull().default("Concluído"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const aiToolCalls = sqliteTable("ai_tool_calls", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  conversationId: integer("conversation_id").notNull(),
  actorEmail: text("actor_email").notNull(),
  toolName: text("tool_name").notNull(),
  arguments: text("arguments").notNull().default("{}"),
  resultSummary: text("result_summary").notNull().default(""),
  mutation: integer("mutation", { mode: "boolean" }).notNull().default(false),
  confirmed: integer("confirmed", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const whatsappConnections = sqliteTable("whatsapp_connections", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  provider: text("provider").notNull().default("meta_cloud"),
  displayName: text("display_name").notNull().default("WhatsApp principal"),
  phoneNumberId: text("phone_number_id").notNull().default(""),
  businessAccountId: text("business_account_id").notNull().default(""),
  apiBaseUrl: text("api_base_url").notNull().default("https://graph.facebook.com/v23.0"),
  secretCiphertext: text("secret_ciphertext").notNull().default(""),
  secretIv: text("secret_iv").notNull().default(""),
  status: text("status").notNull().default("Configuração pendente"),
  lastCheckedAt: text("last_checked_at").notNull().default(""),
  lastError: text("last_error").notNull().default(""),
  ...timestamps,
}, (table) => [index("whatsapp_connections_org_idx").on(table.organizationId)]);

export const whatsappMessages = sqliteTable("whatsapp_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  connectionId: integer("connection_id").notNull(),
  leadId: integer("lead_id"),
  importedLeadId: integer("imported_lead_id"),
  providerMessageId: text("provider_message_id").notNull().default(""),
  direction: text("direction").notNull(),
  phone: text("phone").notNull(),
  body: text("body").notNull().default(""),
  status: text("status").notNull().default("Pendente"),
  sentBy: text("sent_by").notNull().default(""),
  sentAt: text("sent_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  deliveredAt: text("delivered_at").notNull().default(""),
  readAt: text("read_at").notNull().default(""),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("whatsapp_messages_org_lead_idx").on(table.organizationId, table.leadId),
  index("whatsapp_messages_org_phone_idx").on(table.organizationId, table.phone),
]);

export const whatsappAutomationRules = sqliteTable("whatsapp_automation_rules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  connectionId: integer("connection_id").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  createLead: integer("create_lead", { mode: "boolean" }).notNull().default(true),
  createOpportunity: integer("create_opportunity", { mode: "boolean" }).notNull().default(false),
  createFollowup: integer("create_followup", { mode: "boolean" }).notNull().default(false),
  pipelineStageId: integer("pipeline_stage_id"),
  followupDelayMinutes: integer("followup_delay_minutes").notNull().default(60),
  responsible: text("responsible").notNull().default(""),
  webhookSecretHash: text("webhook_secret_hash").notNull().default(""),
  createdBy: text("created_by").notNull().default(""),
  lastEventAt: text("last_event_at").notNull().default(""),
  ...timestamps,
}, (table) => [
  uniqueIndex("whatsapp_automation_rules_org_connection_unique").on(table.organizationId, table.connectionId),
]);

export const whatsappWebhookInbox = sqliteTable("whatsapp_webhook_inbox", {
  id: text("id").primaryKey(),
  ...tenant(),
  connectionId: integer("connection_id").notNull(),
  providerEventId: text("provider_event_id").notNull(),
  eventType: text("event_type").notNull(),
  senderKey: text("sender_key").notNull().default(""),
  senderPhone: text("sender_phone").notNull().default(""),
  senderName: text("sender_name").notNull().default(""),
  messageBody: text("message_body").notNull().default(""),
  payloadDigest: text("payload_digest").notNull(),
  status: text("status").notNull().default("Recebido"),
  error: text("error").notNull().default(""),
  receivedAt: text("received_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  processedAt: text("processed_at").notNull().default(""),
}, (table) => [
  uniqueIndex("whatsapp_webhook_inbox_provider_event_unique").on(table.organizationId, table.connectionId, table.providerEventId),
  index("whatsapp_webhook_inbox_status_idx").on(table.status, table.receivedAt),
]);

export const leadActivities = sqliteTable("lead_activities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...tenant(),
  leadId: integer("lead_id"),
  importedLeadId: integer("imported_lead_id"),
  type: text("type").notNull(),
  channel: text("channel").notNull().default("crm"),
  actorEmail: text("actor_email").notNull().default(""),
  title: text("title").notNull(),
  detail: text("detail").notNull().default(""),
  metadata: text("metadata").notNull().default("{}"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [index("lead_activities_org_lead_idx").on(table.organizationId, table.leadId)]);
