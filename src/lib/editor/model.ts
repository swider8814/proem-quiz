export type QType = 'choice' | 'truefalse' | 'audio' | 'text' | 'order' | 'poll' | 'slider' | 'slide';

/** Wyjaśnienie poprawnej odpowiedzi (#126) – w `data`, pokazywane w fazie reveal. */
export type QExplanation = { explanation?: string | null; explanationTranslation?: string | null };
export const EXPLANATION_MAX = 300;
/** Typy z poprawną odpowiedzią – tylko one mają wyjaśnienie (bez ankiety i slajdu). */
export const hasExplanation = (t: QType) => t !== 'poll' && t !== 'slide';

export type QData = (
	| { type: 'choice'; answers: string[]; correct: number[]; images?: (string | null)[]; alts?: (string | null)[]; imageReveal?: boolean; imageRevealGrid?: RevealGrid }
	| { type: 'truefalse'; correct: boolean | null; thumbs?: boolean; imageReveal?: boolean; imageRevealGrid?: RevealGrid } // null: odpowiedź jeszcze niewybrana
	| { type: 'audio'; answers: string[]; correct: number[]; audioMediaId: string; startMs: number; endMs: number; loop: boolean; revealEndMs: number | null }
	| { type: 'text'; accepted: string[]; typoTolerance: 0 | 1 | 2; imageReveal?: boolean; imageRevealGrid?: RevealGrid }
	| { type: 'order'; items: string[]; partialCredit: boolean }
	| { type: 'poll'; answers: string[]; images?: (string | null)[]; alts?: (string | null)[] }
	| { type: 'slider'; min: number; max: number; step: number; correct: number; margin: 'none' | 'low' | 'medium' | 'high'; unit?: string; unitPosition?: 'after-space' | 'after' | 'before-space' | 'before'; imageReveal?: boolean; imageRevealGrid?: RevealGrid }
	| { type: 'slide'; text: string }
) & QExplanation;

export type EditorQuestion = {
	key: string; // klucz lokalny (stabilny dla {#each})
	id?: string;
	type: QType;
	prompt: string;
	promptTranslation: string | null;
	imageMediaId: string | null;
	timeLimit: number;
	pointsMultiplier: 0 | 1 | 2;
	data: QData;
};

export const QTYPES: QType[] = ['choice', 'truefalse', 'audio', 'text', 'order', 'poll', 'slider', 'slide'];

/** Typy, w których obrazek może odsłaniać się stopniowo (z odpowiedzią; bez slajdu, ankiety, audio i kolejności). */
export const IMAGE_REVEAL_TYPES: QType[] = ['choice', 'truefalse', 'text', 'slider'];
type RevealData = Extract<QData, { type: 'choice' | 'truefalse' | 'text' | 'slider' }>;
export const canImageReveal = (d: QData): d is RevealData => (IMAGE_REVEAL_TYPES as string[]).includes(d.type);
/** Rozmiar siatki odsłaniania (#144) – jak REVEAL_GRIDS w server/game/engine.js. Brak pola = large (stare pytania). */
export type RevealGrid = 'small' | 'medium' | 'large';
export const REVEAL_GRIDS: Record<RevealGrid, { cols: number; rows: number }> = { small: { cols: 4, rows: 3 }, medium: { cols: 6, rows: 4 }, large: { cols: 8, rows: 6 } };
/** Siatka dla nowo włączonego odsłaniania. */
export const DEFAULT_REVEAL_GRID: RevealGrid = 'medium';

export const ANSWER_COLORS =['#ff5d8f', '#3d7bff', '#ffc93c', '#2ec27e'];

let counter = 0;
/** Klucze kopii edytora w localStorage: `${DRAFT_PREFIX}${userId}:${quizId}`. */
export const DRAFT_PREFIX = 'pq:draft:';

let draftsBlocked = false;
/** Po wylogowaniu edytor nie zapisuje już kopii (np. przy zamykaniu strony zaraz po „Wyloguj”). */
export const draftsAllowed = () => !draftsBlocked;

