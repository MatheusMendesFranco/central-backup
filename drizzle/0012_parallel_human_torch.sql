PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_administrative_access_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`administrator_email` text NOT NULL,
	`reason` text NOT NULL,
	`approved_by` text NOT NULL,
	`expires_at` text NOT NULL,
	`revoked_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`administrator_email`) REFERENCES `user_accounts`(`email`) ON UPDATE cascade ON DELETE restrict
);
--> statement-breakpoint
INSERT INTO `__new_administrative_access_grants`("id", "organization_id", "administrator_email", "reason", "approved_by", "expires_at", "revoked_at", "created_at", "updated_at") SELECT "id", "organization_id", "administrator_email", "reason", "approved_by", "expires_at", "revoked_at", "created_at", "updated_at" FROM `administrative_access_grants`;--> statement-breakpoint
DROP TABLE `administrative_access_grants`;--> statement-breakpoint
ALTER TABLE `__new_administrative_access_grants` RENAME TO `administrative_access_grants`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `administrative_access_grants_org_idx` ON `administrative_access_grants` (`organization_id`);--> statement-breakpoint
CREATE INDEX `administrative_access_grants_admin_idx` ON `administrative_access_grants` (`administrator_email`);--> statement-breakpoint
CREATE INDEX `administrative_access_grants_expiry_idx` ON `administrative_access_grants` (`expires_at`);--> statement-breakpoint
CREATE TABLE `__new_organization_roles` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`system_role` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'Ativo' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_organization_roles`("id", "organization_id", "name", "description", "system_role", "status", "created_at", "updated_at") SELECT "id", "organization_id", "name", "description", "system_role", "status", "created_at", "updated_at" FROM `organization_roles`;--> statement-breakpoint
DROP TABLE `organization_roles`;--> statement-breakpoint
ALTER TABLE `__new_organization_roles` RENAME TO `organization_roles`;--> statement-breakpoint
CREATE UNIQUE INDEX `organization_roles_org_name_unique` ON `organization_roles` (`organization_id`,`name`);--> statement-breakpoint
CREATE TABLE `__new_password_reset_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_email` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text DEFAULT '' NOT NULL,
	`requested_by_hash` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_email`) REFERENCES `user_accounts`(`email`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_password_reset_tokens`("id", "user_email", "token_hash", "expires_at", "used_at", "requested_by_hash", "created_at", "updated_at") SELECT "id", "user_email", "token_hash", "expires_at", "used_at", "requested_by_hash", "created_at", "updated_at" FROM `password_reset_tokens`;--> statement-breakpoint
DROP TABLE `password_reset_tokens`;--> statement-breakpoint
ALTER TABLE `__new_password_reset_tokens` RENAME TO `password_reset_tokens`;--> statement-breakpoint
CREATE UNIQUE INDEX `password_reset_tokens_token_hash_unique` ON `password_reset_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `password_reset_tokens_email_idx` ON `password_reset_tokens` (`user_email`);--> statement-breakpoint
CREATE INDEX `password_reset_tokens_expiry_idx` ON `password_reset_tokens` (`expires_at`);--> statement-breakpoint
CREATE TABLE `__new_role_permission_assignments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`role_id` text NOT NULL,
	`permission` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `organization_roles`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_role_permission_assignments`("id", "role_id", "permission", "created_at", "updated_at") SELECT "id", "role_id", "permission", "created_at", "updated_at" FROM `role_permission_assignments`;--> statement-breakpoint
DROP TABLE `role_permission_assignments`;--> statement-breakpoint
ALTER TABLE `__new_role_permission_assignments` RENAME TO `role_permission_assignments`;--> statement-breakpoint
CREATE UNIQUE INDEX `role_permission_assignments_unique` ON `role_permission_assignments` (`role_id`,`permission`);