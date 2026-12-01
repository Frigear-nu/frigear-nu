CREATE TABLE `project_members` (
	`id` text PRIMARY KEY NOT NULL,
	`projectId` text NOT NULL,
	`userId` integer NOT NULL,
	`role` text NOT NULL,
	`addedBy` integer,
	`showPublicly` integer DEFAULT false NOT NULL,
	`showPubliclySetBy` integer,
	`showPubliclySetAt` integer,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`projectId`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_member_unique` ON `project_members` (`projectId`,`userId`);--> statement-breakpoint
CREATE INDEX `project_member_user_idx` ON `project_members` (`userId`);--> statement-breakpoint
CREATE TABLE `project_teams` (
	`id` text PRIMARY KEY NOT NULL,
	`projectId` text NOT NULL,
	`teamId` text NOT NULL,
	`note` text,
	`sort` integer DEFAULT 0 NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`projectId`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`teamId`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_team_unique` ON `project_teams` (`projectId`,`teamId`);--> statement-breakpoint
CREATE INDEX `project_team_team_idx` ON `project_teams` (`teamId`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`ownerType` text NOT NULL,
	`ownerId` text,
	`name` text NOT NULL,
	`searchText` text DEFAULT '' NOT NULL,
	`description` text,
	`slug` text,
	`public` integer DEFAULT false NOT NULL,
	`image` text,
	`contactEmail` text,
	`formRef` text,
	`startsAt` integer,
	`endsAt` integer,
	`sort` integer DEFAULT 0 NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `project_owner_idx` ON `projects` (`ownerType`,`ownerId`);--> statement-breakpoint
CREATE UNIQUE INDEX `project_slug_unique` ON `projects` (`slug`);--> statement-breakpoint
DROP TABLE `team_contributions`;