CREATE TABLE `bookmarks` (
	`id` text PRIMARY KEY NOT NULL,
	`book_id` text NOT NULL,
	`page` integer,
	`epub_cfi` text,
	`label` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `bookmarks_book_idx` ON `bookmarks` (`book_id`);--> statement-breakpoint
CREATE TABLE `books` (
	`id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`root_id` text,
	`file_uri` text NOT NULL,
	`relative_path` text NOT NULL,
	`file_name` text NOT NULL,
	`format` text NOT NULL,
	`file_size` integer NOT NULL,
	`file_modified_at` integer,
	`local_cache_path` text,
	`title` text NOT NULL,
	`author` text,
	`language` text,
	`description` text,
	`total_pages` integer,
	`cover_path` text,
	`cover_kind` text DEFAULT 'pending' NOT NULL,
	`status` text DEFAULT 'unread' NOT NULL,
	`is_favorite` integer DEFAULT false NOT NULL,
	`is_missing` integer DEFAULT false NOT NULL,
	`cloud_backup` text DEFAULT 'none' NOT NULL,
	`storage_path` text,
	`added_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`root_id`) REFERENCES `library_roots`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `books_fingerprint_idx` ON `books` (`fingerprint`);--> statement-breakpoint
CREATE INDEX `books_file_uri_idx` ON `books` (`file_uri`);--> statement-breakpoint
CREATE INDEX `books_status_idx` ON `books` (`status`);--> statement-breakpoint
CREATE TABLE `highlights` (
	`id` text PRIMARY KEY NOT NULL,
	`book_id` text NOT NULL,
	`epub_cfi_range` text,
	`page` integer,
	`text` text,
	`color` text DEFAULT 'yellow' NOT NULL,
	`note` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `highlights_book_idx` ON `highlights` (`book_id`);--> statement-breakpoint
CREATE TABLE `library_roots` (
	`id` text PRIMARY KEY NOT NULL,
	`uri` text NOT NULL,
	`label` text NOT NULL,
	`last_scan_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `library_roots_uri_unique` ON `library_roots` (`uri`);--> statement-breakpoint
CREATE TABLE `reading_progress` (
	`book_id` text PRIMARY KEY NOT NULL,
	`current_page` integer DEFAULT 0 NOT NULL,
	`total_pages` integer,
	`percentage` real DEFAULT 0 NOT NULL,
	`epub_cfi` text,
	`chapter_href` text,
	`last_read_at` integer,
	`device_id` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`deleted_at` integer,
	`dirty` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `reading_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`book_id` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`start_page` integer,
	`end_page` integer,
	`pages_read` integer DEFAULT 0 NOT NULL,
	`device_id` text,
	`dirty` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_started_idx` ON `reading_sessions` (`started_at`);--> statement-breakpoint
CREATE TABLE `sync_state` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
