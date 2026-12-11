CREATE TABLE `slack_user_links` (
	`team_id` text NOT NULL,
	`slack_user_id` text NOT NULL,
	`enterprise_id` text,
	`user_id` integer NOT NULL,
	`source` text DEFAULT 'link' NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`team_id`, `slack_user_id`)
);
--> statement-breakpoint
CREATE INDEX `slack_user_links_user_idx` ON `slack_user_links` (`user_id`);