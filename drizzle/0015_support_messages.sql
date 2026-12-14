CREATE TABLE `support_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ticket_id` integer NOT NULL,
	`author_id` text,
	`role` text NOT NULL,
	`body` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`ticket_id`) REFERENCES `support_tickets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `support_messages_ticket_idx` ON `support_messages` (`ticket_id`);--> statement-breakpoint
-- Dotychczasowa jedna odpowiedź admina staje się pierwszą wiadomością w rozmowie (kolumna admin_reply zostaje).
INSERT INTO `support_messages` (`ticket_id`, `author_id`, `role`, `body`, `created_at`) SELECT t.`id`, (SELECT e.`actor_id` FROM `support_ticket_events` e WHERE e.`ticket_id` = t.`id` AND e.`action` = 'reply' ORDER BY e.`id` DESC LIMIT 1), 'admin', t.`admin_reply`, COALESCE((SELECT e.`created_at` FROM `support_ticket_events` e WHERE e.`ticket_id` = t.`id` AND e.`action` = 'reply' ORDER BY e.`id` DESC LIMIT 1), t.`updated_at`) FROM `support_tickets` t WHERE t.`admin_reply` IS NOT NULL AND trim(t.`admin_reply`) <> '';
