import { z } from 'zod';
import { and, asc, count, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db, schema } from './db/index.js';
import { newId } from './auth/crypto.js';
import { MediaError, cutClip, mediaUrl } from './media.js';
import { canUseMedia } from './media-access.js';
import { recordQuizEvent } from './game-stats.js';
import type { User } from './auth/index.js';
import { panelDict, type ErrKey } from '#lib/i18n/panel.js';
import { UNIT_POSITIONS } from '#lib/game/slider.js';
import { themeLabel } from '#lib/theme-label.js';

const panelErrKeys = panelDict('pl').err as Record<string, unknown>;
import { DEFAULT_QUIZ_SETTINGS, LEGACY_MUSIC, MUSIC_KINDS, PODIUM_SOUNDS, type MusicKind, type QuestionData, type QuizRevisionData, type QuizSettings } from './db/schema.js';

// ── Uprawnienia ──────────────────────────────────────────────────────────

export type Access = 'owner' | 'edit' | 'host' | null;

export function quizAccess(user: User, quizId: string): Access {
	const q = db.select({ ownerId: schema.quizzes.ownerId }).from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get();
	if (!q) return null;
	if (q.ownerId === user.id) return 'owner';
	// Admin widzi i może edytować wszystko (np. gdy autor odszedł) – udostępnienie nie może tego obniżyć.
	if (user.role === 'admin') return 'edit';
	const share = db
		.select()
		.from(schema.quizShares)
		.where(and(eq(schema.quizShares.quizId, quizId), eq(schema.quizShares.userId, user.id)))
		.get();
	return share ? share.permission : null;
}

export const canEdit = (a: Access) => a === 'owner' || a === 'edit';
export const canHost = (a: Access) => a !== null;

// ── Udostępnianie ────────────────────────────────────────────────────────

export type SharePermission = 'host' | 'edit';

/** Kto zarządza udostępnianiem: właściciel quizu albo administrator. */
export function canManageShares(user: User, access: Access) {
	return access === 'owner' || (access !== null && user.role === 'admin');
}

export function listShares(quizId: string) {
	return db
		.select({ userId: schema.quizShares.userId, permission: schema.quizShares.permission, name: schema.users.name, email: schema.users.email })
		.from(schema.quizShares)
		.innerJoin(schema.users, eq(schema.quizShares.userId, schema.users.id))
		.where(eq(schema.quizShares.quizId, quizId))
		.orderBy(asc(schema.users.name))
		.all();
}

/** Ustawia (albo usuwa, gdy permission = null) dostęp innej osoby do quizu. Zwraca komunikat błędu lub null. */
export function setShare(actor: User, quizId: string, targetId: string, permission: SharePermission | null): ErrKey | null {
	const access = quizAccess(actor, quizId);
	if (!canManageShares(actor, access)) return 'shareNoRights';
	const quiz = db.select({ ownerId: schema.quizzes.ownerId }).from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get();
	if (!quiz) return 'quizNotFound';
	const target = db.select({ id: schema.users.id, disabled: schema.users.disabled }).from(schema.users).where(eq(schema.users.id, targetId)).get();
	if (!target) return 'accountNotFound';
	if (target.id === quiz.ownerId) return 'ownerAlways';
	const where = and(eq(schema.quizShares.quizId, quizId), eq(schema.quizShares.userId, target.id));
	if (permission === null) {
		db.delete(schema.quizShares).where(where).run();
		return null;
	}
	if (target.disabled) return 'accountBlocked';
	db.insert(schema.quizShares)
		.values({ quizId, userId: target.id, permission })
		.onConflictDoUpdate({ target: [schema.quizShares.quizId, schema.quizShares.userId], set: { permission } })
		.run();
	return null;
}

/**
 * Lista quizów dostępnych dla użytkownika – lekkie wiersze do filtrowania, wyszukiwania i liczników folderów.
 * Okładki i liczbę pytań dokłada `quizCardDetails` tylko dla bieżącej strony listy.
 */
export function listQuizzes(user: User) {
	const shares = db.select({ quizId: schema.quizShares.quizId, permission: schema.quizShares.permission }).from(schema.quizShares).where(eq(schema.quizShares.userId, user.id)).all();
	const shared = shares.map((s) => s.quizId);
	const editShared = new Set(shares.filter((s) => s.permission === 'edit').map((s) => s.quizId));
	const where = user.role === 'admin' ? undefined : or(eq(schema.quizzes.ownerId, user.id), shared.length ? inArray(schema.quizzes.id, shared) : undefined);
	const rows = db
		.select({
			id: schema.quizzes.id,
			title: schema.quizzes.title,
			ownerId: schema.quizzes.ownerId,
			ownerName: schema.users.name,
			updatedAt: schema.quizzes.updatedAt,
			themeId: schema.quizzes.themeId
		})
		.from(schema.quizzes)
		.innerJoin(schema.users, eq(schema.quizzes.ownerId, schema.users.id))
		.where(where)
		// rowid rozstrzyga remis tego samego updatedAt (co do ms) – bez tego kolejność jest przypadkowa
		// i stronicowanie mogło pokazać quiz na dwóch stronach albo na żadnej.
		.orderBy(desc(schema.quizzes.updatedAt), desc(sql`${schema.quizzes}.rowid`))
		.all();
	return rows.map((r) => ({
		...r,
		mine: r.ownerId === user.id,
		canEdit: r.ownerId === user.id || user.role === 'admin' || editShared.has(r.id)
	}));
}

/**
 * Dane kart dla jednej strony listy: okładka (kolory motywu; quiz bez motywu – motyw domyślny) i liczba pytań.
 * Wcześniej liczba pytań była agregowana dla WSZYSTKICH quizów w bazie przy każdym otwarciu listy –
 * na tym samym procesie, który prowadzi gry.
 */
