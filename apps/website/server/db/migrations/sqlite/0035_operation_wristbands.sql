CREATE TABLE `operation_wristbands` (
	`id` text PRIMARY KEY NOT NULL,
	`operation_id` text NOT NULL,
	`user_id` integer NOT NULL,
	`number` text NOT NULL,
	`nfc_uid` text,
	`status` text DEFAULT 'active' NOT NULL,
	`note` text,
	`source` text DEFAULT 'manual' NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` integer,
	`revoked_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `operation_wristband_number_unique` ON `operation_wristbands` (`operation_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `operation_wristband_nfc_unique` ON `operation_wristbands` (`operation_id`,`nfc_uid`);--> statement-breakpoint
CREATE INDEX `operation_wristband_user_idx` ON `operation_wristbands` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `operation_wristband_active_unique` ON `operation_wristbands` (`operation_id`,`user_id`) WHERE status = 'active';