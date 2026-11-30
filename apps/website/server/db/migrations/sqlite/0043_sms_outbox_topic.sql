ALTER TABLE `sms_outbox` ADD `topic` text;--> statement-breakpoint
CREATE INDEX `sms_outbox_source_idx` ON `sms_outbox` (`source`);