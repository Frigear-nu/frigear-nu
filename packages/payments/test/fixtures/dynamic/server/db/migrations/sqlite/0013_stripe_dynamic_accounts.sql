CREATE TABLE `stripe_customers` (
	`account_id` text NOT NULL,
	`user_id` integer NOT NULL,
	`customer_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`account_id`, `user_id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stripe_customers_account_customer_idx` ON `stripe_customers` (`account_id`,`customer_id`);--> statement-breakpoint
ALTER TABLE `payments` ADD `account_id` text;