/** Usuwa wszystkie kopie edytora z tej przeglądarki (wylogowanie – wspólny komputer). */
export function clearAllDrafts() {
	draftsBlocked = true;
	try {
		for (const k of Object.keys(localStorage)) if (k.startsWith(DRAFT_PREFIX)) localStorage.removeItem(k);
	} catch {
		/* brak dostępu do localStorage */
	}
}

export const newKey = () => `k${Date.now().toString(36)}${(counter++).toString(36)}`;

export function blankData(type: QType): QData {
	switch (type) {
		// Bez domyślnie zaznaczonej poprawnej – autor musi ją wybrać sam (#122), inaczej łatwo przeoczyć „A”.
		case 'choice': return { type, answers: ['', '', '', ''], correct: [] };
		case 'truefalse': return { type, correct: null }; // bez domyślnego wyboru – autor zaznacza sam
		case 'audio': return { type, answers: ['', '', '', ''], correct: [], audioMediaId: '', startMs: 0, endMs: 10_000, loop: false, revealEndMs: null };
		case 'text': return { type, accepted: [''], typoTolerance: 1 };
		case 'order': return { type, items: ['', '', ''], partialCredit: false };
		case 'poll': return { type, answers: ['', '', '', ''] };
		case 'slider': return { type, min: 0, max: 100, step: 1, correct: 50, margin: 'low', unit: '' };
		case 'slide': return { type, text: '' };
	}
}

/** Domyślna treść pytania audio w języku quizu. */
const AUDIO_PROMPT: Record<string, string> = { pl: 'Jaka to piosenka?', en: 'Name that song!', uk: 'Що це за пісня?' };

export function newQuestion(type: QType, timeLimit: number, locale = 'pl'): EditorQuestion {
	return {
		key: newKey(),
		type,
		prompt: type === 'audio' ? (AUDIO_PROMPT[locale] ?? AUDIO_PROMPT.pl) : '',
		promptTranslation: null,
		imageMediaId: null,
		timeLimit: type === 'order' || type === 'text' ? Math.max(timeLimit, 30) : timeLimit,
		pointsMultiplier: 1,
		data: blankData(type)
	};
}

/** Zmiana typu z zachowaniem tego, co się da (odpowiedzi ABCD <-> audio). */
export function changeType(q: EditorQuestion, type: QType): EditorQuestion {
	const d = blankData(type);
	const src = q.data;
	if ((src.type === 'choice' || src.type === 'audio' || src.type === 'poll') && (d.type === 'choice' || d.type === 'audio' || d.type === 'poll')) {
		d.answers = [...src.answers];
		if ('correct' in src && 'correct' in d) d.correct = [...src.correct];
		if ((src.type === 'choice' || src.type === 'poll') && (d.type === 'choice' || d.type === 'poll') && src.images) {
			d.images = [...src.images];
			if (src.alts) d.alts = [...src.alts];
		}
	}
	if (canImageReveal(src) && src.imageReveal && canImageReveal(d)) {
		d.imageReveal = true;
		if (src.imageRevealGrid) d.imageRevealGrid = src.imageRevealGrid;
	}
	// Wyjaśnienie zostaje przy zmianie typu (o ile nowy typ ma poprawną odpowiedź).
	if (hasExplanation(type)) {
		if (src.explanation) d.explanation = src.explanation;
		if (src.explanationTranslation) d.explanationTranslation = src.explanationTranslation;
	}
	return { ...q, type, data: d };
}

export type Problem = 'prompt' | 'answers' | 'noCorrect' | 'emptyCorrect' | 'audio' | 'accepted' | 'items' | 'slider';

