CREATE TABLE `shift_assignment_notes` (
	`assignmentId` text NOT NULL,
	`userId` integer NOT NULL,
	`note` text NOT NULL,
	FOREIGN KEY (`assignmentId`) REFERENCES `shift_assignments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shift_assignment_note_holder_unique` ON `shift_assignment_notes` (`assignmentId`,`userId`);