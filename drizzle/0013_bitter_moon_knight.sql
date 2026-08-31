CREATE TABLE `accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`legal_name` text DEFAULT '' NOT NULL,
	`cnpj` text DEFAULT '' NOT NULL,
	`domain` text DEFAULT '' NOT NULL,
	`site` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`segment` text DEFAULT '' NOT NULL,
	`city` text DEFAULT '' NOT NULL,
	`state` text DEFAULT '' NOT NULL,
	`owner_id` integer,
	`source` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`custom_fields` text DEFAULT '{}' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_org_id_unique` ON `accounts` (`organization_id`,`id`);--> statement-breakpoint
CREATE INDEX `accounts_org_name_idx` ON `accounts` (`organization_id`,`name`);--> statement-breakpoint
CREATE INDEX `accounts_org_cnpj_idx` ON `accounts` (`organization_id`,`cnpj`);--> statement-breakpoint
CREATE INDEX `accounts_org_domain_idx` ON `accounts` (`organization_id`,`domain`);--> statement-breakpoint
CREATE TABLE `activities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`contact_id` integer,
	`account_id` integer,
	`deal_id` integer,
	`type` text NOT NULL,
	`channel` text DEFAULT 'crm' NOT NULL,
	`direction` text DEFAULT '' NOT NULL,
	`actor_email` text DEFAULT '' NOT NULL,
	`actor_name` text DEFAULT '' NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`metadata` text DEFAULT '{}' NOT NULL,
	`occurred_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `activities_org_deal_idx` ON `activities` (`organization_id`,`deal_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `activities_org_contact_idx` ON `activities` (`organization_id`,`contact_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `activities_org_account_idx` ON `activities` (`organization_id`,`account_id`,`occurred_at`);--> statement-breakpoint
CREATE TABLE `commercial_commands` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`operation` text NOT NULL,
	`fingerprint` text DEFAULT '' NOT NULL,
	`result_ref` text DEFAULT '' NOT NULL,
	`valid` integer NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "commercial_command_valid" CHECK("commercial_commands"."valid" = 1)
);
--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`account_id` integer,
	`name` text NOT NULL,
	`job_title` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`whatsapp` text DEFAULT '' NOT NULL,
	`instagram` text DEFAULT '' NOT NULL,
	`city` text DEFAULT '' NOT NULL,
	`state` text DEFAULT '' NOT NULL,
	`owner_id` integer,
	`source` text DEFAULT '' NOT NULL,
	`lifecycle_stage` text DEFAULT 'novo' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`whatsapp_opt_in` integer DEFAULT false NOT NULL,
	`whatsapp_opt_in_at` text DEFAULT '' NOT NULL,
	`whatsapp_opt_out_at` text DEFAULT '' NOT NULL,
	`custom_fields` text DEFAULT '{}' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`organization_id`,`account_id`) REFERENCES `accounts`(`organization_id`,`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contacts_org_id_unique` ON `contacts` (`organization_id`,`id`);--> statement-breakpoint
CREATE INDEX `contacts_org_account_idx` ON `contacts` (`organization_id`,`account_id`);--> statement-breakpoint
CREATE INDEX `contacts_org_email_idx` ON `contacts` (`organization_id`,`email`);--> statement-breakpoint
CREATE INDEX `contacts_org_lifecycle_idx` ON `contacts` (`organization_id`,`lifecycle_stage`);--> statement-breakpoint
CREATE TABLE `deal_contacts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`deal_id` integer NOT NULL,
	`contact_id` integer NOT NULL,
	`role` text DEFAULT 'participante' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`organization_id`,`deal_id`) REFERENCES `deals`(`organization_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`,`contact_id`) REFERENCES `contacts`(`organization_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deal_contacts_unique` ON `deal_contacts` (`organization_id`,`deal_id`,`contact_id`);--> statement-breakpoint
CREATE TABLE `deal_stage_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`deal_id` integer NOT NULL,
	`pipeline_id` text NOT NULL,
	`from_stage_id` integer,
	`to_stage_id` integer NOT NULL,
	`outcome` text DEFAULT 'open' NOT NULL,
	`actor_email` text DEFAULT '' NOT NULL,
	`origin` text DEFAULT 'interface' NOT NULL,
	`entered_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`exited_at` text DEFAULT '' NOT NULL,
	`seconds_in_stage` integer,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`organization_id`,`deal_id`) REFERENCES `deals`(`organization_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `deal_stage_history_org_deal_idx` ON `deal_stage_history` (`organization_id`,`deal_id`);--> statement-breakpoint
CREATE INDEX `deal_stage_history_org_stage_idx` ON `deal_stage_history` (`organization_id`,`to_stage_id`,`entered_at`);--> statement-breakpoint
CREATE TABLE `deals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`creation_key` text,
	`title` text NOT NULL,
	`pipeline_id` text NOT NULL,
	`stage_id` integer NOT NULL,
	`account_id` integer,
	`primary_contact_id` integer,
	`owner_id` integer,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'BRL' NOT NULL,
	`probability` integer DEFAULT 0 NOT NULL,
	`expected_close_date` text DEFAULT '' NOT NULL,
	`outcome` text DEFAULT 'open' NOT NULL,
	`closed_at` text DEFAULT '' NOT NULL,
	`lost_reason_id` integer,
	`lost_reason_detail` text DEFAULT '' NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	`stage_entered_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`custom_fields` text DEFAULT '{}' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`organization_id`,`pipeline_id`) REFERENCES `pipelines`(`organization_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`,`pipeline_id`,`stage_id`) REFERENCES `pipeline_stage_definitions`(`organization_id`,`pipeline_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`,`account_id`) REFERENCES `accounts`(`organization_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`organization_id`,`primary_contact_id`) REFERENCES `contacts`(`organization_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`organization_id`,`lost_reason_id`) REFERENCES `lost_reasons`(`organization_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "deal_outcome_valid" CHECK("deals"."outcome" IN ('open', 'won', 'lost')),
	CONSTRAINT "deal_amount_valid" CHECK("deals"."amount_minor" >= 0 AND "deals"."amount_minor" <= 9000000000000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deals_org_id_unique` ON `deals` (`organization_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `deals_creation_key_unique` ON `deals` (`organization_id`,`creation_key`);--> statement-breakpoint
CREATE INDEX `deals_org_pipeline_stage_idx` ON `deals` (`organization_id`,`pipeline_id`,`stage_id`);--> statement-breakpoint
CREATE INDEX `deals_org_outcome_idx` ON `deals` (`organization_id`,`outcome`);--> statement-breakpoint
CREATE INDEX `deals_org_owner_idx` ON `deals` (`organization_id`,`owner_id`);--> statement-breakpoint
CREATE INDEX `deals_org_close_idx` ON `deals` (`organization_id`,`expected_close_date`);--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`key` text NOT NULL,
	`scope` text NOT NULL,
	`result_ref` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idempotency_keys_unique` ON `idempotency_keys` (`organization_id`,`key`);--> statement-breakpoint
CREATE TABLE `identity_keys` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` integer NOT NULL,
	`kind` text NOT NULL,
	`value` text NOT NULL,
	`strength` text DEFAULT 'forte' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `identity_keys_lookup_idx` ON `identity_keys` (`organization_id`,`entity`,`kind`,`value`);--> statement-breakpoint
CREATE INDEX `identity_keys_entity_idx` ON `identity_keys` (`organization_id`,`entity`,`entity_id`);--> statement-breakpoint
CREATE TABLE `lost_reasons` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lost_reasons_org_id_unique` ON `lost_reasons` (`organization_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `lost_reasons_org_name_unique` ON `lost_reasons` (`organization_id`,`name`);--> statement-breakpoint
CREATE TABLE `migration_map` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`legacy_table` text NOT NULL,
	`legacy_id` integer NOT NULL,
	`target_table` text NOT NULL,
	`target_id` integer,
	`status` text DEFAULT 'migrado' NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `migration_map_unique` ON `migration_map` (`organization_id`,`legacy_table`,`legacy_id`,`target_table`);--> statement-breakpoint
CREATE INDEX `migration_map_status_idx` ON `migration_map` (`organization_id`,`status`);--> statement-breakpoint
CREATE TABLE `pipeline_stage_definitions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`pipeline_id` text NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`color` text DEFAULT '#6d5dfc' NOT NULL,
	`probability` integer DEFAULT 0 NOT NULL,
	`outcome` text DEFAULT 'open' NOT NULL,
	`required_fields` text DEFAULT '[]' NOT NULL,
	`sla_days` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`organization_id`,`pipeline_id`) REFERENCES `pipelines`(`organization_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "stage_outcome_valid" CHECK("pipeline_stage_definitions"."outcome" IN ('open', 'won', 'lost')),
	CONSTRAINT "stage_probability_valid" CHECK("pipeline_stage_definitions"."probability" BETWEEN 0 AND 100)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stage_definitions_org_id_unique` ON `pipeline_stage_definitions` (`organization_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `stage_definitions_pipeline_id_unique` ON `pipeline_stage_definitions` (`organization_id`,`pipeline_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `stage_definitions_pipeline_position_unique` ON `pipeline_stage_definitions` (`organization_id`,`pipeline_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `stage_definitions_pipeline_name_unique` ON `pipeline_stage_definitions` (`organization_id`,`pipeline_id`,`name`);--> statement-breakpoint
CREATE TABLE `pipelines` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pipelines_org_id_unique` ON `pipelines` (`organization_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `pipelines_org_name_unique` ON `pipelines` (`organization_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `pipelines_active_default_unique` ON `pipelines` (`organization_id`) WHERE "pipelines"."is_default" = 1 AND "pipelines"."status" = 'active';--> statement-breakpoint
CREATE INDEX `pipelines_org_status_idx` ON `pipelines` (`organization_id`,`status`);