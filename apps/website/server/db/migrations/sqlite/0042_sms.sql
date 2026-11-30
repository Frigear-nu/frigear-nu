CREATE TABLE `sms_broadcasts` (
	`id` text PRIMARY KEY NOT NULL,
	`body` text NOT NULL,
	`from_requested` text,
	`audience` text NOT NULL,
	`total` integer DEFAULT 0 NOT NULL,
	`created_by_id` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sms_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`platform` text,
	`operation_id` text,
	`channels` text NOT NULL,
	`secret_hash` text,
	`push_device_id` text,
	`online` integer DEFAULT false NOT NULL,
	`last_seen_at` integer,
	`paired_by_id` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sms_devices_secretHash_unique` ON `sms_devices` (`secret_hash`);--> statement-breakpoint
CREATE TABLE `sms_inbound` (
	`id` text PRIMARY KEY NOT NULL,
	`number_id` text,
	`to` text NOT NULL,
	`from` text NOT NULL,
	`body` text NOT NULL,
	`provider_id` text NOT NULL,
	`external_id` text NOT NULL,
	`device_id` text,
	`received_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sms_inbound_external_idx` ON `sms_inbound` (`provider_id`,`external_id`);--> statement-breakpoint
CREATE INDEX `sms_inbound_received_idx` ON `sms_inbound` (`received_at`);--> statement-breakpoint
CREATE TABLE `sms_numbers` (
	`id` text PRIMARY KEY NOT NULL,
	`provider_id` text NOT NULL,
	`device_id` text,
	`number` text,
	`label` text,
	`sim_subscription_id` integer,
	`can_send` integer DEFAULT true NOT NULL,
	`can_receive` integer DEFAULT true NOT NULL,
	`operation_id` text,
	`is_default` integer DEFAULT false NOT NULL,
	`priority` integer DEFAULT 100 NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`rate_limit` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `sms_devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sms_numbers_number_unique` ON `sms_numbers` (`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `sms_numbers_device_line_idx` ON `sms_numbers` (`device_id`,`sim_subscription_id`);--> statement-breakpoint
CREATE INDEX `sms_numbers_operation_idx` ON `sms_numbers` (`operation_id`);--> statement-breakpoint
CREATE TABLE `sms_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`number_id` text,
	`from_number` text,
	`to` text NOT NULL,
	`body` text NOT NULL,
	`source` text,
	`ref` text,
	`status` text NOT NULL,
	`provider_id` text,
	`external_id` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`tried_number_ids` text NOT NULL,
	`from_requested` text,
	`operation_id` text,
	`failover` integer DEFAULT true NOT NULL,
	`broadcast_id` text,
	`error` text,
	`queued_at` integer,
	`claimed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`broadcast_id`) REFERENCES `sms_broadcasts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `sms_outbox_status_idx` ON `sms_outbox` (`status`,`number_id`);--> statement-breakpoint
CREATE INDEX `sms_outbox_external_idx` ON `sms_outbox` (`provider_id`,`external_id`);--> statement-breakpoint
CREATE INDEX `sms_outbox_broadcast_idx` ON `sms_outbox` (`broadcast_id`);--> statement-breakpoint
CREATE INDEX `sms_outbox_created_idx` ON `sms_outbox` (`created_at`);--> statement-breakpoint
CREATE TABLE `sms_pairings` (
	`id` text PRIMARY KEY NOT NULL,
	`code_hash` text NOT NULL,
	`device_id` text NOT NULL,
	`purpose` text NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`created_by_id` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `sms_devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sms_pairings_codeHash_unique` ON `sms_pairings` (`code_hash`);--> statement-breakpoint
CREATE TABLE `sms_providers` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`config` text NOT NULL,
	`secrets_enc` text,
	`priority` integer DEFAULT 100 NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`source` text DEFAULT 'db' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
