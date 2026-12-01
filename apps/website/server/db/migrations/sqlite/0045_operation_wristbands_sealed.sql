DROP INDEX `operation_wristband_number_unique`;--> statement-breakpoint
DROP INDEX `operation_wristband_nfc_unique`;--> statement-breakpoint
ALTER TABLE `operation_wristbands` ADD `number_hash` text;--> statement-breakpoint
ALTER TABLE `operation_wristbands` ADD `nfc_uid_hash` text;--> statement-breakpoint
CREATE UNIQUE INDEX `operation_wristband_number_unique` ON `operation_wristbands` (`operation_id`,`number_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `operation_wristband_nfc_unique` ON `operation_wristbands` (`operation_id`,`nfc_uid_hash`);