CREATE TABLE `short_link_clicks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`linkId` text NOT NULL,
	`at` integer NOT NULL,
	`subject` text,
	`referrerHost` text,
	FOREIGN KEY (`linkId`) REFERENCES `short_links`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `short_link_clicks_link_idx` ON `short_link_clicks` (`linkId`,`at`);--> statement-breakpoint
CREATE INDEX `short_link_clicks_at_idx` ON `short_link_clicks` (`at`);--> statement-breakpoint
CREATE TABLE `short_links` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`url` text NOT NULL,
	`ownerModule` text NOT NULL,
	`ownerRefId` text,
	`title` text,
	`track` integer DEFAULT true NOT NULL,
	`expiresAt` integer,
	`autoDelete` integer DEFAULT false NOT NULL,
	`disabledAt` integer,
	`clicks` integer DEFAULT 0 NOT NULL,
	`lastClickedAt` integer,
	`createdBy` integer,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `short_links_code_idx` ON `short_links` (`code`);--> statement-breakpoint
CREATE INDEX `short_links_owner_idx` ON `short_links` (`ownerModule`,`ownerRefId`);--> statement-breakpoint
CREATE INDEX `short_links_created_idx` ON `short_links` (`createdAt`);--> statement-breakpoint
CREATE INDEX `short_links_expires_idx` ON `short_links` (`expiresAt`);