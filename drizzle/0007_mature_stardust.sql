CREATE INDEX `ai_conversations_org_owner_idx` ON `ai_conversations` (`organization_id`,`owner_email`);--> statement-breakpoint
CREATE INDEX `ai_messages_org_conversation_idx` ON `ai_messages` (`organization_id`,`conversation_id`);--> statement-breakpoint
CREATE INDEX `audit_logs_org_created_idx` ON `audit_logs` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `calendar_events_org_start_idx` ON `calendar_events` (`organization_id`,`start_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `document_versions_org_document_version_unique` ON `document_versions` (`organization_id`,`document_id`,`version`);--> statement-breakpoint
CREATE INDEX `documents_org_updated_idx` ON `documents` (`organization_id`,`updated_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `event_participants_org_event_member_unique` ON `event_participants` (`organization_id`,`event_id`,`member_id`);--> statement-breakpoint
CREATE INDEX `imported_leads_org_status_idx` ON `imported_leads` (`organization_id`,`contact_status`);--> statement-breakpoint
CREATE INDEX `imported_leads_org_niche_idx` ON `imported_leads` (`organization_id`,`niche_id`);--> statement-breakpoint
CREATE INDEX `leads_org_stage_idx` ON `leads` (`organization_id`,`pipeline_stage_id`);--> statement-breakpoint
CREATE INDEX `leads_org_status_idx` ON `leads` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `products_org_status_idx` ON `products` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `sales_org_date_idx` ON `sales` (`organization_id`,`date`);--> statement-breakpoint
CREATE INDEX `tasks_org_due_idx` ON `tasks` (`organization_id`,`due_date`);--> statement-breakpoint
CREATE INDEX `team_members_org_email_idx` ON `team_members` (`organization_id`,`email`);