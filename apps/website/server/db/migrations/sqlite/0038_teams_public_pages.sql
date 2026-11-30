ALTER TABLE `team_members` ADD `show_publicly` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `team_members` ADD `show_publicly_set_by` integer;--> statement-breakpoint
ALTER TABLE `team_members` ADD `show_publicly_set_at` integer;--> statement-breakpoint
ALTER TABLE `teams` ADD `slug` text;--> statement-breakpoint
ALTER TABLE `teams` ADD `public` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `teams` ADD `image` text;--> statement-breakpoint
ALTER TABLE `teams` ADD `contact_email` text;--> statement-breakpoint
ALTER TABLE `teams` ADD `form_ref` text;--> statement-breakpoint
ALTER TABLE `teams` ADD `starts_at` integer;--> statement-breakpoint
ALTER TABLE `teams` ADD `ends_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `team_slug_unique` ON `teams` (`slug`);