CREATE TABLE `team_contributions` (
	`id` text PRIMARY KEY NOT NULL,
	`projectTeamId` text NOT NULL,
	`teamId` text NOT NULL,
	`note` text,
	`sort` integer DEFAULT 0 NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`projectTeamId`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`teamId`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `team_contribution_unique` ON `team_contributions` (`projectTeamId`,`teamId`);--> statement-breakpoint
CREATE INDEX `team_contribution_team_idx` ON `team_contributions` (`teamId`);