export function quizCardDetails<T extends { id: string; themeId: string | null }>(page: T[], lang: unknown = 'pl') {
	const ids = page.map((q) => q.id);
	const counts = new Map<string, number>();
	if (ids.length) {
		for (const q of db.select({ quizId: schema.questions.quizId, n: count() }).from(schema.questions).where(inArray(schema.questions.quizId, ids)).groupBy(schema.questions.quizId).all()) {
			counts.set(q.quizId, q.n);
		}
	}
	const themeIds = [...new Set(page.map((q) => q.themeId).filter((x): x is string => !!x))];
	const themes = new Map(
		(themeIds.length ? db.select({ id: schema.themes.id, name: schema.themes.name, colors: schema.themes.colors }).from(schema.themes).where(inArray(schema.themes.id, themeIds)).all() : []).map((t) => [t.id, t])
	);
	const fallback = db.select({ colors: schema.themes.colors }).from(schema.themes).where(eq(schema.themes.isDefault, true)).get()?.colors ?? null;
	return page.map(({ themeId, ...q }) => {
		const theme = themeId ? themes.get(themeId) : undefined;
		const c = theme?.colors ?? fallback;
		return { ...q, themeName: theme ? themeLabel(theme, lang) : null, cover: c ? { background: c.background, answers: c.answers } : null, questionCount: counts.get(q.id) ?? 0 };
	});
}

export function defaultThemeId() {
	return db.select({ id: schema.themes.id }).from(schema.themes).where(eq(schema.themes.isDefault, true)).get()?.id ?? null;
}

export function createQuiz(user: User, title: string) {
	const id = newId('quiz');
	const themeId = defaultThemeId();
	db.transaction((tx) => {
		tx.insert(schema.quizzes)
			.values({ id, ownerId: user.id, title: title.slice(0, 120) || 'Nowy quiz', themeId, locale: user.locale, settings: DEFAULT_QUIZ_SETTINGS })
			.run();
		recordQuizEvent(tx, id, user.id, 'created');
	});
	return id;
}

/** Usuwa quiz (raporty, pytania i udostępnienia kaskadowo). Zdarzenie „deleted” zostaje w statystykach (#283). */
export function deleteQuiz(quizId: string) {
	return db.transaction((tx) => {
		const quiz = tx.select({ ownerId: schema.quizzes.ownerId }).from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get();
		if (!quiz) return false;
		tx.delete(schema.quizzes).where(eq(schema.quizzes.id, quizId)).run();
		recordQuizEvent(tx, quizId, quiz.ownerId, 'deleted');
		return true;
	});
}

export function duplicateQuiz(user: User, quizId: string) {
	const src = db.select().from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get();
	if (!src) return null;
	const id = newId('quiz');
	db.transaction((tx) => {
		tx.insert(schema.quizzes).values({ ...src, id, ownerId: user.id, title: `${src.title} (kopia)`.slice(0, 120), createdAt: new Date(), updatedAt: new Date() }).run();
		for (const q of tx.select().from(schema.questions).where(eq(schema.questions.quizId, quizId)).all()) {
			tx.insert(schema.questions).values({ ...q, id: newId('qst'), quizId: id }).run();
		}
		recordQuizEvent(tx, id, user.id, 'created');
	});
	return id;
}

// ── Walidacja zapisu z edytora ───────────────────────────────────────────

const str = (max: number) => z.string().trim().max(max);
const answerList = z.array(str(80).min(1, 'emptyAnswer')).min(2).max(4);
const correctList = z.array(z.number().int().min(0).max(3)).min(1, 'markCorrect').max(4);
const mediaId = z.string().regex(/^med_[A-Za-z0-9_-]{10,20}$/);

const sliderNum = z.number().finite().min(-1_000_000).max(1_000_000);
/** Wyjaśnienie poprawnej odpowiedzi (#126): opcjonalne, w JSON `data`, tylko typy z poprawną odpowiedzią. */
export const EXPLANATION_MAX = 300;
const explained = { explanation: str(EXPLANATION_MAX).nullable().optional(), explanationTranslation: str(EXPLANATION_MAX).nullable().optional() };
/** Stopniowe odsłanianie obrazka i rozmiar siatki (#144): tylko te trzy wartości; brak pola = duża siatka 8×6. */
const IMAGE_REVEAL_GRIDS = ['small', 'medium', 'large'] as const;
const revealable = { imageReveal: z.boolean().optional(), imageRevealGrid: z.enum(IMAGE_REVEAL_GRIDS).optional() };
export const QUESTION_TYPES =['choice', 'truefalse', 'audio', 'text', 'order', 'poll', 'slider', 'slide'] as const;

