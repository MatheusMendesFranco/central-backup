CREATE TABLE `lead_activities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text DEFAULT 'org-central' NOT NULL,
	`lead_id` integer,
	`imported_lead_id` integer,
	`type` text NOT NULL,
	`channel` text DEFAULT 'crm' NOT NULL,
	`actor_email` text DEFAULT '' NOT NULL,
	`title` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`metadata` text DEFAULT '{}' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `lead_activities_org_lead_idx` ON `lead_activities` (`organization_id`,`lead_id`);--> statement-breakpoint
CREATE TABLE `organization_members` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`user_email` text NOT NULL,
	`display_name` text DEFAULT '' NOT NULL,
	`role` text DEFAULT 'Vendedor' NOT NULL,
	`permissions` text DEFAULT 'workspace:read,commercial:write,pipeline:write,whatsapp:read' NOT NULL,
	`status` text DEFAULT 'Ativo' NOT NULL,
	`platform_admin` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `organization_members_org_email_unique` ON `organization_members` (`organization_id`,`user_email`);--> statement-breakpoint
CREATE INDEX `organization_members_email_idx` ON `organization_members` (`user_email`);--> statement-breakpoint
CREATE TABLE `organizations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`status` text DEFAULT 'Ativa' NOT NULL,
	`plan` text DEFAULT 'Essencial' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `organizations_slug_unique` ON `organizations` (`slug`);--> statement-breakpoint
CREATE TABLE `pipeline_stages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text DEFAULT 'org-central' NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`color` text DEFAULT '#6d5dfc' NOT NULL,
	`probability` integer DEFAULT 0 NOT NULL,
	`outcome` text DEFAULT 'open' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pipeline_stages_org_position_unique` ON `pipeline_stages` (`organization_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `pipeline_stages_org_name_unique` ON `pipeline_stages` (`organization_id`,`name`);--> statement-breakpoint
CREATE TABLE `whatsapp_connections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text DEFAULT 'org-central' NOT NULL,
	`provider` text DEFAULT 'meta_cloud' NOT NULL,
	`display_name` text DEFAULT 'WhatsApp principal' NOT NULL,
	`phone_number_id` text DEFAULT '' NOT NULL,
	`business_account_id` text DEFAULT '' NOT NULL,
	`api_base_url` text DEFAULT 'https://graph.facebook.com/v23.0' NOT NULL,
	`secret_ciphertext` text DEFAULT '' NOT NULL,
	`secret_iv` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'Configuração pendente' NOT NULL,
	`last_checked_at` text DEFAULT '' NOT NULL,
	`last_error` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `whatsapp_connections_org_idx` ON `whatsapp_connections` (`organization_id`);--> statement-breakpoint
CREATE TABLE `whatsapp_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text DEFAULT 'org-central' NOT NULL,
	`connection_id` integer NOT NULL,
	`lead_id` integer,
	`imported_lead_id` integer,
	`provider_message_id` text DEFAULT '' NOT NULL,
	`direction` text NOT NULL,
	`phone` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'Pendente' NOT NULL,
	`sent_by` text DEFAULT '' NOT NULL,
	`sent_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`delivered_at` text DEFAULT '' NOT NULL,
	`read_at` text DEFAULT '' NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `whatsapp_messages_org_lead_idx` ON `whatsapp_messages` (`organization_id`,`lead_id`);--> statement-breakpoint
CREATE INDEX `whatsapp_messages_org_phone_idx` ON `whatsapp_messages` (`organization_id`,`phone`);--> statement-breakpoint
DROP INDEX `lead_pipeline_links_imported_lead_id_unique`;--> statement-breakpoint
ALTER TABLE `lead_pipeline_links` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `lead_pipeline_links_org_imported_unique` ON `lead_pipeline_links` (`organization_id`,`imported_lead_id`);--> statement-breakpoint
DROP INDEX `niches_name_unique`;--> statement-breakpoint
ALTER TABLE `niches` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `niches_org_name_unique` ON `niches` (`organization_id`,`name`);--> statement-breakpoint
DROP INDEX `settings_key_unique`;--> statement-breakpoint
ALTER TABLE `settings` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `settings_org_key_unique` ON `settings` (`organization_id`,`key`);--> statement-breakpoint
ALTER TABLE `ai_conversations` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `ai_messages` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `ai_tool_calls` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `ai_usage_logs` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `audit_logs` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `calendar_events` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `document_versions` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `documents` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `event_audit_logs` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `event_participants` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `goals` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `import_errors` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `imported_leads` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `lead_contact_history` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `lead_import_batches` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `leads` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `leads` ADD `pipeline_stage_id` integer;--> statement-breakpoint
ALTER TABLE `leads` ADD `probability` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `leads` ADD `whatsapp_contacted_at` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `leads` ADD `whatsapp_last_message_at` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `leads` ADD `whatsapp_message_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `leads` ADD `lost_reason` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;--> statement-breakpoint
ALTER TABLE `team_members` ADD `organization_id` text DEFAULT 'org-central' NOT NULL;