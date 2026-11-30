CREATE TABLE `user_terms_acceptances` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`version` text NOT NULL,
	`locale` text NOT NULL,
	`content_hash` text NOT NULL,
	`accepted_at` integer NOT NULL,
	`source` text NOT NULL,
	`ip_hash` text,
	`user_agent` text
);
--> statement-breakpoint
CREATE INDEX `user_terms_acceptance_user_idx` ON `user_terms_acceptances` (`user_id`);--> statement-breakpoint
ALTER TABLE `users` ADD `accepted_terms_version` text;