ALTER TABLE `users` ADD `support_mail` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Domyślny odbiorca maili o zgłoszeniach: daniel@proem.pl, jeśli jest administratorem.
UPDATE `users` SET `support_mail` = 1 WHERE lower(`email`) = 'daniel@proem.pl' AND `role` = 'admin';