/** Pytanie gotowe do gry – sprawdzane przy starcie gry (`quizReadyProblem`), nie przy zapisie. */
const questionSchema = z
	.object({
		id: z.string().max(40).optional(),
		type: z.enum(QUESTION_TYPES),
		prompt: str(200).min(1, 'writePrompt'),
		promptTranslation: str(200).nullable().optional(),
		imageMediaId: mediaId.nullable().optional(),
		timeLimit: z.number().int().min(5).max(240),
		pointsMultiplier: z.union([z.literal(0), z.literal(1), z.literal(2)]),
		data: z.discriminatedUnion('type', [
			z.object({
				type: z.literal('choice'),
				...explained,
				answers: z.array(str(80)).min(2).max(4),
				correct: correctList,
				images: z.array(mediaId.nullable()).max(4).optional(),
				alts: z.array(str(150).nullable()).max(4).optional(),
				...revealable
			}),
			// Szkic może nie mieć wybranej odpowiedzi (null) – do gry wymagamy true/false.
			z.object({ ...explained, type: z.literal('truefalse'), correct: z.boolean({ error: 'markCorrect' }), thumbs: z.boolean().optional(), ...revealable }),
			z.object({
				type: z.literal('audio'),
				...explained,
				answers: answerList,
				correct: correctList,
				audioMediaId: mediaId,
				startMs: z.number().int().min(0).max(3 * 60 * 60 * 1000),
				endMs: z.number().int().min(0).max(3 * 60 * 60 * 1000),
				loop: z.boolean(),
				revealEndMs: z.number().int().min(0).max(3 * 60 * 60 * 1000).nullable().optional()
			}),
			z.object({ ...explained, type: z.literal('text'), accepted: z.array(str(80).min(1)).min(1).max(10), typoTolerance: z.union([z.literal(0), z.literal(1), z.literal(2)]), ...revealable }),
			z.object({ ...explained, type: z.literal('order'), items: z.array(str(60).min(1)).min(3).max(6), partialCredit: z.boolean() }),
			z.object({
				type: z.literal('poll'),
				answers: z.array(str(80)).min(2).max(4),
				images: z.array(mediaId.nullable()).max(4).optional(),
				alts: z.array(str(150).nullable()).max(4).optional()
			}),
			z.object({
				type: z.literal('slider'),
				...explained,
				min: sliderNum,
				max: sliderNum,
				step: z.number().finite().positive().max(1_000_000),
				correct: sliderNum,
				margin: z.enum(['none', 'low', 'medium', 'high']),
				unit: str(12).optional(),
				unitPosition: z.enum(UNIT_POSITIONS).optional(),
				...revealable
			}),
			z.object({ type: z.literal('slide'), text: str(500) })
		])
	})
	.superRefine((q, ctx) => {
		if (q.type !== q.data.type) ctx.addIssue({ code: 'custom', message: 'typeMismatch' });
		const d = q.data;
		if ((d.type === 'choice' || d.type === 'audio') && d.correct.some((c) => c >= d.answers.length)) {
			ctx.addIssue({ code: 'custom', message: 'correctOutOfRange' });
		}
		if (d.type === 'slider') {
			const steps = (d.max - d.min) / d.step;
			const onStep = (v: number) => Math.abs((v - d.min) / d.step - Math.round((v - d.min) / d.step)) < 1e-6;
			if (!(d.max > d.min) || steps > 10_000 || !Number.isInteger(Math.round(steps * 1e6) / 1e6)) ctx.addIssue({ code: 'custom', message: 'sliderRange' });
			else if (d.correct < d.min || d.correct > d.max || !onStep(d.correct)) ctx.addIssue({ code: 'custom', message: 'sliderCorrect' });
		}
		if (d.type === 'choice' || d.type === 'poll') {
			if (d.images && d.images.length !== d.answers.length) ctx.addIssue({ code: 'custom', message: 'emptyAnswer' });
			if (d.alts && d.alts.length !== d.answers.length) ctx.addIssue({ code: 'custom', message: 'emptyAnswer' });
			// Odpowiedź = podpis albo obrazek (albo oba).
			if (d.answers.some((a, i) => !a.trim() && !d.images?.[i])) ctx.addIssue({ code: 'custom', message: 'emptyAnswer' });
		}
		if (q.data.type === 'audio') {
			const len = q.data.endMs - q.data.startMs;
			if (len < 1000 || len > 60_000) ctx.addIssue({ code: 'custom', message: 'clipLength' });
			if (q.data.revealEndMs != null && q.data.revealEndMs <= q.data.endMs) {
				ctx.addIssue({ code: 'custom', message: 'revealAfter' });
			}
		}
	});

/**
 * Pytanie przy zapisie (także autozapisie): szkic. Sprawdzamy tylko budowę i limity (typy, długości, zakresy
 * liczb, pliki), a nie kompletność – puste pola, brak zaznaczonej odpowiedzi czy brak pliku audio wolno
 * zapisać, żeby nic nie przepadło. Kompletność sprawdza `quizReadyProblem` przy uruchamianiu gry
 * (a edytor pokazuje braki na bieżąco).
 */
const draftText = (max: number, minItems: number, maxItems: number) => z.array(str(max)).min(minItems).max(maxItems);
const draftQuestionSchema = z
	.object({
		id: z.string().max(40).optional(),
		type: z.enum(QUESTION_TYPES),
		prompt: str(200),
		promptTranslation: str(200).nullable().optional(),
		imageMediaId: mediaId.nullable().optional(),
		timeLimit: z.number().int().min(5).max(240),
		pointsMultiplier: z.union([z.literal(0), z.literal(1), z.literal(2)]),
		data: z.discriminatedUnion('type', [
			z.object({
				type: z.literal('choice'),
				...explained,
				answers: draftText(80, 2, 4),
				correct: z.array(z.number().int().min(0).max(3)).max(4),
				images: z.array(mediaId.nullable()).max(4).optional(),
				alts: z.array(str(150).nullable()).max(4).optional(),
				...revealable
			}),
			z.object({ ...explained, type: z.literal('truefalse'), correct: z.boolean().nullable(), thumbs: z.boolean().optional(), ...revealable }),
			z.object({
				type: z.literal('audio'),
				...explained,
				answers: draftText(80, 2, 4),
				correct: z.array(z.number().int().min(0).max(3)).max(4),
				audioMediaId: z.union([mediaId, z.literal('')]),
				startMs: z.number().int().min(0).max(3 * 60 * 60 * 1000),
				endMs: z.number().int().min(0).max(3 * 60 * 60 * 1000),
				loop: z.boolean(),
				revealEndMs: z.number().int().min(0).max(3 * 60 * 60 * 1000).nullable().optional()
			}),
			z.object({ ...explained, type: z.literal('text'), accepted: draftText(80, 1, 10), typoTolerance: z.union([z.literal(0), z.literal(1), z.literal(2)]), ...revealable }),
			z.object({ ...explained, type: z.literal('order'), items: draftText(60, 3, 6), partialCredit: z.boolean() }),
			z.object({
				type: z.literal('poll'),
				answers: draftText(80, 2, 4),
				images: z.array(mediaId.nullable()).max(4).optional(),
				alts: z.array(str(150).nullable()).max(4).optional()
			}),
			z.object({
				type: z.literal('slider'),
				...explained,
				min: sliderNum,
				max: sliderNum,
				step: z.number().finite().positive().max(1_000_000),
				correct: sliderNum,
				margin: z.enum(['none', 'low', 'medium', 'high']),
				unit: str(12).optional(),
				unitPosition: z.enum(UNIT_POSITIONS).optional(),
				...revealable
			}),
			z.object({ type: z.literal('slide'), text: str(500) })
		])
	})
	.superRefine((q, ctx) => {
		if (q.type !== q.data.type) ctx.addIssue({ code: 'custom', message: 'typeMismatch' });
		const d = q.data;
		if ((d.type === 'choice' || d.type === 'audio') && d.correct.some((c) => c >= d.answers.length)) {
			ctx.addIssue({ code: 'custom', message: 'correctOutOfRange' });
		}
		if ((d.type === 'choice' || d.type === 'poll') && ((d.images && d.images.length !== d.answers.length) || (d.alts && d.alts.length !== d.answers.length))) {
			ctx.addIssue({ code: 'custom', message: 'emptyAnswer' });
		}
	});

