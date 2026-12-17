// Nazwy wbudowanych motywów (#266): tłumaczenie w panelu i migracja 0017 skracająca domyślne nazwy.
//   npx tsx tests/theme-label.test.ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { compareThemeLabels, themeLabel } from '../src/lib/theme-label.ts';
import { finish, ok } from './_helpers.mjs';

// ── themeLabel ──
const table: [string, string, string, string][] = [
	['theme_proem', 'Plakatowy', 'Poster', 'Плакатний'],
	['theme_proem_vivid', 'Kolorowy', 'Vivid', 'Яскравий'],
	['theme_proem_calm', 'Jasny', 'Light', 'Світлий'],
	['theme_proem_christmas', 'Święta Bożego Narodzenia', 'Christmas', 'Різдво']
];
for (const [id, pl, en, uk] of table) {
	const t = { id, name: pl };
	ok(themeLabel(t, 'pl') === pl && themeLabel(t, 'en') === en && themeLabel(t, 'uk') === uk, `${id}: PL/EN/UK z tabeli`);
	ok(themeLabel(t, 'xx') === pl, `${id}: nieznany język → polska nazwa`);
	const renamed = { id, name: 'Obóz zimowy 2026' };
	ok(['pl', 'en', 'uk'].every((l) => themeLabel(renamed, l) === renamed.name), `${id} przemianowany: nazwa z bazy`);
}
ok(themeLabel({ id: 'theme_proem', name: 'Proem – plakatowy' }, 'en') === 'Proem – plakatowy', 'stara nazwa z seedów (przed migracją) bez tłumaczenia');
ok(themeLabel({ id: 'thm_abc123', name: 'Kolorowy' }, 'en') === 'Kolorowy', 'motyw własny o nazwie jak wbudowany: nazwa z bazy');
ok(themeLabel({ id: 'thm_abc123', name: 'Fundacja – lato' }, 'uk') === 'Fundacja – lato', 'motyw własny: nazwa z bazy');
ok(themeLabel({ id: 'constructor', name: 'X' }, 'en') === 'X', 'id spoza listy (także nazwy z prototypu obiektu): nazwa z bazy');
{
	const list = [{ id: 'theme_proem_christmas', name: 'Święta Bożego Narodzenia' }, { id: 'theme_proem', name: 'Plakatowy' }, { id: 'theme_proem_calm', name: 'Jasny' }];
	const en = [...list].sort(compareThemeLabels('en')).map((t) => themeLabel(t, 'en'));
	ok(en.join(',') === 'Christmas,Light,Poster', `sortowanie po nazwie w języku panelu (${en.join(',')})`);
}

// ── Migracja 0017 ──
{
	const src = path.resolve('drizzle');
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pq-theme-names-'));
	const folder = path.join(tmp, 'drizzle');
	fs.cpSync(src, folder, { recursive: true });
	const journalPath = path.join(folder, 'meta', '_journal.json');
	const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
	const idx = journal.entries.findIndex((e: { tag: string }) => e.tag === '0017_builtin_theme_names');
	ok(idx >= 0, 'migracja 0017 jest w dzienniku Drizzle');
	// Stan sprzed migracji: wszystkie wcześniejsze migracje.
	fs.writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, idx) }));
	const sqlite = new Database(path.join(tmp, 'quiz.db'));
	const db = drizzle(sqlite);
	migrate(db, { migrationsFolder: folder });
	const names = () => Object.fromEntries((sqlite.prepare('SELECT id, name FROM themes').all() as { id: string; name: string }[]).map((r) => [r.id, r.name]));
	const before = names();
	ok(before.theme_proem === 'Proem – plakatowy' && before.theme_proem_vivid === 'Proem – kolorowy' && before.theme_proem_calm === 'Proem – jasny', 'przed migracją: nazwy z seedów');
	// Admin przemianował jeden z wbudowanych motywów.
	sqlite.prepare("UPDATE themes SET name = 'Nasz jasny motyw' WHERE id = 'theme_proem_calm'").run();
	const rowBefore = sqlite.prepare("SELECT * FROM themes WHERE id = 'theme_proem'").get() as Record<string, unknown>;
	fs.writeFileSync(journalPath, JSON.stringify(journal));
	migrate(db, { migrationsFolder: folder });
	const after = names();
	ok(after.theme_proem === 'Plakatowy' && after.theme_proem_vivid === 'Kolorowy', `domyślne nazwy skrócone (${after.theme_proem}, ${after.theme_proem_vivid})`);
	ok(after.theme_proem_calm === 'Nasz jasny motyw', `przemianowany motyw nietknięty (${after.theme_proem_calm})`);
	ok(after.theme_proem_christmas === 'Święta Bożego Narodzenia', 'motyw świąteczny bez zmian');
	const rowAfter = sqlite.prepare("SELECT * FROM themes WHERE id = 'theme_proem'").get() as Record<string, unknown>;
	ok(JSON.stringify({ ...rowBefore, name: null }) === JSON.stringify({ ...rowAfter, name: null }), 'pozostałe kolumny (slug, kolory…) bez zmian');
	sqlite.close();
	fs.rmSync(tmp, { recursive: true, force: true });
}

process.exit(finish() ? 1 : 0);
