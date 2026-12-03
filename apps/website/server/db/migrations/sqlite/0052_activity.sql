CREATE TABLE `activity_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`action` text NOT NULL,
	`module` text NOT NULL,
	`actor_id` text,
	`target_type` text,
	`target_id` text,
	`target_label` text,
	`target_path` text,
	`feed` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `activity_entries_created_idx` ON `activity_entries` (`created_at`);--> statement-breakpoint
CREATE INDEX `activity_entries_actor_idx` ON `activity_entries` (`actor_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `activity_scopes` (
	`entry_id` text NOT NULL,
	`scope_type` text NOT NULL,
	`scope_id` text NOT NULL,
	PRIMARY KEY(`entry_id`, `scope_type`, `scope_id`),
	FOREIGN KEY (`entry_id`) REFERENCES `activity_entries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `activity_scopes_scope_idx` ON `activity_scopes` (`scope_type`,`scope_id`,`entry_id`);