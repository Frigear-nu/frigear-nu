DROP INDEX `users_people_number_idx`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `peopleNumber`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `photoOptOut`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `tagOptOut`;