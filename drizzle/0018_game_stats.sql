CREATE TABLE `game_stats` (
	`id` text PRIMARY KEY NOT NULL,
	`host_id` text,
	`quiz_id` text,
	`owner_id` text,
	`quiz_title` text NOT NULL,
	`locale` text,
	`theme_id` text,
	`theme_slug` text,
	`started_at` integer NOT NULL,
	`ended_at` integer NOT NULL,
	`player_count` integer NOT NULL,
	`team_mode` integer DEFAULT false NOT NULL,
	`question_count` integer NOT NULL,
	`question_types` text NOT NULL,
	`answer_count` integer NOT NULL,
	`correct_count` integer NOT NULL,
	`wrong_count` integer NOT NULL,
	`avg_answer_ms` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `game_stats_ended_idx` ON `game_stats` (`ended_at`);--> statement-breakpoint
CREATE INDEX `game_stats_owner_idx` ON `game_stats` (`owner_id`,`ended_at`);--> statement-breakpoint
CREATE TABLE `quiz_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`quiz_id` text NOT NULL,
	`user_id` text,
	`type` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `quiz_events_quiz_idx` ON `quiz_events` (`quiz_id`,`type`);--> statement-breakpoint
CREATE INDEX `quiz_events_created_idx` ON `quiz_events` (`created_at`);
