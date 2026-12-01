ALTER TABLE `team_members` ADD `showPublicly` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `team_members` ADD `showPubliclySetBy` integer;--> statement-breakpoint
ALTER TABLE `team_members` ADD `showPubliclySetAt` integer;--> statement-breakpoint
ALTER TABLE `teams` ADD `slug` text;--> statement-breakpoint
ALTER TABLE `teams` ADD `public` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `teams` ADD `image` text;--> statement-breakpoint
ALTER TABLE `teams` ADD `contactEmail` text;--> statement-breakpoint
ALTER TABLE `teams` ADD `formRef` text;--> statement-breakpoint
ALTER TABLE `teams` ADD `startsAt` integer;--> statement-breakpoint
ALTER TABLE `teams` ADD `endsAt` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `team_slug_unique` ON `teams` (`slug`);