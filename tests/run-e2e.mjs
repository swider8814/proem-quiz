// Testy e2e (HTTP i bezpieczeństwo) – każdy startuje osobny proces serwera, wymagają `npm run build`.
// Lista jest jawna: nowy test e2e = nowy wpis tutaj. Wszystkie pozostałe tests/*.test.{mjs,ts}
// uruchamia automatycznie tests/run-unit.mjs.
//   node tests/run-e2e.mjs [plik…]   np. node tests/run-e2e.mjs panel.test.mjs
import { isMain, pick, runFiles } from './_runner.mjs';

export const E2E_TESTS = [
	'e2e-auth.test.mjs',
	'http-security.test.mjs',
	'panel.test.mjs',
	'i18n.test.mjs',
	'backup.test.mjs',
	'version.test.mjs',
	'users-delete.test.mjs',
	'revisions.test.mjs',
	'support-form.test.mjs',
	'support-admin.test.mjs',
	'support-shot.test.mjs',
	'support-mine.test.mjs',
	'support-notify.test.mjs',
	'tours.test.mjs',
	'access-settings.test.mjs',
	'access-form.test.mjs',
	'access-review.test.mjs',
	'analytics-embed.test.mjs',
	'summary.test.mjs',
	'summary-stories.test.mjs',
	'summary-author.test.mjs',
	'summary-banner.test.mjs'
];

if (isMain(import.meta.url)) {
	process.exit(runFiles(pick(E2E_TESTS, process.argv.slice(2)), 'Testy e2e'));
}