/** Szybka walidacja w przeglądarce (serwer i tak sprawdza wszystko). Zwraca klucze – tekst z i18n/panel.ts. */
export function problems(q: EditorQuestion): Problem[] {
	const out: Problem[] = [];
	if (!q.prompt.trim()) out.push('prompt');
	const d = q.data;
	if (d.type === 'choice' || d.type === 'audio' || d.type === 'poll') {
		const has = (i: number) => !!d.answers[i]?.trim() || ((d.type === 'choice' || d.type === 'poll') && !!d.images?.[i]);
		if (d.answers.filter((_, i) => has(i)).length < 2) out.push('answers');
		if (d.type !== 'poll' && d.correct.length === 0) out.push('noCorrect');
		if (d.type !== 'poll' && d.answers.some((_, i) => !has(i) && d.correct.includes(i))) out.push('emptyCorrect');
	}
	if (d.type === 'truefalse' && typeof d.correct !== 'boolean') out.push('noCorrect');
	if (d.type === 'slider' && !(d.max > d.min && d.step > 0 && d.correct >= d.min && d.correct <= d.max)) out.push('slider');
	if (d.type === 'audio' && !d.audioMediaId) out.push('audio');
	if (d.type === 'text' && !d.accepted.some((a) => a.trim())) out.push('accepted');
	if (d.type === 'order' && d.items.filter((a) => a.trim()).length < 3) out.push('items');
	return out;
}

/** Dane do wysłania: usuwa puste odpowiedzi i przelicza indeksy poprawnych (szkic – zachowuje pozycje). */
export function toPayload(q: EditorQuestion) {
	let data: QData = q.data;
	if (data.type === 'choice' || data.type === 'audio' || data.type === 'poll') {
		const imgs = data.type === 'choice' || data.type === 'poll' ? data.images : undefined;
		const alts = data.type === 'choice' || data.type === 'poll' ? data.alts : undefined;
		// Pusta pozycja zaznaczona jako poprawna zostaje (szkic) – inaczej po odświeżeniu znikałoby zaznaczenie
		// (review Codexa); start gry i tak zgłosi pustą odpowiedź.
		const correctNow = data.type === 'poll' ? [] : (data as { correct: number[] }).correct;
		const all = data.answers.map((a, i) => ({ a: a.trim(), i, img: imgs?.[i] ?? null, alt: (imgs?.[i] && alts?.[i]?.trim()) || null }));
		// Niedokończone pytanie (mniej niż 2 odpowiedzi): pozycje zostają na swoich miejscach (A, C wpisane,
		// B puste → po odświeżeniu nadal A i C) – review Codexa. Gotowe pytanie: puste pozycje usuwamy jak dawniej.
		const draft = all.filter((x) => x.a || x.img).length < 2;
		const keep = draft ? all : all.filter((x) => x.a || x.img || correctNow.includes(x.i));
		// Szkic (autozapis): zostawiamy co najmniej dwa pola odpowiedzi, nawet puste – inaczej po wczytaniu
		// nie byłoby gdzie ich wpisać. Gotowość do gry sprawdza serwer przy starcie.
		while (keep.length < 2) keep.push({ a: '', i: -1, img: null, alt: null });
		if (data.type === 'poll') data = { ...data, answers: keep.map((x) => x.a) };
		else {
			const correct = keep.map((x, newIdx) => ((data as { correct: number[] }).correct.includes(x.i) ? newIdx : -1)).filter((i) => i >= 0);
			data = { ...data, answers: keep.map((x) => x.a), correct };
		}
		if (data.type === 'choice' || data.type === 'poll') {
			// Obrazki tylko gdy jakikolwiek jest (stare quizy bez pola „images” zostają bez zmian).
			if (keep.some((x) => x.img)) data.images = keep.map((x) => x.img);
			else delete data.images;
			// Opisy obrazków (czytnik ekranu) – tylko przy obrazkach, wyrównane do zachowanych odpowiedzi.
			if (keep.some((x) => x.alt)) data.alts = keep.map((x) => x.alt);
			else delete data.alts;
		}
	}
	if (data.type === 'text') {
		const accepted = data.accepted.map((a) => a.trim()).filter(Boolean);
		data = { ...data, accepted: accepted.length ? accepted : [''] };
	}
	if (data.type === 'order') {
		const trimmed = data.items.map((a) => a.trim());
		// Niedokończone (mniej niż 3 elementy): bez zagęszczania – luka zostaje na swoim miejscu (review Codexa).
		const items = trimmed.filter(Boolean).length < 3 ? trimmed : trimmed.filter(Boolean);
		while (items.length < 3) items.push('');
		data = { ...data, items };
	}
	// Wyjaśnienie: przycięte, puste – bez pola (pytania bez wyjaśnienia zapisują się jak dawniej).
	{
		const explanation = hasExplanation(data.type) ? data.explanation?.trim().slice(0, EXPLANATION_MAX) || null : null;
		const explanationTranslation = explanation ? data.explanationTranslation?.trim().slice(0, EXPLANATION_MAX) || null : null;
		const { explanation: _e, explanationTranslation: _t, ...rest } = data;
		data = { ...rest, ...(explanation ? { explanation } : {}), ...(explanationTranslation ? { explanationTranslation } : {}) } as QData;
	}
	return {
		id: q.id,
		type: q.type,
		prompt: q.prompt.trim(),
		promptTranslation: q.promptTranslation?.trim() || null,
		imageMediaId: q.imageMediaId,
		timeLimit: q.timeLimit,
		pointsMultiplier: q.pointsMultiplier,
		data
	};
}

