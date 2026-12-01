PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_push_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` integer,
	`owner_type` text,
	`owner_id` text,
	`platform` text NOT NULL,
	`token` text NOT NULL,
	`provider` text,
	`app_id` text,
	`locale` text,
	`last_seen_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`revoked_at` integer,
	`secret_hash` text,
	`failures` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_push_devices`("id", "user_id", "owner_type", "owner_id", "platform", "token", "provider", "app_id", "locale", "last_seen_at", "created_at", "revoked_at", "secret_hash", "failures") SELECT "id", "user_id", NULL, NULL, "platform", "token", "provider", "app_id", "locale", "last_seen_at", "created_at", "revoked_at", "secret_hash", "failures" FROM `push_devices`;--> statement-breakpoint
DROP TABLE `push_devices`;--> statement-breakpoint
ALTER TABLE `__new_push_devices` RENAME TO `push_devices`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `push_devices_token_unique` ON `push_devices` (`token`);--> statement-breakpoint
CREATE INDEX `push_device_user_idx` ON `push_devices` (`user_id`);--> statement-breakpoint
CREATE INDEX `push_device_owner_idx` ON `push_devices` (`owner_type`,`owner_id`);