ALTER TABLE `sms_inbound` ADD `price` text;--> statement-breakpoint
ALTER TABLE `sms_inbound` ADD `currency` text;--> statement-breakpoint
ALTER TABLE `sms_outbox` ADD `price` text;--> statement-breakpoint
ALTER TABLE `sms_outbox` ADD `currency` text;