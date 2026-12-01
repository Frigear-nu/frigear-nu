CREATE TABLE `auth_user_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`name` text NOT NULL,
	`tokenHash` text NOT NULL,
	`prefix` text NOT NULL,
	`last4` text NOT NULL,
	`scopes` text NOT NULL,
	`permissions` text,
	`expiresAt` integer,
	`lastUsedAt` integer,
	`revokedAt` integer,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_user_tokens_tokenHash_unique` ON `auth_user_tokens` (`tokenHash`);--> statement-breakpoint
CREATE INDEX `auth_user_tokens_user_idx` ON `auth_user_tokens` (`userId`);--> statement-breakpoint
CREATE TABLE `inbox_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`threadId` text,
	`mailboxId` text,
	`contactId` text,
	`actorId` integer,
	`action` text NOT NULL,
	`data` text,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `inbox_audit_thread_idx` ON `inbox_audit` (`threadId`);--> statement-breakpoint
CREATE INDEX `inbox_audit_contact_idx` ON `inbox_audit` (`contactId`);--> statement-breakpoint
CREATE INDEX `inbox_audit_mailbox_idx` ON `inbox_audit` (`mailboxId`);--> statement-breakpoint
CREATE INDEX `inbox_audit_created_idx` ON `inbox_audit` (`createdAt`);--> statement-breakpoint
CREATE TABLE `inbox_channel_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`mailboxId` text NOT NULL,
	`channel` text NOT NULL,
	`address` text NOT NULL,
	`config` text NOT NULL,
	`secretRef` text,
	`enabled` integer DEFAULT true NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`mailboxId`) REFERENCES `inbox_mailboxes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbox_channel_address_idx` ON `inbox_channel_accounts` (`channel`,`address`);--> statement-breakpoint
CREATE INDEX `inbox_channel_mailbox_idx` ON `inbox_channel_accounts` (`mailboxId`);--> statement-breakpoint
CREATE TABLE `inbox_contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`channel` text NOT NULL,
	`externalId` text NOT NULL,
	`name` text,
	`email` text,
	`phone` text,
	`userId` integer,
	`erasedAt` integer,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbox_contact_external_idx` ON `inbox_contacts` (`channel`,`externalId`);--> statement-breakpoint
CREATE INDEX `inbox_contact_user_idx` ON `inbox_contacts` (`userId`);--> statement-breakpoint
CREATE TABLE `inbox_email_cursors` (
	`key` text PRIMARY KEY NOT NULL,
	`channelAccountId` text NOT NULL,
	`driver` text NOT NULL,
	`state` text NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`channelAccountId`) REFERENCES `inbox_channel_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `inbox_email_cursor_account_idx` ON `inbox_email_cursors` (`channelAccountId`);--> statement-breakpoint
CREATE TABLE `inbox_mailboxes` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`ownerType` text NOT NULL,
	`ownerId` text,
	`name` text NOT NULL,
	`grants` text DEFAULT '[]' NOT NULL,
	`retentionDays` integer,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbox_mailboxes_key_unique` ON `inbox_mailboxes` (`key`);--> statement-breakpoint
CREATE INDEX `inbox_mailbox_owner_idx` ON `inbox_mailboxes` (`ownerType`,`ownerId`);--> statement-breakpoint
CREATE TABLE `inbox_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`threadId` text NOT NULL,
	`direction` text NOT NULL,
	`authorId` integer,
	`body` text NOT NULL,
	`attachments` text NOT NULL,
	`cc` text,
	`channelAccountId` text,
	`externalId` text,
	`contactId` text,
	`authenticated` integer DEFAULT false NOT NULL,
	`createdAtMs` integer NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`threadId`) REFERENCES `inbox_threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `inbox_message_thread_idx` ON `inbox_messages` (`threadId`,`createdAtMs`);--> statement-breakpoint
CREATE UNIQUE INDEX `inbox_message_external_idx` ON `inbox_messages` (`channelAccountId`,`externalId`);--> statement-breakpoint
CREATE INDEX `inbox_message_contact_idx` ON `inbox_messages` (`contactId`);--> statement-breakpoint
CREATE TABLE `inbox_threads` (
	`id` text PRIMARY KEY NOT NULL,
	`mailboxId` text NOT NULL,
	`contactId` text NOT NULL,
	`channelAccountId` text,
	`channel` text NOT NULL,
	`subject` text,
	`searchText` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`assigneeId` integer,
	`hiddenBelow` text,
	`preview` text,
	`lastMessageAt` integer NOT NULL,
	`anonymisedAt` integer,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`mailboxId`) REFERENCES `inbox_mailboxes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`contactId`) REFERENCES `inbox_contacts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`channelAccountId`) REFERENCES `inbox_channel_accounts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `inbox_thread_mailbox_idx` ON `inbox_threads` (`mailboxId`,`status`);--> statement-breakpoint
CREATE INDEX `inbox_thread_assignee_idx` ON `inbox_threads` (`assigneeId`);--> statement-breakpoint
CREATE INDEX `inbox_thread_contact_idx` ON `inbox_threads` (`contactId`);--> statement-breakpoint
CREATE INDEX `inbox_thread_last_idx` ON `inbox_threads` (`lastMessageAt`);--> statement-breakpoint
CREATE TABLE `inbox_tombstones` (
	`key` text PRIMARY KEY NOT NULL,
	`contactId` text,
	`permanent` integer DEFAULT false NOT NULL,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `inbox_tombstone_created_idx` ON `inbox_tombstones` (`createdAt`);--> statement-breakpoint
CREATE INDEX `inbox_tombstone_contact_idx` ON `inbox_tombstones` (`contactId`);--> statement-breakpoint
CREATE TABLE `password_resets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`userId` integer NOT NULL,
	`code` text NOT NULL,
	`expiresAt` integer NOT NULL,
	`usedAt` integer,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `password_resets_code_unique` ON `password_resets` (`code`);--> statement-breakpoint
