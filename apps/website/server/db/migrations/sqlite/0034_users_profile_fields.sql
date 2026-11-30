ALTER TABLE `users` ADD `nickname` text;--> statement-breakpoint
ALTER TABLE `users` ADD `people_number` text;--> statement-breakpoint
ALTER TABLE `users` ADD `photo_opt_out` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `tag_opt_out` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `users_people_number_idx` ON `users` (`people_number`);