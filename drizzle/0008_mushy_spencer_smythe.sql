DROP INDEX `team_members_org_email_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `team_members_org_email_unique` ON `team_members` (`organization_id`,`email`) WHERE "team_members"."email" <> '';