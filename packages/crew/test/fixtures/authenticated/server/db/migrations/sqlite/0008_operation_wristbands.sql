CREATE TABLE `operation_wristbands` (
	`id` text PRIMARY KEY NOT NULL,
	`operationId` text NOT NULL,
	`userId` integer NOT NULL,
	`number` text NOT NULL,
	`nfcUid` text,
	`status` text DEFAULT 'active' NOT NULL,
	`note` text,
	`source` text DEFAULT 'manual' NOT NULL,
	`createdAt` integer NOT NULL,
	`createdBy` integer,
	`revokedAt` integer,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `operation_wristband_number_unique` ON `operation_wristbands` (`operationId`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `operation_wristband_nfc_unique` ON `operation_wristbands` (`operationId`,`nfcUid`);--> statement-breakpoint
CREATE INDEX `operation_wristband_user_idx` ON `operation_wristbands` (`userId`);--> statement-breakpoint
CREATE UNIQUE INDEX `operation_wristband_active_unique` ON `operation_wristbands` (`operationId`,`userId`) WHERE status = 'active';