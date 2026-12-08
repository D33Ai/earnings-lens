CREATE TABLE `research_governance` (
	`run_id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`author_id` text NOT NULL,
	`state` text NOT NULL,
	`version` integer NOT NULL,
	`content_hash` text NOT NULL,
	`approved_content_hash` text,
	`reviewed_by` text,
	`last_event_id` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `workspace_research_runs`(`run_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "research_governance_state" CHECK("research_governance"."state" IN ('draft','in_review','approved','rejected','released')),
	CONSTRAINT "research_governance_version" CHECK("research_governance"."version" >= 1),
	CONSTRAINT "research_governance_approval" CHECK(("research_governance"."state" IN ('approved','released') AND "research_governance"."approved_content_hash" IS NOT NULL AND "research_governance"."approved_content_hash" = "research_governance"."content_hash" AND "research_governance"."reviewed_by" IS NOT NULL AND "research_governance"."reviewed_by" != "research_governance"."author_id") OR ("research_governance"."state" NOT IN ('approved','released') AND "research_governance"."approved_content_hash" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `research_governance_workspace_state_idx` ON `research_governance` (`workspace_id`,`state`);--> statement-breakpoint
CREATE TABLE `workspace_audit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`target_id` text NOT NULL,
	`detail_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `workspace_audit_events_workspace_created_idx` ON `workspace_audit_events` (`workspace_id`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `workspace_memberships` (
	`workspace_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`active` integer NOT NULL,
	`version` integer NOT NULL,
	`last_event_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`workspace_id`, `user_id`),
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "workspace_memberships_role" CHECK("workspace_memberships"."role" IN ('owner','analyst','reviewer','viewer')),
	CONSTRAINT "workspace_memberships_active" CHECK("workspace_memberships"."active" IN (0,1) AND ("workspace_memberships"."role" != 'owner' OR "workspace_memberships"."active" = 1)),
	CONSTRAINT "workspace_memberships_version" CHECK("workspace_memberships"."version" >= 1)
);
--> statement-breakpoint
CREATE INDEX `workspace_memberships_user_idx` ON `workspace_memberships` (`user_id`,`active`);--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_memberships_single_owner` ON `workspace_memberships` (`workspace_id`) WHERE "workspace_memberships"."role" = 'owner' AND "workspace_memberships"."active" = 1;--> statement-breakpoint
CREATE TABLE `workspace_research_runs` (
	`run_id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `workspace_research_runs_workspace_idx` ON `workspace_research_runs` (`workspace_id`,`run_id`);--> statement-breakpoint
CREATE TABLE `workspaces` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`owner_id` text NOT NULL,
	`personal` integer NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "workspaces_personal_boolean" CHECK("workspaces"."personal" IN (0,1))
);
--> statement-breakpoint
CREATE INDEX `workspaces_owner_idx` ON `workspaces` (`owner_id`);--> statement-breakpoint
CREATE TABLE `execution_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`user_id` text NOT NULL,
	`operation` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`input_hash` text NOT NULL,
	`claim_token` text NOT NULL,
	`status` text NOT NULL,
	`request_id` text NOT NULL,
	`result_json` text,
	`output_hash` text,
	`failure_code` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`lease_expires_at` text NOT NULL,
	`completed_at` text,
	CONSTRAINT "execution_jobs_operation_check" CHECK("execution_jobs"."operation" IN ('analysis', 'transcription')),
	CONSTRAINT "execution_jobs_status_check" CHECK("execution_jobs"."status" IN ('running', 'succeeded', 'failed', 'indeterminate')),
	CONSTRAINT "execution_jobs_result_check" CHECK(("execution_jobs"."status" = 'succeeded' AND "execution_jobs"."result_json" IS NOT NULL AND "execution_jobs"."output_hash" IS NOT NULL AND "execution_jobs"."completed_at" IS NOT NULL AND "execution_jobs"."failure_code" IS NULL) OR ("execution_jobs"."status" = 'running' AND "execution_jobs"."result_json" IS NULL AND "execution_jobs"."output_hash" IS NULL AND "execution_jobs"."completed_at" IS NULL AND "execution_jobs"."failure_code" IS NULL) OR ("execution_jobs"."status" IN ('failed', 'indeterminate') AND "execution_jobs"."result_json" IS NULL AND "execution_jobs"."output_hash" IS NULL AND "execution_jobs"."completed_at" IS NOT NULL AND "execution_jobs"."failure_code" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `execution_jobs_idempotency_idx` ON `execution_jobs` (`workspace_id`,`user_id`,`operation`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `execution_jobs_scope_created_idx` ON `execution_jobs` (`workspace_id`,`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `execution_jobs_user_day_idx` ON `execution_jobs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `execution_jobs_created_idx` ON `execution_jobs` (`created_at`);