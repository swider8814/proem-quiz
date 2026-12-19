CREATE TABLE `summary_views` (
	`year` integer NOT NULL,
	`user_id` text NOT NULL,
	`seen_at` integer,
	`hidden_at` integer,
	PRIMARY KEY(`year`, `user_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
