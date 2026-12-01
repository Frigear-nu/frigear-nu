CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_type` text NOT NULL,
	`owner_id` text,
	`name` text NOT NULL,
	`search_text` text DEFAULT '' NOT NULL,
	`description` text,
	`slug` text,
	`public` integer DEFAULT false NOT NULL,
	`image` text,
	`contact_email` text,
	`form_ref` text,
	`starts_at` integer,
	`ends_at` integer,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);--> statement-breakpoint
CREATE INDEX `project_owner_idx` ON `projects` (`owner_type`,`owner_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `project_slug_unique` ON `projects` (`slug`);--> statement-breakpoint
CREATE TABLE `project_members` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`user_id` integer NOT NULL,
	`role` text NOT NULL,
	`added_by` integer,
	`show_publicly` integer DEFAULT false NOT NULL,
	`show_publicly_set_by` integer,
	`show_publicly_set_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX `project_member_unique` ON `project_members` (`project_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `project_member_user_idx` ON `project_members` (`user_id`);--> statement-breakpoint
CREATE TABLE `project_teams` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`team_id` text NOT NULL,
	`note` text,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX `project_team_unique` ON `project_teams` (`project_id`,`team_id`);--> statement-breakpoint
CREATE INDEX `project_team_team_idx` ON `project_teams` (`team_id`);--> statement-breakpoint
-- Teams of the former `project` kind become projects. A project team that other records still point at (shifts,
-- crew, mapping rules for it, records it owns) stays a team, so nothing is orphaned; staff move those by hand.
CREATE TABLE `_teams_project_moves` (
	`team_id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL
);--> statement-breakpoint
INSERT INTO `_teams_project_moves` (`team_id`, `project_id`)
SELECT t.`id`, 'prj_' || substr(t.`id`, 5) FROM `teams` t
WHERE t.`kind` = 'project'
  AND NOT EXISTS (SELECT 1 FROM `shifts` WHERE `team_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `shift_roles` WHERE `team_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `shift_stations` WHERE `team_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `shift_perks` WHERE `team_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `shift_broadcasts` WHERE `team_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `shift_digest_items` WHERE `team_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `crew_invites` WHERE `team_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `crew_settings` WHERE `default_team_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `team_role_mappings` WHERE `team_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `teams` WHERE `owner_type` = 'team' AND `owner_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `team_role_mappings` WHERE `owner_type` = 'team' AND `owner_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `help_categories` WHERE `owner_type` = 'team' AND `owner_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `inbox_mailboxes` WHERE `owner_type` = 'team' AND `owner_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `push_devices` WHERE `owner_type` = 'team' AND `owner_id` = t.`id`);--> statement-breakpoint
-- Images are not carried over: blobs cannot be moved in SQL, so a migrated project's image is uploaded again.
INSERT INTO `projects` (`id`, `owner_type`, `owner_id`, `name`, `search_text`, `description`, `slug`, `public`, `contact_email`, `form_ref`, `starts_at`, `ends_at`, `sort`, `created_at`, `updated_at`)
SELECT m.`project_id`, t.`owner_type`, t.`owner_id`, t.`name`, t.`search_text`, t.`description`, t.`slug`, t.`public`, t.`contact_email`, t.`form_ref`, t.`starts_at`, t.`ends_at`, t.`sort`, t.`created_at`, t.`updated_at`
FROM `teams` t JOIN `_teams_project_moves` m ON m.`team_id` = t.`id`;--> statement-breakpoint
-- Their members become project leads (the `lead` role) and members; a membership that did not grant (pending,
-- inactive) is not carried over.
INSERT INTO `project_members` (`id`, `project_id`, `user_id`, `role`, `added_by`, `show_publicly`, `show_publicly_set_by`, `show_publicly_set_at`, `created_at`, `updated_at`)
SELECT 'prm_' || substr(tm.`id`, 5), m.`project_id`, tm.`user_id`, CASE WHEN tm.`role` = 'lead' THEN 'lead' ELSE 'member' END, tm.`added_by`, tm.`show_publicly`, tm.`show_publicly_set_by`, tm.`show_publicly_set_at`, tm.`created_at`, tm.`updated_at`
FROM `team_members` tm JOIN `_teams_project_moves` m ON m.`team_id` = tm.`team_id`
WHERE tm.`status` IS NULL OR tm.`status` = 'active';--> statement-breakpoint
-- The teams working on them. A link whose working side is itself a moved project has no meaning any more.
INSERT INTO `project_teams` (`id`, `project_id`, `team_id`, `note`, `sort`, `created_at`, `updated_at`)
SELECT 'ptm_' || substr(c.`id`, 5), m.`project_id`, c.`team_id`, c.`note`, c.`sort`, c.`created_at`, c.`updated_at`
FROM `team_contributions` c JOIN `_teams_project_moves` m ON m.`team_id` = c.`project_team_id`
WHERE c.`team_id` NOT IN (SELECT `team_id` FROM `_teams_project_moves`);--> statement-breakpoint
DROP TABLE `team_contributions`;--> statement-breakpoint
UPDATE `teams` SET `parent_id` = NULL WHERE `parent_id` IN (SELECT `team_id` FROM `_teams_project_moves`);--> statement-breakpoint
DELETE FROM `team_members` WHERE `team_id` IN (SELECT `team_id` FROM `_teams_project_moves`);--> statement-breakpoint
DELETE FROM `teams` WHERE `id` IN (SELECT `team_id` FROM `_teams_project_moves`);--> statement-breakpoint
-- The shipped `project` ladder is gone; its stored row stays only while a team of that kind is left.
DELETE FROM `team_role_ladders` WHERE `kind` = 'project' AND NOT EXISTS (SELECT 1 FROM `teams` WHERE `kind` = 'project');--> statement-breakpoint
DROP TABLE `_teams_project_moves`;