ALTER TABLE `users` ADD `nickname` text;--> statement-breakpoint
ALTER TABLE `users` ADD `peopleNumber` text;--> statement-breakpoint
ALTER TABLE `users` ADD `photoOptOut` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `tagOptOut` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `users_people_number_idx` ON `users` (`peopleNumber`);