/** Czy fragment audio da się wyciąć (długość 1–60 s, w granicach utworu). */
function clipOk(d: { startMs: number; endMs: number }, durationMs: number | null | undefined) {
	const len = d.endMs - d.startMs;
	return len >= 1000 && len <= 60_000 && !(durationMs && d.endMs > durationMs + 500);
}

const customAudio = z
	.object({ mediaId, startMs: z.number().int().min(0).max(3 * 60 * 60 * 1000), endMs: z.number().int().min(0).max(3 * 60 * 60 * 1000) })
	.nullable()
	.default(null);

export const quizSaveSchema = z.object({
	/** Wersja (updatedAt w ms), od której zaczęła się edycja – brak = zapis wymuszony („zastąp zmiany”). */
	expectedVersion: z.number().int().nonnegative().optional(),
	title: str(120).min(1, 'giveTitleShort'),
	description: str(500).nullable().optional(),
	themeId: z.string().max(40).nullable(),
	locale: z.enum(['pl', 'en', 'uk']),
	settings: z.object({
		defaultTimeLimit: z.number().int().min(5).max(240),
		countdown: z.number().int().min(0).max(10).default(5),
		podiumSound: z.enum(PODIUM_SOUNDS).default('fanfare'),
		podiumPlaces: z.union([z.literal(3), z.literal(10)]).default(10),
		podiumAudio: customAudio,
		music: z.preprocess((v) => (typeof v === 'string' && v in LEGACY_MUSIC ? LEGACY_MUSIC[v] : v), z.enum(MUSIC_KINDS)).default('background'),
		musicAudio: customAudio,
		musicLobby: z.boolean().default(true),
		musicQuestions: z.boolean().default(true),
		streakBonus: z.boolean(),
		nicknameMode: z.enum(['random-or-custom', 'random-only', 'custom-only']),
		teamMode: z.boolean(),
		teamTalk: z.number().int().min(0).max(30).default(10),
		shuffleQuestions: z.boolean().default(false),
		shuffleAnswers: z.boolean().default(false),
		avatars: z.boolean().default(true),
		lateJoin: z.boolean(),
		phoneAnswerText: z.boolean(),
		playerLanguage: z.boolean().default(true)
	}),
	questions: z.array(draftQuestionSchema).max(100)
}).superRefine((q, ctx) => {
	// Własny dźwięk bez wybranego pliku wolno zapisać (szkic) – w grze zagra wtedy dźwięk domyślny.
	const a = q.settings.podiumAudio;
	if (a && (a.endMs - a.startMs < 1000 || a.endMs - a.startMs > PODIUM_MAX_MS)) ctx.addIssue({ code: 'custom', message: 'podiumLength' });
	const mu = q.settings.musicAudio;
	if (mu && (mu.endMs - mu.startMs < 5000 || mu.endMs - mu.startMs > 60_000)) ctx.addIssue({ code: 'custom', message: 'musicLength' });
});

/** Najdłuższy własny dźwięk na podium. */
export const PODIUM_MAX_MS = 20_000;

export type QuizSave = z.infer<typeof quizSaveSchema>;

