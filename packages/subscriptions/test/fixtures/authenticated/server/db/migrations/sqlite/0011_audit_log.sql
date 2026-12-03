CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`action` text NOT NULL,
	`kind` text NOT NULL,
	`module` text NOT NULL,
	`actorId` text,
	`credential` text NOT NULL,
	`targetType` text,
	`targetId` text,
	`data` text,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_log_created_idx` ON `audit_log` (`createdAt`);--> statement-breakpoint
CREATE INDEX `audit_log_action_idx` ON `audit_log` (`action`,`createdAt`);--> statement-breakpoint
CREATE INDEX `audit_log_actor_idx` ON `audit_log` (`actorId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `audit_log_target_idx` ON `audit_log` (`targetType`,`targetId`);