// Zrzut ekranu w zgłoszeniu (#227): upload poprawny i odrzucony (zły typ, za duży), dostęp do pliku, usunięcie.
//   node tests/run-e2e.mjs support-shot.test.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const srv = await startServer({ MAIL_TEST_OUTBOX: '1' });
const URL_NEW = '/panel/support/new';

/** Mały obraz w danym formacie (ffmpeg). */
function makeImage(ext) {
	const f = path.join(os.tmpdir(), `pq-shot-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`);
	execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=#3366cc:s=320x200', '-frames:v', '1', f]);
	const data = fs.readFileSync(f);
	fs.rmSync(f);
	return data;
}

/** Wysłanie formularza jak przeglądarka (multipart) – z plikiem albo bez. */
async function sendTicket(b, title, file) {
	const fd = new FormData();
	for (const [k, v] of Object.entries({ kind: 'bug', title, body: `Opis: ${title}.`, pin: '', quiz: '', tech: '' })) fd.append(k, v);
	if (file) fd.append('screenshot', new Blob([file.data], { type: file.type ?? 'application/octet-stream' }), file.name);
	else fd.append('screenshot', new Blob([]), ''); // pusty <input type="file">
	return b.req(URL_NEW, { method: 'POST', body: fd });
}
const ticketIdFrom = (html) => Number(html.match(/#(\d+)/)?.[1] ?? NaN);
const mediaFiles = () => (fs.existsSync(path.join(srv.dataDir, 'media')) ? fs.readdirSync(path.join(srv.dataDir, 'media')) : []);

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-zrzuty@example.test');
	const author = await makeAuthor(srv, admin, 'autorka.zrzuty@example.test');
	const other = await makeAuthor(srv, admin, 'inny.autor@example.test');

	// ── Formularz ma pole pliku i wysyła multipart ──────────────────────────
	const formHtml = (await author.req(URL_NEW)).text;
	ok(/enctype="multipart\/form-data"/.test(formHtml) && /<input[^>]*name="screenshot"[^>]*type="file"/.test(formHtml), 'formularz: pole „Zrzut ekranu” (multipart)');

	// ── Odrzucone pliki ─────────────────────────────────────────────────────
	const before = mediaFiles().length;
	const bad = await sendTicket(author, 'Zły typ', { data: Buffer.from('to nie jest obraz, tylko tekst udający PNG'), name: 'zrzut.png', type: 'image/png' });
	ok(bad.status === 400 && bad.text.includes('Dodaj obraz PNG, JPG albo WebP.'), `zły typ (po zawartości, nie po nazwie) → 400 z błędem pod polem (${bad.status})`);
	const gif = await sendTicket(author, 'GIF', { data: makeImage('gif'), name: 'animacja.gif', type: 'image/gif' });
	ok(gif.status === 400 && gif.text.includes('Dodaj obraz PNG, JPG albo WebP.'), 'GIF (obraz, ale spoza listy) → 400');
	const big = Buffer.concat([makeImage('png'), Buffer.alloc(5 * 1024 * 1024)]);
	const tooBig = await sendTicket(author, 'Za duży', { data: big, name: 'duzy.png', type: 'image/png' });
	ok(tooBig.status === 400 && tooBig.text.includes('Plik jest za duży. Limit to 5 MB.'), 'ponad 5 MB → 400');
	const huge = await sendTicket(author, 'Bardzo duży', { data: Buffer.concat([makeImage('png'), Buffer.alloc(6 * 1024 * 1024)]), name: 'ogromny.png', type: 'image/png' });
	ok(huge.status === 413 && huge.text.includes('Plik jest za duży. Limit to 5 MB.'), 'żądanie ponad limit (6 MB) → 413 przed odczytem formularza');
	ok(mediaFiles().length === before, 'odrzucone pliki nie zostają na dysku');
	ok(!/Zły typ|Za duży|GIF/.test((await admin.req('/panel/support?status=all')).text), 'odrzucone zgłoszenia nie powstały');

	// ── Bez zrzutu i ze zrzutem ─────────────────────────────────────────────
	const plain = await sendTicket(author, 'Bez zrzutu');
	ok(plain.status === 200, 'zgłoszenie bez zrzutu (puste pole pliku) → zapisane');
	const plainId = ticketIdFrom(plain.text);
	for (const [ext, type] of [['png', 'image/png'], ['jpg', 'image/jpeg'], ['webp', 'image/webp']]) {
		const r = await sendTicket(author, `Ze zrzutem ${ext}`, { data: makeImage(ext), name: `zrzut.${ext}`, type });
		ok(r.status === 200, `zgłoszenie ze zrzutem ${ext.toUpperCase()} → zapisane`);
	}
	const list = (await admin.req('/panel/support?status=all')).text;
	ok((list.match(/ze zrzutem/g) ?? []).length === 3, 'lista admina: znacznik „ze zrzutem” przy trzech zgłoszeniach');

	const shotId = plainId + 1;
	// Mail do admina wspomina o zrzucie (plik zostaje w panelu).
	const ob = path.join(srv.dataDir, 'outbox.jsonl');
	let shotMail;
	for (let i = 0; i < 40 && !shotMail; i++) {
		shotMail = fs.existsSync(ob) ? fs.readFileSync(ob, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).find((m) => m.subject.startsWith(`Zgłoszenie #${shotId}:`)) : undefined;
		if (!shotMail) await new Promise((r) => setTimeout(r, 50));
	}
	ok(shotMail?.text.includes('Zrzut ekranu: tak') && !shotMail.html.includes('/media/'), 'mail do admina: „Zrzut ekranu: tak”, bez załączania pliku');
	const view = (await admin.req(`/panel/support/${shotId}`)).text;
	const src = view.match(/<img[^>]*src="(\/media\/med_[A-Za-z0-9_-]+)"/)?.[1];
	ok(!!src && view.includes('Powiększ zrzut ekranu') && view.includes('Otwórz w nowej karcie'), 'widok admina: miniatura z powiększeniem i „Otwórz w nowej karcie”');
	ok(!(await admin.req(`/panel/support/${plainId}`)).text.includes('/media/med_'), 'widok bez zrzutu: brak miniatury');

	// ── Dostęp do pliku ─────────────────────────────────────────────────────
	const asAdmin = await admin.req(src, { raw: true });
	ok(asAdmin.status === 200 && asAdmin.headers.get('content-type') === 'image/png' && /^private/.test(asAdmin.headers.get('cache-control') ?? ''), 'admin: zrzut 200, image/png, Cache-Control: private');
	ok((await author.req(src, { raw: true })).status === 200, 'autor zgłoszenia: 200');
	const st = (await other.req(src, { raw: true })).status;
	ok(st === 403 || st === 404, `inny autor: brak dostępu (${st})`);
	const anon = await fetch(srv.base + src, { redirect: 'manual' });
	ok(anon.status === 403 || anon.status === 404 || anon.status === 303, `bez logowania: brak dostępu (${anon.status})`);

	// ── Limit zgłoszeń sprawdzany PRZED konwersją zrzutu (uwaga Codexa P1 do #243) ──
	const busy = await makeAuthor(srv, admin, 'limit.zrzuty@example.test');
	for (let i = 0; i < 10; i++) await sendTicket(busy, `Limit ${i}`);
	const filesBefore = mediaFiles().length;
	const overLimit = await sendTicket(busy, 'Ponad limit ze zrzutem', { data: makeImage('png'), name: 'zrzut.png', type: 'image/png' });
	ok(overLimit.status === 429 && overLimit.text.includes('Za dużo zgłoszeń'), `po wyczerpaniu limitu: zrzut → 429 (${overLimit.status})`);
	ok(mediaFiles().length === filesBefore, 'po wyczerpaniu limitu plik nie został przetworzony ani zapisany');

	// Zrzutu nie da się podpiąć cudzego: id pliku innej osoby w formularzu nie istnieje jako pole, a createTicket sprawdza właściciela (support.test.ts).

	// ── Usunięcie zgłoszenia usuwa zrzut ────────────────────────────────────
	const mediaId = src.split('/').pop();
	ok(mediaFiles().some((f) => f.startsWith(mediaId)), 'plik zrzutu jest na dysku');
	const del = await admin.req(`/panel/support/${shotId}?/delete`, { method: 'POST', form: {} });
	ok(del.status === 303 || del.status === 200, `usunięcie zgłoszenia (${del.status})`);
	ok((await admin.req(src, { raw: true })).status === 404, 'po usunięciu: zrzut 404');
	let gone = false;
	for (let i = 0; i < 40 && !gone; i++) {
		gone = !mediaFiles().some((f) => f.startsWith(mediaId));
		if (!gone) await new Promise((r) => setTimeout(r, 50));
	}
	ok(gone, 'po usunięciu: plik (i miniatura) zniknęły z dysku');
	ok((await admin.req(`/panel/support/${shotId + 1}`)).text.includes('/media/med_'), 'inne zgłoszenia zachowały swoje zrzuty');
} finally {
	srv.stop();
}
// Kod wyjścia ≠ 0 przy błędach – inaczej run-e2e uznaje plik za udany mimo ✘.
process.exit(finish() ? 1 : 0);
