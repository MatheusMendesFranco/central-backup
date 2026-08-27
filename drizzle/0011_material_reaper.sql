CREATE TABLE `administrative_access_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`administrator_email` text NOT NULL,
	`reason` text NOT NULL,
	`approved_by` text NOT NULL,
	`expires_at` text NOT NULL,
	`revoked_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `administrative_access_grants_org_idx` ON `administrative_access_grants` (`organization_id`);--> statement-breakpoint
CREATE INDEX `administrative_access_grants_admin_idx` ON `administrative_access_grants` (`administrator_email`);--> statement-breakpoint
CREATE INDEX `administrative_access_grants_expiry_idx` ON `administrative_access_grants` (`expires_at`);--> statement-breakpoint
CREATE TABLE `organization_roles` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`system_role` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'Ativo' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `organization_roles_org_name_unique` ON `organization_roles` (`organization_id`,`name`);--> statement-breakpoint
CREATE TABLE `password_reset_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_email` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text DEFAULT '' NOT NULL,
	`requested_by_hash` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `password_reset_tokens_token_hash_unique` ON `password_reset_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `password_reset_tokens_email_idx` ON `password_reset_tokens` (`user_email`);--> statement-breakpoint
CREATE INDEX `password_reset_tokens_expiry_idx` ON `password_reset_tokens` (`expires_at`);--> statement-breakpoint
CREATE TABLE `role_permission_assignments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`role_id` text NOT NULL,
	`permission` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `role_permission_assignments_unique` ON `role_permission_assignments` (`role_id`,`permission`);--> statement-breakpoint
ALTER TABLE `audit_logs` ADD `actor_email` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `audit_logs` ADD `request_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `audit_logs` ADD `ip_hash` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `audit_logs` ADD `metadata_json` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `organization_members` ADD `last_access_at` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `organizations` ADD `suspended_at` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `organizations` ADD `deployment_stage` text DEFAULT 'Em implantação' NOT NULL;--> statement-breakpoint
ALTER TABLE `organizations` ADD `support_notes` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `platform_setup` ADD `bootstrap_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_accounts` ADD `must_change_password` integer DEFAULT true NOT NULL;--> statement-breakpoint
UPDATE `user_accounts` SET `must_change_password` = false;--> statement-breakpoint
ALTER TABLE `user_accounts` ADD `password_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_accounts` ADD `failed_login_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_accounts` ADD `locked_until` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_accounts` ADD `last_login_at` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_accounts` ADD `suspended_at` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_sessions` ADD `active_organization_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_sessions` ADD `password_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_sessions` ADD `remembered` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_sessions` ADD `revoked_at` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_sessions` ADD `user_agent_hash` text DEFAULT '' NOT NULL;