/** Zapis całego quizu. Wycina fragmenty audio, gdy zmienił się zakres. */
export async function saveQuiz(user: User, quizId: string, input: QuizSave): Promise<{ error: ErrKey; detail?: string } | { ok: true; questionIds: string[]; version: number }> {
	// Wstępna kontrola wersji PRZED kosztownym wycinaniem audio – nieaktualna karta nie uruchamia ffmpeg
	// ani nie zostawia plików, które i tak nie zostaną użyte. Ostateczna kontrola jest w transakcji zapisu.
	if (input.expectedVersion !== undefined) {
		const cur = db.select({ updatedAt: schema.quizzes.updatedAt }).from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get();
		if (cur && cur.updatedAt.getTime() !== input.expectedVersion) {
			// Ta sama treść na serwerze (np. zapis „w tle” przy odświeżeniu karty dotarł już po wczytaniu strony)
			// to nie konflikt – nikt nic nie straci. Oddajemy bieżącą wersję.
			const same = sameContent(quizId, input);
			if (same) return { ok: true, ...same };
			return { error: 'quizConflict' as ErrKey };
		}
	}
	if (input.themeId && !db.select().from(schema.themes).where(eq(schema.themes.id, input.themeId)).get()) {
		return { error: 'themeNotFound' as ErrKey };
	}
	// Media muszą istnieć (i nie mogą być cudzymi plikami audio spoza dostępnych – sprawdzamy istnienie i typ).
	const ids = new Set<string>();
	for (const q of input.questions) {
		if (q.imageMediaId) ids.add(q.imageMediaId);
		if (q.data.type === 'audio' && q.data.audioMediaId) ids.add(q.data.audioMediaId);
		if (q.data.type === 'choice' || q.data.type === 'poll') for (const im of q.data.images ?? []) if (im) ids.add(im);
	}
	for (const a of [input.settings.podiumAudio, input.settings.musicAudio]) if (a) ids.add(a.mediaId);
	const media = ids.size ? db.select().from(schema.media).where(inArray(schema.media.id, [...ids])).all() : [];
	const byId = new Map(media.map((m) => [m.id, m]));
	// Wolno używać tylko plików, do których ma się dostęp (własne, admin, albo z dostępnego quizu).
	for (const m of media) if (!canUseMedia(user, m)) return { error: 'mediaAccess' as ErrKey };
	for (const q of input.questions) {
		if (q.imageMediaId && byId.get(q.imageMediaId)?.kind !== 'image') return { error: 'badImage' as ErrKey };
		if ((q.data.type === 'choice' || q.data.type === 'poll') && (q.data.images ?? []).some((im) => im && byId.get(im)?.kind !== 'image')) return { error: 'badImage' as ErrKey };
		if (q.data.type === 'audio' && q.data.audioMediaId && byId.get(q.data.audioMediaId)?.kind !== 'audio') return { error: 'badAudio' as ErrKey };
	}
	let settings = input.settings as QuizSettings;
	// Własne dźwięki (podium, muzyka): wycięcie fragmentu z wyrównaniem głośności; bez zmian = ten sam plik.
	const prevSettings = db.select({ settings: schema.quizzes.settings }).from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get()?.settings;
	for (const key of ['podiumAudio', 'musicAudio'] as const) {
		const a = input.settings[key];
		if (!a) continue;
		const m = byId.get(a.mediaId);
		if (m?.kind !== 'audio') return { error: 'badAudio' as ErrKey };
		if (m.durationMs && a.endMs > m.durationMs + 500) return { error: 'clipBeyond' as ErrKey };
		const prev = prevSettings?.[key];
		const reuse = prev && prev.mediaId === a.mediaId && prev.startMs === a.startMs && prev.endMs === a.endMs && prev.clipMediaId;
		let clipMediaId: string | null | undefined;
		try {
			clipMediaId = reuse ? prev.clipMediaId : await cutClip(user.id, a.mediaId, a.startMs, a.endMs, { normalize: true });
		} catch (e) {
			if (e instanceof MediaError) return { error: e.key };
			throw e;
		}
		if (!clipMediaId) return { error: 'clipCut' as ErrKey };
		settings = { ...settings, [key]: { ...a, clipMediaId } };
	}

	const old = new Map(db.select().from(schema.questions).where(eq(schema.questions.quizId, quizId)).all().map((q) => [q.id, q]));
	const rows: (typeof schema.questions.$inferInsert)[] = [];
	for (const [position, q] of input.questions.entries()) {
		let data = q.data as QuestionData;
		// Szkic: bez pliku albo z zakresem, którego nie da się wyciąć, zapisujemy bez fragmentu – start gry
		// to wyłapie (`quizReadyProblem`), a edytor pokazuje brak przy pytaniu.
		if (data.type === 'audio' && data.audioMediaId && clipOk(data, byId.get(data.audioMediaId)?.durationMs)) {
			const prev = q.id ? old.get(q.id)?.data : undefined;
			const reuse = prev?.type === 'audio' && prev.audioMediaId === data.audioMediaId && prev.startMs === data.startMs && prev.endMs === data.endMs && prev.clipMediaId;
			let clipMediaId: string | null | undefined;
			try {
				clipMediaId = reuse ? prev.clipMediaId : await cutClip(user.id, data.audioMediaId, data.startMs, data.endMs);
			} catch (e) {
				if (e instanceof MediaError) return { error: e.key };
				throw e;
			}
			if (!clipMediaId) return { error: 'clipCut' as ErrKey, detail: q.prompt };
			data = { ...data, clipMediaId };
		}
		rows.push({
			id: q.id && old.has(q.id) ? q.id : newId('qst'),
			quizId,
			position,
			type: q.type,
			prompt: q.prompt,
			promptTranslation: q.promptTranslation || null,
			imageMediaId: q.imageMediaId ?? null,
			timeLimit: q.timeLimit,
			pointsMultiplier: q.pointsMultiplier,
			data
		});
	}
	// Zatwierdzenie: wycinanie fragmentów audio wyżej trwa – w tym czasie ktoś mógł zapisać ten quiz, odebrać
	// uprawnienia albo sprzątanie mogło usunąć plik. Wszystko sprawdzamy ponownie w tej samej transakcji, co zapis.
	const needed = new Set(ids);
	for (const r of rows) if (r.data?.type === 'audio' && r.data.clipMediaId) needed.add(r.data.clipMediaId);
	for (const a of [settings.podiumAudio, settings.musicAudio]) if (a?.clipMediaId) needed.add(a.clipMediaId);
	return db.transaction((tx) => {
		const cur = tx.select({ updatedAt: schema.quizzes.updatedAt }).from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get();
		if (!cur) return { error: 'quizNotFound' as ErrKey };
		if (!canEdit(quizAccess(user, quizId))) return { error: 'noEditRights' as ErrKey };
		if (input.expectedVersion !== undefined && cur.updatedAt.getTime() !== input.expectedVersion) return { error: 'quizConflict' as ErrKey };
		const present = needed.size ? tx.select({ id: schema.media.id }).from(schema.media).where(inArray(schema.media.id, [...needed])).all().length : 0;
		if (present !== needed.size) return { error: 'mediaAccess' as ErrKey };
		// Wersja zawsze rośnie (dwa zapisy w tej samej milisekundzie też dają różne wersje).
		const updatedAt = new Date(Math.max(Date.now(), cur.updatedAt.getTime() + 1));
		// Stan „sprzed historii” – zanim zmienimy cokolwiek (tytuł, ustawienia, pytania) – review Codexa.
		ensureBaselineRevision(tx, quizId);
		tx.update(schema.quizzes)
			.set({ title: input.title, description: input.description ?? null, themeId: input.themeId, locale: input.locale, settings, updatedAt })
			.where(eq(schema.quizzes.id, quizId))
			.run();
		tx.delete(schema.questions).where(eq(schema.questions.quizId, quizId)).run();
		for (const r of rows) tx.insert(schema.questions).values(r).run();
		recordRevision(tx, quizId, user.id, updatedAt, null, input.expectedVersion);
		return { ok: true as const, questionIds: rows.map((r) => r.id), version: updatedAt.getTime() };
	});
}

