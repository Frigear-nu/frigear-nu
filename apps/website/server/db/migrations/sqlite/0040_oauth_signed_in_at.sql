ALTER TABLE `oauth_authorization_codes` ADD `signed_in_at` integer;--> statement-breakpoint
ALTER TABLE `oauth_refresh_tokens` ADD `signed_in_at` integer;