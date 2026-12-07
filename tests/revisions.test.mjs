// Szkice (autozapis) i historia wersji quizu: zapis niekompletnych pytań, blokada startu gry,
// łączenie autozapisów, wersja „sprzed historii”, przywracanie i uprawnienia.
//   node tests/revisions.test.mjs   (wymaga npm run build)
import Database from 'better-sqlite3';
import path from 'node:path';
import { finish, makeAdmin, makeAuthor, makeMp3, ok, startServer, upload } from './_helpers.mjs';

const srv = await startServer();
const json = { 'content-type': 'application/json', accept: 'application/json' };
const settings = { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true };
const tf = (prompt) => ({ type: 'truefalse', prompt, promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'truefalse', correct: true } });
const body = (title, questions, expectedVersion) => JSON.stringify({ title, description: null, themeId: null, locale: 'pl', settings, questions, ...(expectedVersion ? { expectedVersion } : {}) });

try {
	const { browser: admin } = await makeAdmin(srv, 'admin@proem.pl');
	const author = await makeAuthor(srv, admin, 'autor@proem.pl');
	const stranger = await makeAuthor(srv, admin, 'obcy@proem.pl');
	const c = await author.req('/panel?/create', { method: 'POST', form: { title: 'Historia' } });
	const id = c.loc.split('/').pop();
	const put = (who, b) => who.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: b, headers: json }).then((r) => ({ status: r.status, out: JSON.parse(r.text) }));
	const revs = async (who = author) => {
		const r = await who.req(`/panel/api/quizzes/${id}/revisions`, { headers: json });
		return r.status === 200 ? JSON.parse(r.text).revisions : r.status;
	};

	// ── Szkice: niekompletne pytania wolno zapisać ──
	const draft = {
		type: 'choice', prompt: '', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1,
		data: { type: 'choice', answers: ['', ''], correct: [] }
	};
	const audioDraft = {
		type: 'audio', prompt: 'Jaka to melodia?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1,
		data: { type: 'audio', answers: ['', ''], correct: [], audioMediaId: '', startMs: 0, endMs: 10000, loop: false, revealEndMs: null }
	};
	const textDraft = { type: 'text', prompt: 'Stolica?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'text', accepted: [''], typoTolerance: 1 } };
	const s1 = await put(author, body('Historia', [draft, audioDraft, textDraft]));
	ok(s1.status === 200, `szkic: puste pytanie, audio bez pliku, tekst bez odpowiedzi – zapisane (${JSON.stringify(s1.out).slice(0, 120)})`);
	const start1 = await author.req(`/panel/quizzes/${id}/host?/start`, { method: 'POST', form: {} });
	ok(start1.status === 400 && /nie jest gotowy do gry – pytanie 1: wpisz treść pytania/.test(start1.text), 'start gry z niekompletnym pytaniem zatrzymany z numerem pytania');
	// Limity nadal obowiązują przy zapisie (budowa danych, nie kompletność).
	const tooLong = await put(author, body('Historia', [{ ...tf('x'.repeat(201)) }]));
	ok(tooLong.status === 400, 'szkic: limit długości treści nadal sprawdzany');
	const badType = await put(author, body('Historia', [{ ...tf('A'), data: { type: 'choice', answers: ['a', 'b'], correct: [5] } }]));
	ok(badType.status === 400, 'szkic: niespójne dane pytania odrzucone');

	// Audio: plik jest, ale fragment za krótki → zapis bez wycinania; start gry pokazuje brak.
	const mp3 = JSON.parse((await upload(author, makeMp3(6), 'melodia.mp3')).text);
	const shortClip = { ...audioDraft, data: { ...audioDraft.data, answers: ['A', 'B'], correct: [0], audioMediaId: mp3.id, startMs: 0, endMs: 500 } };
	// Kolejne zapisy jak z edytora: z wersją, od której wyszły (łączą się w jedną pozycję historii).
	const s2 = await put(author, body('Historia', [tf('Pierwsze'), shortClip], s1.out.version));
	ok(s2.status === 200, 'szkic: fragment audio poza zakresem zapisany bez wycinania');
	const start2 = await author.req(`/panel/quizzes/${id}/host?/start`, { method: 'POST', form: {} });
	ok(start2.status === 400 && /pytanie 2/.test(start2.text), 'start gry: pytanie audio bez fragmentu zatrzymuje start');
	const okClip = { ...shortClip, data: { ...shortClip.data, endMs: 4000 } };
	const s3 = await put(author, body('Historia', [tf('Pierwsze'), okClip], s2.out.version));
	const start3 = await author.req(`/panel/quizzes/${id}/host?/start`, { method: 'POST', form: {} });
	ok(s3.status === 200 && start3.status === 200 && /"pin"|pin/.test(start3.text), 'kompletny quiz: gra startuje');

	// ── Historia: wersja sprzed historii + łączenie autozapisów jednej osoby ──
	let list = await revs();
	ok(Array.isArray(list) && list.length === 2, `historia: wersja sprzed pierwszego zapisu + jedna połączona wersja autora (${Array.isArray(list) ? list.length : list})`);
	ok(list[1].userName === null && list[1].questionCount === 0, 'najstarsza pozycja to stan sprzed zapisów (pusty quiz)');
	ok(list[0].userName === 'autor' && list[0].questionCount === 2 && list[0].prompts[0] === 'Pierwsze', 'bieżąca wersja: autor, 2 pytania');

	// Inna osoba (admin) zapisuje → nowa pozycja.
	const adminSave = await put(admin, body('Historia (admin)', [tf('Od admina')]));
	list = await revs();
	ok(adminSave.status === 200 && list.length === 3 && list[0].userName !== 'autor' && list[0].title === 'Historia (admin)', 'zapis innej osoby tworzy nową pozycję historii');

	// Po upływie okna łączenia ta sama osoba dostaje nową pozycję (cofamy czas w bazie).
	const db = new Database(path.join(srv.dataDir, 'quiz.db'));
	db.prepare('UPDATE quiz_revisions SET created_at = created_at - 3600000 WHERE quiz_id = ?').run(id);
	await put(admin, body('Historia (admin 2)', [tf('Od admina'), tf('Drugie')]));
	list = await revs();
	ok(list.length === 4, 'ta sama osoba po kilku minutach → nowa pozycja historii');

	// ── Przywracanie ──
	const autorRev = list.find((r) => r.userName === 'autor');
	const restore = await author.req(`/panel/api/quizzes/${id}/revisions`, { method: 'POST', body: JSON.stringify({ id: autorRev.id }), headers: json });
	ok(restore.status === 200, 'przywrócenie wersji autora');
	const editor = await author.req(`/panel/quizzes/${id}`);
	ok(/Pierwsze/.test(editor.text) && !/Od admina/.test(editor.text), 'po przywróceniu quiz ma treść tamtej wersji');
	list = await revs();
	ok(list.length === 5 && list[0].restoredFrom === autorRev.updatedAt, 'przywrócenie to nowa pozycja historii (z informacją, skąd)');
	const start4 = await author.req(`/panel/quizzes/${id}/host?/start`, { method: 'POST', form: {} });
	ok(start4.status === 200, 'przywrócona wersja z audio gra od razu (fragment z historii)');
	// Stara karta po przywróceniu: konflikt wersji (nikt nie nadpisze po cichu).
	const stale = await put(author, body('Stara karta', [tf('x')], s3.out.version));
	ok(stale.status === 409, 'zapis ze starą wersją po przywróceniu → konflikt');

	// Ta sama treść ze starszą wersją (zapis „w tle” przy odświeżeniu dotarł po wczytaniu strony) – bez konfliktu.
	const now = await author.req(`/panel/quizzes/${id}`);
	const curVersion = Number(now.text.match(/version:(\d+)|"version":(\d+)/)?.slice(1).find(Boolean));
	const same1 = await put(author, body('Taka sama', [tf('Identyczne')]));
	const same2 = await put(author, body('Taka sama', [tf('Identyczne')], curVersion));
	ok(same1.status === 200 && same2.status === 200 && same2.out.version === same1.out.version, 'stara wersja, ale ta sama treść → bez konfliktu, bieżąca wersja');
	const diff = await put(author, body('Inna treść', [tf('Identyczne')], curVersion));
	ok(diff.status === 409, 'stara wersja i inna treść → konflikt');

	// Wersja „sprzed historii” to prawdziwy stan sprzed pierwszego zapisu – także tytuł (review Codexa).
	const c3 = await author.req('/panel?/create', { method: 'POST', form: { title: 'Stary tytuł' } });
	const id3 = c3.loc.split('/').pop();
	await author.req(`/panel/api/quizzes/${id3}`, { method: 'PUT', body: body('Nowy tytuł', [tf('Nowe pytanie')]), headers: json });
	const list3 = JSON.parse((await author.req(`/panel/api/quizzes/${id3}/revisions`, { headers: json })).text).revisions;
	ok(list3.length === 2 && list3[1].title === 'Stary tytuł' && list3[1].questionCount === 0 && list3[0].title === 'Nowy tytuł', `wersja sprzed historii: stary tytuł i stare pytania (${list3.map((r) => r.title).join(' / ')})`);

	// Ta sama osoba w dwóch kartach: zapis wymuszony po konflikcie nie dokleja się do pozycji pierwszej karty (review Codexa).
	{
		const c4 = await author.req('/panel?/create', { method: 'POST', form: { title: 'Dwie karty' } });
		const id4 = c4.loc.split('/').pop();
		const put4 = (b) => author.req(`/panel/api/quizzes/${id4}`, { method: 'PUT', body: b, headers: json }).then((r) => ({ status: r.status, out: JSON.parse(r.text) }));
		const tabA1 = await put4(body('Karta A', [tf('A')]));
		const tabA2 = await put4(body('Karta A2', [tf('A2')], tabA1.out.version)); // ta sama karta – dokleja
		const tabB = await put4(body('Karta B', [tf('B')], tabA1.out.version)); // druga karta, stara wersja
		const forced = await put4(body('Karta B', [tf('B')]));
		const l4 = JSON.parse((await author.req(`/panel/api/quizzes/${id4}/revisions`, { headers: json })).text).revisions;
		ok(tabA2.status === 200 && tabB.status === 409 && forced.status === 200, 'dwie karty: konflikt i zapis wymuszony');
		ok(l4.map((r) => r.title).join(' / ') === 'Karta B / Karta A2 / Dwie karty', `dwie karty: wymuszony zapis to osobna pozycja, zmiany karty A zostają w historii (${l4.map((r) => r.title).join(' / ')})`);
	}

	// Rozmiar siatki odsłaniania (#144): zapis tylko small/medium/large, wartość zostaje w pytaniu.
	{
		const c5 = await author.req('/panel?/create', { method: 'POST', form: { title: 'Siatka' } });
		const id5 = c5.loc.split('/').pop();
		const put5 = (grid) => author.req(`/panel/api/quizzes/${id5}`, { method: 'PUT', body: body('Siatka', [{ ...tf('Co to?'), data: { type: 'truefalse', correct: true, imageReveal: true, imageRevealGrid: grid } }]), headers: json });
		for (const bad of ['huge', '', 4, null, { small: true }]) ok((await put5(bad)).status === 400, `siatka: nieprawidłowa wartość ${JSON.stringify(bad)} odrzucona`);
		ok((await put5('small')).status === 200, 'siatka: small zapisana');
		const page5 = await author.req(`/panel/quizzes/${id5}`);
		ok(/imageRevealGrid"?:"small"/.test(page5.text), 'siatka: wybór wraca do edytora po odświeżeniu');
	}

	// ── Uprawnienia ──
	ok((await revs(stranger)) === 403, 'obcy nie widzi historii');
	const strangerRestore = await stranger.req(`/panel/api/quizzes/${id}/revisions`, { method: 'POST', body: JSON.stringify({ id: autorRev.id }), headers: json });
	ok(strangerRestore.status === 403, 'obcy nie przywróci wersji');
	const c2 = await stranger.req('/panel?/create', { method: 'POST', form: { title: 'Cudzy' } });
	const id2 = c2.loc.split('/').pop();
	const cross = await stranger.req(`/panel/api/quizzes/${id2}/revisions`, { method: 'POST', body: JSON.stringify({ id: autorRev.id }), headers: json });
	ok(cross.status === 404, 'wersji z innego quizu nie da się przywrócić do swojego');
	const noOrigin = await author.req(`/panel/api/quizzes/${id}/revisions`, { method: 'POST', body: JSON.stringify({ id: autorRev.id }), headers: { ...json, origin: 'https://evil.example' } });
	ok(noOrigin.status === 403, 'przywrócenie z obcej domeny odrzucone (CSRF)');

	// ── Obecność w edytorze ──
	const ping = (who, tab) => who.req(`/panel/api/quizzes/${id}/presence`, { method: 'POST', body: JSON.stringify({ tab }), headers: json }).then((r) => ({ status: r.status, out: r.status === 200 ? JSON.parse(r.text) : null }));
	await ping(author, 'tabAutor123');
	const p2 = await ping(admin, 'tabAdmin123');
	ok(p2.status === 200 && p2.out.others.length === 1 && p2.out.others[0].name === 'autor', 'obecność: admin widzi, że autor ma otwarty edytor');
	ok((await ping(stranger, 'tabObcy1234')).status === 404, 'obecność: obcy nie sprawdzi, kto edytuje cudzy quiz');
	ok((await ping(author, 'zły tab!')).status === 400, 'obecność: nieprawidłowy identyfikator karty odrzucony');
	await admin.req(`/panel/api/quizzes/${id}/presence`, { method: 'DELETE', body: JSON.stringify({ tab: 'tabAutor123' }), headers: json });
	ok((await ping(admin, 'tabAdmin123')).out.others.length === 1, 'obecność: cudzej karty nie da się usunąć z listy');
	await author.req(`/panel/api/quizzes/${id}/presence`, { method: 'DELETE', body: JSON.stringify({ tab: 'tabAutor123' }), headers: json });
	ok((await ping(admin, 'tabAdmin123')).out.others.length === 0, 'obecność: wyjście z edytora usuwa kartę z listy');
	ok(p2.out.lastSave && typeof p2.out.lastSave.version === 'number', 'obecność: informacja o ostatnim zapisie (do „wczytaj nowszą wersję”)');
	db.close();
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	srv.stop();
}
process.exit(finish() ? 1 : 0);