/** Bez wyciętych fragmentów (liczy je serwer) – do porównania treści z edytora z zapisaną. */
function stripClips<T>(v: T): T {
	return JSON.parse(JSON.stringify(v, (k, x) => (k === 'clipMediaId' ? undefined : x)));
}

/** Zapisany quiz ma dokładnie tę treść, którą przysyła edytor? Wtedy zwraca bieżącą wersję i ID pytań. */
function sameContent(quizId: string, input: QuizSave): { questionIds: string[]; version: number } | null {
	const quiz = db.select().from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get();
	if (!quiz) return null;
	const rows = db.select().from(schema.questions).where(eq(schema.questions.quizId, quizId)).orderBy(asc(schema.questions.position)).all();
	const stored = stripClips({
		title: quiz.title, description: quiz.description ?? null, themeId: quiz.themeId, locale: quiz.locale, settings: quiz.settings,
		questions: rows.map((q) => ({ type: q.type, prompt: q.prompt, promptTranslation: q.promptTranslation || null, imageMediaId: q.imageMediaId ?? null, timeLimit: q.timeLimit, pointsMultiplier: q.pointsMultiplier, data: q.data }))
	});
	const incoming = stripClips({
		title: input.title, description: input.description ?? null, themeId: input.themeId, locale: input.locale, settings: input.settings,
		questions: input.questions.map((q) => ({ type: q.type, prompt: q.prompt, promptTranslation: q.promptTranslation || null, imageMediaId: q.imageMediaId ?? null, timeLimit: q.timeLimit, pointsMultiplier: q.pointsMultiplier, data: q.data }))
	});
	// Kolejność kluczy bywa różna (dane z bazy vs. z formularza) – porównujemy po posortowaniu.
	const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canon(x)])) : v);
	return JSON.stringify(canon(stored)) === JSON.stringify(canon(incoming)) ? { questionIds: rows.map((r) => r.id), version: quiz.updatedAt.getTime() } : null;
}

// ── Historia wersji ──────────────────────────────────────────────────────

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Zapisy tej samej osoby w tym oknie łączą się w jedną pozycję historii (autozapis co kilka sekund). */
export const REVISION_MERGE_MS = 10 * 60 * 1000;
/** Ile pozycji historii trzymamy na quiz i jak długo (najnowsze REVISION_KEEP_MIN zostają zawsze). */
const REVISION_MAX = 60;
const REVISION_KEEP_MIN = 10;
const REVISION_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

/** Bieżący stan quizu z bazy (w transakcji) – to, co trafia do historii. */
function currentState(tx: Tx, quizId: string): QuizRevisionData | null {
	const quiz = tx.select().from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get();
	if (!quiz) return null;
	const questions = tx.select().from(schema.questions).where(eq(schema.questions.quizId, quizId)).orderBy(asc(schema.questions.position)).all();
	return {
		title: quiz.title,
		description: quiz.description,
		themeId: quiz.themeId,
		locale: quiz.locale,
		settings: quiz.settings,
		questions: questions.map((q) => ({
			type: q.type,
			prompt: q.prompt,
			promptTranslation: q.promptTranslation,
			imageMediaId: q.imageMediaId,
			timeLimit: q.timeLimit,
			pointsMultiplier: q.pointsMultiplier,
			data: q.data
		}))
	};
}

/**
 * Pierwszy zapis quizu bez historii (quiz sprzed tej funkcji albo świeżo utworzony): najpierw zapamiętujemy
 * stan SPRZED zapisu, żeby dało się wrócić do tego, co było, zanim ktoś cokolwiek zmienił.
 */
function ensureBaselineRevision(tx: Tx, quizId: string) {
	const any = tx.select({ id: schema.quizRevisions.id }).from(schema.quizRevisions).where(eq(schema.quizRevisions.quizId, quizId)).limit(1).get();
	if (any) return;
	const state = currentState(tx, quizId);
	if (!state) return;
	const quiz = tx.select({ ownerId: schema.quizzes.ownerId, updatedAt: schema.quizzes.updatedAt }).from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get()!;
	tx.insert(schema.quizRevisions)
		.values({ id: newId('rev'), quizId, userId: null, version: quiz.updatedAt.getTime(), restoredFrom: null, questionCount: state.questions.length, data: state, createdAt: quiz.updatedAt, updatedAt: quiz.updatedAt })
		.run();
}

