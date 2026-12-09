ALTER TABLE `users` ADD `externalId` text;--> statement-breakpoint
ALTER TABLE `users` ADD `flagged` integer DEFAULT false NOT NULL;