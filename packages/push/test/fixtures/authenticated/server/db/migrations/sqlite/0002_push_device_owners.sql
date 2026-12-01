PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_push_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` integer,
	`ownerType` text,
	`ownerId` text,
	`platform` text NOT NULL,
	`token` text NOT NULL,
	`provider` text,
	`appId` text,
	`locale` text,
	`lastSeenAt` integer NOT NULL,
	`createdAt` integer NOT NULL,
	`revokedAt` integer,
	`secretHash` text,
	`failures` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_push_devices`("id", "userId", "ownerType", "ownerId", "platform", "token", "provider", "appId", "locale", "lastSeenAt", "createdAt", "revokedAt", "secretHash", "failures") SELECT "id", "userId", NULL, NULL, "platform", "token", "provider", "appId", "locale", "lastSeenAt", "createdAt", "revokedAt", "secretHash", "failures" FROM `push_devices`;--> statement-breakpoint
DROP TABLE `push_devices`;--> statement-breakpoint
ALTER TABLE `__new_push_devices` RENAME TO `push_devices`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `push_devices_token_unique` ON `push_devices` (`token`);--> statement-breakpoint
CREATE INDEX `push_device_user_idx` ON `push_devices` (`userId`);--> statement-breakpoint
CREATE INDEX `push_device_owner_idx` ON `push_devices` (`ownerType`,`ownerId`);