/**
 * Zapisuje stan po zapisie: dokleja do ostatniej pozycji tej samej osoby z ostatnich minut albo tworzy nową.
 * Doklejamy tylko zapis, który wyszedł DOKŁADNIE z wersji tej pozycji (`baseVersion`). Zapis wymuszony po
 * konflikcie (bez wersji) albo z innej karty tej samej osoby tworzy osobną pozycję – inaczej nadpisałby
 * w historii zmiany, które okno konfliktu obiecuje zachować (review Codexa).
 */
function recordRevision(tx: Tx, quizId: string, userId: string, at: Date, restoredFrom: number | null, baseVersion: number | undefined) {
	const state = currentState(tx, quizId);
	if (!state) return;
	const last = tx.select().from(schema.quizRevisions).where(eq(schema.quizRevisions.quizId, quizId)).orderBy(desc(schema.quizRevisions.updatedAt), desc(sql`${schema.quizRevisions}.rowid`)).limit(1).get();
	const merge = restoredFrom === null && baseVersion !== undefined && last && last.version === baseVersion && last.userId === userId && last.restoredFrom === null && at.getTime() - last.createdAt.getTime() < REVISION_MERGE_MS;
	if (merge) {
		tx.update(schema.quizRevisions).set({ data: state, version: at.getTime(), questionCount: state.questions.length, updatedAt: at }).where(eq(schema.quizRevisions.id, last.id)).run();
		return;
	}
	tx.insert(schema.quizRevisions)
		.values({ id: newId('rev'), quizId, userId, version: at.getTime(), restoredFrom, questionCount: state.questions.length, data: state, createdAt: at, updatedAt: at })
		.run();
	// Sprzątanie: najwyżej REVISION_MAX pozycji i nie starsze niż REVISION_MAX_AGE_MS (najnowsze zostają zawsze).
	const all = tx.select({ id: schema.quizRevisions.id, updatedAt: schema.quizRevisions.updatedAt }).from(schema.quizRevisions).where(eq(schema.quizRevisions.quizId, quizId)).orderBy(desc(schema.quizRevisions.updatedAt), desc(sql`${schema.quizRevisions}.rowid`)).all();
	const cutoff = at.getTime() - REVISION_MAX_AGE_MS;
	const doomed = all.filter((r, i) => i >= REVISION_MAX || (i >= REVISION_KEEP_MIN && r.updatedAt.getTime() < cutoff)).map((r) => r.id);
	if (doomed.length) tx.delete(schema.quizRevisions).where(inArray(schema.quizRevisions.id, doomed)).run();
}

/** Lista historii do edytora (bez treści pytań – tylko tytuły pierwszych kilku). */
export function listRevisions(quizId: string) {
	return db
		.select({
			id: schema.quizRevisions.id,
			userName: schema.users.name,
			restoredFrom: schema.quizRevisions.restoredFrom,
			questionCount: schema.quizRevisions.questionCount,
			data: schema.quizRevisions.data,
			createdAt: schema.quizRevisions.createdAt,
			updatedAt: schema.quizRevisions.updatedAt
		})
		.from(schema.quizRevisions)
		.leftJoin(schema.users, eq(schema.quizRevisions.userId, schema.users.id))
		.where(eq(schema.quizRevisions.quizId, quizId))
		.orderBy(desc(schema.quizRevisions.updatedAt), desc(sql`${schema.quizRevisions}.rowid`))
		.all()
		.map(({ data, ...r }) => ({
			...r,
			createdAt: r.createdAt.getTime(),
			updatedAt: r.updatedAt.getTime(),
			title: data.title,
			prompts: data.questions.map((q) => q.prompt)
		}));
}

/**
 * Przywraca wersję z historii: zapisuje jej stan jako bieżący (nowa wersja quizu i nowa pozycja historii,
 * więc przywrócenie też da się cofnąć). Pliki, których już nie ma, są pomijane (obrazek znika, pytanie
 * audio wraca bez pliku) – historia trzyma pliki przy życiu (`referencedIds`), więc to rzadki przypadek.
 */
export function restoreRevision(user: User, quizId: string, revisionId: string): { error: ErrKey } | { ok: true; version: number } {
	return db.transaction((tx) => {
		if (!canEdit(quizAccess(user, quizId))) return { error: 'noEditRights' as ErrKey };
		const rev = tx.select().from(schema.quizRevisions).where(and(eq(schema.quizRevisions.id, revisionId), eq(schema.quizRevisions.quizId, quizId))).get();
		const cur = tx.select({ updatedAt: schema.quizzes.updatedAt }).from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get();
		if (!rev || !cur) return { error: 'revisionNotFound' as ErrKey };
		const d = rev.data;
		const wanted = new Set<string>();
		for (const m of JSON.stringify(d).matchAll(/med_[A-Za-z0-9_-]{10,20}/g)) wanted.add(m[0]);
		const present = new Set(wanted.size ? tx.select({ id: schema.media.id }).from(schema.media).where(inArray(schema.media.id, [...wanted])).all().map((m) => m.id) : []);
		const keep = (id: string | null | undefined) => (id && present.has(id) ? id : null);
		const themeId = d.themeId && tx.select({ id: schema.themes.id }).from(schema.themes).where(eq(schema.themes.id, d.themeId)).get() ? d.themeId : defaultThemeId();
		const settings = { ...d.settings };
		for (const key of ['podiumAudio', 'musicAudio'] as const) {
			const a = settings[key];
			if (a && (!present.has(a.mediaId) || (a.clipMediaId && !present.has(a.clipMediaId)))) settings[key] = null;
		}
		const updatedAt = new Date(Math.max(Date.now(), cur.updatedAt.getTime() + 1));
		ensureBaselineRevision(tx, quizId);
		tx.update(schema.quizzes).set({ title: d.title, description: d.description, themeId, locale: d.locale, settings, updatedAt }).where(eq(schema.quizzes.id, quizId)).run();
		tx.delete(schema.questions).where(eq(schema.questions.quizId, quizId)).run();
		for (const [position, q] of d.questions.entries()) {
			let data = q.data;
			if (data.type === 'audio' && (!present.has(data.audioMediaId) || (data.clipMediaId && !present.has(data.clipMediaId)))) {
				const { clipMediaId: _c, ...rest } = data;
				data = { ...rest, audioMediaId: present.has(data.audioMediaId) ? data.audioMediaId : '' };
			}
			if ((data.type === 'choice' || data.type === 'poll') && data.images) data = { ...data, images: data.images.map((im) => keep(im)) };
			tx.insert(schema.questions)
				.values({ id: newId('qst'), quizId, position, type: q.type as QuestionData['type'], prompt: q.prompt, promptTranslation: q.promptTranslation, imageMediaId: keep(q.imageMediaId), timeLimit: q.timeLimit, pointsMultiplier: q.pointsMultiplier, data })
				.run();
		}
		recordRevision(tx, quizId, user.id, updatedAt, rev.updatedAt.getTime(), undefined);
		return { ok: true as const, version: updatedAt.getTime() };
	});
}

