CREATE TABLE `user_terms_acceptances` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`userId` integer NOT NULL,
	`version` text NOT NULL,
	`locale` text NOT NULL,
	`contentHash` text NOT NULL,
	`acceptedAt` integer NOT NULL,
	`source` text NOT NULL,
	`ipHash` text,
	`userAgent` text
);
--> statement-breakpoint
CREATE INDEX `user_terms_acceptance_user_idx` ON `user_terms_acceptances` (`userId`);--> statement-breakpoint
ALTER TABLE `users` ADD `accepted_terms_version` text;