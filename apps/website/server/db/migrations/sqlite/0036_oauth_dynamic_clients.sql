ALTER TABLE `oauth_applications` ADD `source` text DEFAULT 'admin' NOT NULL;--> statement-breakpoint
ALTER TABLE `oauth_applications` ADD `metadata_hash` text;--> statement-breakpoint
ALTER TABLE `oauth_applications` ADD `metadata_url` text;--> statement-breakpoint
ALTER TABLE `oauth_applications` ADD `metadata_fetched_at` integer;--> statement-breakpoint
ALTER TABLE `oauth_applications` ADD `last_used_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_application_metadata_hash_idx` ON `oauth_applications` (`metadata_hash`);--> statement-breakpoint
ALTER TABLE `oauth_authorization_codes` ADD `resource` text;--> statement-breakpoint
ALTER TABLE `oauth_refresh_tokens` ADD `resource` text;