// ── Gotowość do gry ──────────────────────────────────────────────────────

/**
 * Zapis przyjmuje szkice (niekompletne pytania). Przed startem gry sprawdzamy, czy każde pytanie jest
 * gotowe – tymi samymi regułami co dawniej przy zapisie, plus wycięty fragment audio.
 * Zwraca numer pytania (od 1) i klucz komunikatu albo null, gdy wszystko gra.
 */
export function quizReadyProblem(quizId: string): { n: number; key: ErrKey } | null {
	const loaded = loadQuiz(quizId);
	if (!loaded) return null;
	for (const [i, q] of loaded.questions.entries()) {
		const parsed = questionSchema.safeParse({
			type: q.type,
			prompt: q.prompt,
			promptTranslation: q.promptTranslation,
			imageMediaId: q.imageMediaId,
			timeLimit: q.timeLimit,
			pointsMultiplier: q.pointsMultiplier,
			data: q.data
		});
		if (!parsed.success) {
			const msg = parsed.error.issues[0].message;
			return { n: i + 1, key: (msg in panelErrKeys ? msg : 'invalid') as ErrKey };
		}
		const d = q.data;
		if (d.type === 'audio' && !d.clipMediaId) {
			const m = d.audioMediaId ? db.select({ durationMs: schema.media.durationMs }).from(schema.media).where(eq(schema.media.id, d.audioMediaId)).get() : null;
			return { n: i + 1, key: (!m ? 'chooseAudio' : m.durationMs && d.endMs > m.durationMs + 500 ? 'clipBeyond' : 'clipCut') as ErrKey };
		}
	}
	return null;
}

export function loadQuiz(quizId: string) {
	const quiz = db.select().from(schema.quizzes).where(eq(schema.quizzes.id, quizId)).get();
	if (!quiz) return null;
	const questions = db.select().from(schema.questions).where(eq(schema.questions.quizId, quizId)).orderBy(asc(schema.questions.position)).all();
	return { quiz, questions };
}

// ── Migawka do gry ───────────────────────────────────────────────────────

export function themeView(themeId: string | null) {
	const t =
		(themeId && db.select().from(schema.themes).where(eq(schema.themes.id, themeId)).get()) ||
		db.select().from(schema.themes).where(eq(schema.themes.isDefault, true)).get();
	if (!t) return null;
	return { name: t.name, style: t.style, colors: t.colors, headingFont: t.headingFont, logoUrl: mediaUrl(t.logoLight), logoDarkUrl: mediaUrl(t.logoDark), decor: t.decor };
}

/** Do gry: zamiast identyfikatorów plików tylko adresy gotowych fragmentów (podium, muzyka). */
function podiumSettings(s: QuizSettings) {
	const { podiumAudio, musicAudio, ...rest } = s;
	const podiumUrl = s.podiumSound === 'custom' ? mediaUrl(podiumAudio?.clipMediaId ?? null) : null;
	const musicUrl = s.music === 'custom' ? mediaUrl(musicAudio?.clipMediaId ?? null) : null;
	return {
		...rest,
		podiumSound: s.podiumSound === 'custom' && !podiumUrl ? 'fanfare' : s.podiumSound,
		podiumUrl,
		music: s.music === 'custom' && !musicUrl ? 'background' : ((LEGACY_MUSIC[s.music as string] ?? s.music) as MusicKind),
		musicUrl
	};
}

export function buildSnapshot(quizId: string) {
	const loaded = loadQuiz(quizId);
	if (!loaded) return null;
	const { quiz, questions } = loaded;
	const blockedWords = db.select({ word: schema.blockedWords.word }).from(schema.blockedWords).all().map((w) => w.word);
	return {
		quizId: quiz.id,
		title: quiz.title,
		locale: quiz.locale,
		settings: podiumSettings({ ...DEFAULT_QUIZ_SETTINGS, ...quiz.settings }),
		theme: themeView(quiz.themeId),
		blockedWords,
		questions: questions.map((q) => {
			const d = q.data;
			return {
				id: q.id,
				type: q.type,
				prompt: q.prompt,
				promptTranslation: q.promptTranslation,
				imageUrl: mediaUrl(q.imageMediaId),
				timeLimit: q.timeLimit,
				multiplier: q.pointsMultiplier,
				data:
					d.type === 'audio'
						? { ...d, clipUrl: mediaUrl(d.clipMediaId ?? null), revealUrl: d.revealEndMs ? `${mediaUrl(d.audioMediaId)}#t=${d.startMs / 1000},${d.revealEndMs / 1000}` : null }
						: d
			};
		})
	};
}
