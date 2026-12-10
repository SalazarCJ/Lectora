ALTER TABLE `books` ADD `missing_since` integer;--> statement-breakpoint
ALTER TABLE `books` ADD `is_hidden` integer DEFAULT false NOT NULL;