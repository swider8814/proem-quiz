-- Krótsze nazwy wbudowanych motywów (bez „Proem”). Tylko gdy nazwa jest nadal domyślna z seedów –
-- nazw zmienionych przez admina nie ruszamy. Tłumaczenie na EN/UK robi panel (src/lib/theme-label.ts).
UPDATE `themes` SET `name` = 'Plakatowy' WHERE `id` = 'theme_proem' AND `name` = 'Proem – plakatowy';--> statement-breakpoint
UPDATE `themes` SET `name` = 'Kolorowy' WHERE `id` = 'theme_proem_vivid' AND `name` = 'Proem – kolorowy';--> statement-breakpoint
UPDATE `themes` SET `name` = 'Jasny' WHERE `id` = 'theme_proem_calm' AND `name` = 'Proem – jasny';
