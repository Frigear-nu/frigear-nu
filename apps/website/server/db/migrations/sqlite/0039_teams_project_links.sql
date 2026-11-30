CREATE TABLE `team_contributions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_team_id` text NOT NULL,
	`team_id` text NOT NULL,
	`note` text,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `team_contribution_unique` ON `team_contributions` (`project_team_id`,`team_id`);--> statement-breakpoint
CREATE INDEX `team_contribution_team_idx` ON `team_contributions` (`team_id`);