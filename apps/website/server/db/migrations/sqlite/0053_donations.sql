CREATE TABLE `donations` (
	`id` text PRIMARY KEY NOT NULL,
	`recipient_name` text NOT NULL,
	`recipient_url` text,
	`recipient_logo_url` text,
	`amount_ore` integer NOT NULL,
	`donated_on` text NOT NULL,
	`operation_id` text,
	`note` text,
	`public` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `donations_date_idx` ON `donations` (`donated_on`,`id`);--> statement-breakpoint
CREATE INDEX `donations_public_date_idx` ON `donations` (`public`,`donated_on`,`id`);