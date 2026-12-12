CREATE TABLE `shift_assignment_notes` (
	`assignment_id` text NOT NULL,
	`user_id` integer NOT NULL,
	`note` text NOT NULL,
	FOREIGN KEY (`assignment_id`) REFERENCES `shift_assignments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shift_assignment_note_holder_unique` ON `shift_assignment_notes` (`assignment_id`,`user_id`);