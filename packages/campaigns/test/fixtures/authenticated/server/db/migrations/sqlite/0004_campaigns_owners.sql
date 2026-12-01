ALTER TABLE `campaigns` ADD `ownerType` text;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `ownerId` text;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `topic` text DEFAULT 'campaigns.message' NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `trigger` text;--> statement-breakpoint
CREATE INDEX `campaign_owner_idx` ON `campaigns` (`ownerType`,`ownerId`);