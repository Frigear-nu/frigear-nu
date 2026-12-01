DROP INDEX `operation_wristband_number_unique`;--> statement-breakpoint
DROP INDEX `operation_wristband_nfc_unique`;--> statement-breakpoint
ALTER TABLE `operation_wristbands` ADD `numberHash` text;--> statement-breakpoint
ALTER TABLE `operation_wristbands` ADD `nfcUidHash` text;--> statement-breakpoint
CREATE UNIQUE INDEX `operation_wristband_number_unique` ON `operation_wristbands` (`operationId`,`numberHash`);--> statement-breakpoint
CREATE UNIQUE INDEX `operation_wristband_nfc_unique` ON `operation_wristbands` (`operationId`,`nfcUidHash`);