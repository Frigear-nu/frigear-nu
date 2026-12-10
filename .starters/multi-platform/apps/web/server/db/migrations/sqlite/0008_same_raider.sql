ALTER TABLE `oauth_applications` ADD `source` text DEFAULT 'admin' NOT NULL;--> statement-breakpoint
ALTER TABLE `oauth_applications` ADD `metadataHash` text;--> statement-breakpoint
ALTER TABLE `oauth_applications` ADD `metadataUrl` text;--> statement-breakpoint
ALTER TABLE `oauth_applications` ADD `metadataFetchedAt` integer;--> statement-breakpoint
ALTER TABLE `oauth_applications` ADD `lastUsedAt` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_application_metadata_hash_idx` ON `oauth_applications` (`metadataHash`);--> statement-breakpoint
ALTER TABLE `oauth_authorization_codes` ADD `resource` text;--> statement-breakpoint
ALTER TABLE `oauth_authorization_codes` ADD `signedInAt` integer;--> statement-breakpoint
ALTER TABLE `oauth_refresh_tokens` ADD `resource` text;--> statement-breakpoint
ALTER TABLE `oauth_refresh_tokens` ADD `signedInAt` integer;--> statement-breakpoint
ALTER TABLE `oauth_scopes` ADD `service` text;--> statement-breakpoint
ALTER TABLE `users` ADD `nickname` text;