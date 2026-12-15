ALTER TABLE `form_submissions` ADD `assembly_year` integer;--> statement-breakpoint
CREATE INDEX `form_submission_assembly_year_idx` ON `form_submissions` (`assembly_year`);
