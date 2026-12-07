CREATE TABLE `audit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`run_id` text NOT NULL,
	`action` text NOT NULL,
	`content_hash` text NOT NULL,
	`event_hash` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_events_owner_run_idx` ON `audit_events` (`owner_id`,`run_id`);--> statement-breakpoint
CREATE TABLE `research_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`company` text NOT NULL,
	`ticker` text NOT NULL,
	`model_version` text NOT NULL,
	`input_hash` text NOT NULL,
	`content_hash` text NOT NULL,
	`payload_json` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `research_runs_owner_created_idx` ON `research_runs` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `usage_budgets` (
	`bucket_key` text PRIMARY KEY NOT NULL,
	`usage_count` integer NOT NULL,
	`updated_at` text NOT NULL
);