CREATE INDEX `password_reset_user_idx` ON `password_resets` (`userId`);--> statement-breakpoint
CREATE TABLE `push_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` integer,
	`ownerType` text,
	`ownerId` text,
	`platform` text NOT NULL,
	`token` text NOT NULL,
	`provider` text,
	`appId` text,
	`locale` text,
	`lastSeenAt` integer NOT NULL,
	`createdAt` integer NOT NULL,
	`revokedAt` integer,
	`secretHash` text,
	`failures` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_devices_token_unique` ON `push_devices` (`token`);--> statement-breakpoint
CREATE INDEX `push_device_user_idx` ON `push_devices` (`userId`);--> statement-breakpoint
CREATE INDEX `push_device_owner_idx` ON `push_devices` (`ownerType`,`ownerId`);--> statement-breakpoint
CREATE TABLE `sms_broadcasts` (
	`id` text PRIMARY KEY NOT NULL,
	`body` text NOT NULL,
	`fromRequested` text,
	`audience` text NOT NULL,
	`total` integer DEFAULT 0 NOT NULL,
	`createdById` integer,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sms_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`platform` text,
	`operationId` text,
	`channels` text NOT NULL,
	`secretHash` text,
	`pushDeviceId` text,
	`online` integer DEFAULT false NOT NULL,
	`lastSeenAt` integer,
	`pairedById` integer,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	`revokedAt` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sms_devices_secretHash_unique` ON `sms_devices` (`secretHash`);--> statement-breakpoint
CREATE TABLE `sms_inbound` (
	`id` text PRIMARY KEY NOT NULL,
	`numberId` text,
	`to` text NOT NULL,
	`from` text NOT NULL,
	`body` text NOT NULL,
	`providerId` text NOT NULL,
	`externalId` text NOT NULL,
	`deviceId` text,
	`receivedAt` integer NOT NULL,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sms_inbound_external_idx` ON `sms_inbound` (`providerId`,`externalId`);--> statement-breakpoint
CREATE INDEX `sms_inbound_received_idx` ON `sms_inbound` (`receivedAt`);--> statement-breakpoint
CREATE TABLE `sms_numbers` (
	`id` text PRIMARY KEY NOT NULL,
	`providerId` text NOT NULL,
	`deviceId` text,
	`number` text,
	`label` text,
	`simSubscriptionId` integer,
	`canSend` integer DEFAULT true NOT NULL,
	`canReceive` integer DEFAULT true NOT NULL,
	`operationId` text,
	`isDefault` integer DEFAULT false NOT NULL,
	`priority` integer DEFAULT 100 NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`rateLimit` integer,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`deviceId`) REFERENCES `sms_devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sms_numbers_number_unique` ON `sms_numbers` (`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `sms_numbers_device_line_idx` ON `sms_numbers` (`deviceId`,`simSubscriptionId`);--> statement-breakpoint
CREATE INDEX `sms_numbers_operation_idx` ON `sms_numbers` (`operationId`);--> statement-breakpoint
CREATE TABLE `sms_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`numberId` text,
	`fromNumber` text,
	`to` text NOT NULL,
	`body` text NOT NULL,
	`source` text,
	`ref` text,
	`status` text NOT NULL,
	`providerId` text,
	`externalId` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`triedNumberIds` text NOT NULL,
	`fromRequested` text,
	`operationId` text,
	`failover` integer DEFAULT true NOT NULL,
	`broadcastId` text,
	`error` text,
	`queuedAt` integer,
	`claimedAt` integer,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`broadcastId`) REFERENCES `sms_broadcasts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `sms_outbox_status_idx` ON `sms_outbox` (`status`,`numberId`);--> statement-breakpoint
CREATE INDEX `sms_outbox_external_idx` ON `sms_outbox` (`providerId`,`externalId`);--> statement-breakpoint
CREATE INDEX `sms_outbox_broadcast_idx` ON `sms_outbox` (`broadcastId`);--> statement-breakpoint
CREATE INDEX `sms_outbox_created_idx` ON `sms_outbox` (`createdAt`);--> statement-breakpoint
CREATE TABLE `sms_pairings` (
	`id` text PRIMARY KEY NOT NULL,
	`codeHash` text NOT NULL,
	`deviceId` text NOT NULL,
	`purpose` text NOT NULL,
	`expiresAt` integer NOT NULL,
	`usedAt` integer,
	`createdById` integer,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`deviceId`) REFERENCES `sms_devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sms_pairings_codeHash_unique` ON `sms_pairings` (`codeHash`);--> statement-breakpoint
CREATE TABLE `sms_providers` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`config` text NOT NULL,
	`secretsEnc` text,
	`priority` integer DEFAULT 100 NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`source` text DEFAULT 'db' NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`nickname` text,
	`searchText` text DEFAULT '' NOT NULL,
	`email` text NOT NULL,
	`avatar` text,
	`phone` text,
	`peopleNumber` text,
	`photoOptOut` integer DEFAULT false NOT NULL,
	`tagOptOut` integer DEFAULT false NOT NULL,
	`locale` text,
	`accepted_terms_at` integer,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	`password` text,
	`emailVerifiedAt` integer,
	`lastLoginAt` integer,
	`sessionVersion` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE INDEX `users_people_number_idx` ON `users` (`peopleNumber`);