const PREP_MAX_SIDE = 2048; // serwer i tak zmniejsza do 1600 px – wysyłamy niewiele więcej
const PREP_BIG_BYTES = 4 * 1024 * 1024;

/**
 * Zdjęcie z telefonu przed wysłaniem: zmniejszenie w przeglądarce (szybciej po komórce, mieści się
 * w limicie) i obrót według EXIF (przeglądarka rysuje zdjęcie już obrócone). JPEG/HEIC zawsze,
 * duże PNG/WebP tylko gdy wyjdzie mniejszy plik. GIF bez zmian (animacja). Przy błędzie – oryginał.
 */
export async function prepareImage(file: File): Promise<File> {
	const photo = /^image\/(jpeg|heic|heif)$/i.test(file.type) || /\.(jpe?g|heic|heif)$/i.test(file.name);
	const bigOther = /^image\/(png|webp)$/i.test(file.type) && file.size > PREP_BIG_BYTES;
	if ((!photo && !bigOther) || typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;
	try {
		const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
		const scale = Math.min(1, PREP_MAX_SIDE / Math.max(bmp.width, bmp.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(bmp.width * scale));
		canvas.height = Math.max(1, Math.round(bmp.height * scale));
		const ctx = canvas.getContext('2d');
		if (!ctx) return file;
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
		bmp.close();
		const type = photo ? 'image/jpeg' : 'image/png'; // PNG/WebP: zachowujemy przezroczystość
		const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.9));
		if (!blob || (!photo && blob.size >= file.size)) return file;
		return new File([blob], file.name.replace(/\.[^.]+$/, '') + (photo ? '.jpg' : '.png'), { type });
	} catch {
		return file;
	}
}

export async function uploadFile(file: File, fallbackError = 'Upload failed.'): Promise<{ id: string; kind: 'audio' | 'image'; name: string; durationMs: number | null; url: string }> {
	if (file.type.startsWith('image/') || /\.(jpe?g|heic|heif)$/i.test(file.name)) file = await prepareImage(file);
	const fd = new FormData();
	fd.append('file', file);
	const res = await fetch('/panel/api/media', { method: 'POST', body: fd });
	const body = await res.json().catch(() => ({ error: fallbackError }));
	if (!res.ok) throw new Error(body.error ?? body.message ?? fallbackError);
	return body;
}

export const fmtTime = (ms: number) => {
	const s = Math.max(0, ms) / 1000;
	return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
};

export function parseTime(v: string): number | null {
	const m = v.trim().match(/^(?:(\d+):)?(\d+(?:[.,]\d+)?)$/);
	if (!m) return null;
	return Math.round(((m[1] ? parseInt(m[1]) * 60 : 0) + parseFloat(m[2].replace(',', '.'))) * 1000);
}
