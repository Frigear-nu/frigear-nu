ALTER TABLE `oauth_authorization_codes` ADD `signedInAt` integer;--> statement-breakpoint
ALTER TABLE `oauth_refresh_tokens` ADD `signedInAt` integer;