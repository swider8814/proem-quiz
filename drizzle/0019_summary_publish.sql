CREATE TABLE `summary_snapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`year` integer NOT NULL,
	`user_id` text,
	`data_version` integer NOT NULL,
	`edition` integer NOT NULL,
	`data` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `summary_snapshots_year_idx` ON `summary_snapshots` (`year`,`user_id`);--> statement-breakpoint
CREATE TABLE `summary_mails` (
	`year` integer NOT NULL,
	`user_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`sent_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`year`, `user_id`)
);
