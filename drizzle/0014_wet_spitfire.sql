CREATE TABLE `whatsapp_automation_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organization_id` text DEFAULT 'org-central' NOT NULL,
	`connection_id` integer NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`create_lead` integer DEFAULT true NOT NULL,
	`create_opportunity` integer DEFAULT false NOT NULL,
	`create_followup` integer DEFAULT false NOT NULL,
	`pipeline_stage_id` integer,
	`followup_delay_minutes` integer DEFAULT 60 NOT NULL,
	`responsible` text DEFAULT '' NOT NULL,
	`webhook_secret_hash` text DEFAULT '' NOT NULL,
	`created_by` text DEFAULT '' NOT NULL,
	`last_event_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_automation_rules_org_connection_unique` ON `whatsapp_automation_rules` (`organization_id`,`connection_id`);--> statement-breakpoint
CREATE TABLE `whatsapp_webhook_inbox` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text DEFAULT 'org-central' NOT NULL,
	`connection_id` integer NOT NULL,
	`provider_event_id` text NOT NULL,
	`event_type` text NOT NULL,
	`sender_key` text DEFAULT '' NOT NULL,
	`sender_phone` text DEFAULT '' NOT NULL,
	`sender_name` text DEFAULT '' NOT NULL,
	`message_body` text DEFAULT '' NOT NULL,
	`payload_digest` text NOT NULL,
	`status` text DEFAULT 'Recebido' NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`received_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`processed_at` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_webhook_inbox_provider_event_unique` ON `whatsapp_webhook_inbox` (`organization_id`,`connection_id`,`provider_event_id`);--> statement-breakpoint
CREATE INDEX `whatsapp_webhook_inbox_status_idx` ON `whatsapp_webhook_inbox` (`status`,`received_at`);