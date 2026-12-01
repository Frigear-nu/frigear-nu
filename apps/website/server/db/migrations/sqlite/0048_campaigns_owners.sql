ALTER TABLE `campaigns` ADD `owner_type` text;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `owner_id` text;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `topic` text DEFAULT 'campaigns.message' NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `trigger` text;--> statement-breakpoint
CREATE INDEX `campaign_owner_idx` ON `campaigns` (`owner_type`,`owner_id`);