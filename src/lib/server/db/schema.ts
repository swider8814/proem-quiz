import { sqliteTable, text, integer, primaryKey, index } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

const now = sql`(unixepoch() * 1000)`;
const createdAt = () => integer('created_at', { mode: 'timestamp_ms' }).notNull().default(now);

// ── Konta ────────────────────────────────────────────────────────────────

export const users = sqliteTable('users', {
	id: text('id').primaryKey(),
	email: text('email').notNull().unique(),
	name: text('name').notNull(),
	passwordHash: text('password_hash'), // null = zaproszenie jeszcze nie przyjęte
	role: text('role', { enum: ['admin', 'author'] }).notNull().default('author'),
	locale: text('locale', { enum: ['pl', 'en', 'uk'] }).notNull().default('pl'),
	totpSecret: text('totp_secret'), // szyfrowany AES-GCM kluczem z env
	totpEnabled: integer('totp_enabled', { mode: 'boolean' }).notNull().default(false),
	totpLastStep: integer('totp_last_step'), // ochrona przed ponownym użyciem tego samego kodu
	disabled: integer('disabled', { mode: 'boolean' }).notNull().default(false),
	// Widoczne tylko dla admina (lista użytkowników). lastSeenAt: aktywność w panelu przy pełnej sesji,
	// zapisywana najwyżej raz na 15 min (hooks.server.ts); lastLoginAt: ostatnie pełne logowanie (po 2FA).
	lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }),
	lastLoginAt: integer('last_login_at', { mode: 'timestamp_ms' }),
	// Identyfikatory przewodników (TOUR_IDS), które użytkownik już zobaczył albo pominął.
	seenTours: text('seen_tours', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
	// Admin wybrany w Ustawieniach jako odbiorca maili o nowych zgłoszeniach (nikt wybrany = wszyscy aktywni admini).
	supportMail: integer('support_mail', { mode: 'boolean' }).notNull().default(false),
	createdAt: createdAt()
});

export const recoveryCodes = sqliteTable(
	'recovery_codes',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		codeHash: text('code_hash').notNull(),
		usedAt: integer('used_at', { mode: 'timestamp_ms' })
	},
	(t) => [index('recovery_user_idx').on(t.userId)]
);

export const sessions = sqliteTable(
	'sessions',
	{
		id: text('id').primaryKey(), // sha256 tokenu z ciasteczka
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		// false = hasło OK, ale czeka na kod TOTP
		mfaPassed: integer('mfa_passed', { mode: 'boolean' }).notNull().default(false),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
		ip: text('ip'),
		userAgent: text('user_agent'),
		createdAt: createdAt()
	},
	(t) => [index('sessions_user_idx').on(t.userId)]
);

export const invites = sqliteTable('invites', {
	id: text('id').primaryKey(), // sha256 tokenu z linku
	// invite = aktywacja konta (link od admina), reset = reset hasła (link z e-maila, ważny 1 h)
	purpose: text('purpose', { enum: ['invite', 'reset'] }).notNull().default('invite'),
	userId: text('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
	usedAt: integer('used_at', { mode: 'timestamp_ms' })
});

// ── Motywy ───────────────────────────────────────────────────────────────

export type ThemeColors = {
	background: string;
	surface: string;
	text: string;
	accent: string;
	answers: [string, string, string, string];
};

export const THEME_STYLES = ['poster', 'vivid', 'calm'] as const;
export type ThemeStyle = (typeof THEME_STYLES)[number];

export const THEME_DECORS = ['none', 'snow'] as const;
export type ThemeDecor = (typeof THEME_DECORS)[number];

export const themes = sqliteTable('themes', {
	id: text('id').primaryKey(),
	slug: text('slug').notNull().unique(),
	name: text('name').notNull(),
	// Styl = układ i charakter ekranów (C plakatowy / A kolorowy / B jasny). Kolory/logo nadpisują go.
	style: text('style', { enum: THEME_STYLES }).notNull().default('poster'),
	logoLight: text('logo_light'), // media id
	logoDark: text('logo_dark'),
	colors: text('colors', { mode: 'json' }).$type<ThemeColors>().notNull(),
	headingFont: text('heading_font').notNull().default('Inter'),
	// Dekoracja ekranów gry (np. padający śnieg w motywie świątecznym).
	decor: text('decor', { enum: THEME_DECORS }).notNull().default('none'),
	background: text('background'), // media id lub CSS gradient
	jingleMediaId: text('jingle_media_id'),
	lobbyMusicMediaId: text('lobby_music_media_id'),
	isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
	createdAt: createdAt()
});

// ── Quizy ────────────────────────────────────────────────────────────────

export const PODIUM_SOUNDS = ['fanfare', 'triumph', 'drumroll', 'custom', 'none'] as const;
export type PodiumSound = (typeof PODIUM_SOUNDS)[number];

// Wbudowane nagrania w static/sounds/music-*.mp3; „calm”/„upbeat” to dawne nazwy (zamieniane przy zapisie).
export const MUSIC_KINDS = ['lounge', 'elevator', 'background', 'onhold', 'christmas', 'custom', 'none'] as const;
export const LEGACY_MUSIC: Record<string, MusicKind> = { calm: 'background', upbeat: 'lounge' };
export type MusicKind = (typeof MUSIC_KINDS)[number];
/** Własny dźwięk: plik + zakres; clipMediaId = wycięty i wyrównany głośnościowo fragment (liczy serwer). */
export type CustomAudio = { mediaId: string; startMs: number; endMs: number; clipMediaId?: string };

export type QuizSettings = {
	defaultTimeLimit: number; // sekundy
	countdown: number; // odliczanie przed każdym pytaniem w sekundach, 0 = bez odliczania
	podiumSound: PodiumSound; // dźwięk przy 1. miejscu na podium
	/** Plansza na koniec gry (ekran TV): 10 = podium i miejsca 4–10, 3 = tylko podium. */
	podiumPlaces: 3 | 10;
	/** Własny dźwięk na podium: plik + zakres; clipMediaId = wycięty i wyrównany głośnościowo fragment. */
	podiumAudio: CustomAudio | null;
	music: MusicKind; // muzyka w tle
	musicAudio: CustomAudio | null; // własna muzyka (pętla)
	musicLobby: boolean; // muzyka w poczekalni
	musicQuestions: boolean; // muzyka w trakcie odliczania i pytań (bez pytań audio)
	streakBonus: boolean;
	nicknameMode: 'random-or-custom' | 'random-only' | 'custom-only';
	avatars: boolean; // gracze wybierają postać (zwierzątko) przy dołączaniu
	teamMode: boolean;
	teamTalk: number; // tryb drużynowy: sekundy na naradę przed odpowiedzią (0–30)
	shuffleQuestions: boolean; // losowa kolejność pytań w każdej grze (slajdy zostają na miejscu)
	shuffleAnswers: boolean; // losowa kolejność odpowiedzi ABCD
	lateJoin: boolean; // dołączanie po starcie gry
	phoneAnswerText: boolean; // tekst odpowiedzi na telefonie (nie tylko kształty)
	playerLanguage: boolean; // gracz może zmienić język napisów na telefonie (pytania zostają w języku quizu)
};

export const DEFAULT_QUIZ_SETTINGS: QuizSettings = {
	defaultTimeLimit: 20,
	countdown: 5,
	podiumSound: 'fanfare',
	podiumPlaces: 10,
	podiumAudio: null,
	music: 'background',
	musicAudio: null,
	musicLobby: true,
	musicQuestions: true,
	streakBonus: true,
	nicknameMode: 'random-or-custom',
	avatars: true,
	teamMode: false,
	teamTalk: 10,
	shuffleQuestions: false,
	shuffleAnswers: false,
	lateJoin: true,
	phoneAnswerText: true,
	playerLanguage: true
};

export const quizzes = sqliteTable(
	'quizzes',
	{
		id: text('id').primaryKey(),
		ownerId: text('owner_id')
			.notNull()
			.references(() => users.id),
		title: text('title').notNull(),
		description: text('description'),
		themeId: text('theme_id').references(() => themes.id),
		locale: text('locale', { enum: ['pl', 'en', 'uk'] }).notNull().default('pl'),
		settings: text('settings', { mode: 'json' }).$type<QuizSettings>().notNull(),
		createdAt: createdAt(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().default(now)
	},
	(t) => [index('quizzes_owner_idx').on(t.ownerId)]
);

export const quizShares = sqliteTable(
	'quiz_shares',
	{
		quizId: text('quiz_id')
			.notNull()
			.references(() => quizzes.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		permission: text('permission', { enum: ['host', 'edit'] }).notNull()
	},
	(t) => [primaryKey({ columns: [t.quizId, t.userId] })]
);

export const media = sqliteTable('media', {
	id: text('id').primaryKey(),
	ownerId: text('owner_id').references(() => users.id),
	kind: text('kind', { enum: ['audio', 'image'] }).notNull(),
	originalName: text('original_name').notNull(),
	file: text('file').notNull(), // ścieżka względna w DATA_DIR/media
	durationMs: integer('duration_ms'),
	sizeBytes: integer('size_bytes').notNull(),
	createdAt: createdAt()
});

export type QuestionType = 'choice' | 'truefalse' | 'audio' | 'text' | 'order' | 'poll' | 'slider' | 'slide';
// Pytanie "z obrazkiem" to dowolny typ z ustawionym imageMediaId.
// imageReveal: obrazek odsłaniany stopniowo na ekranie prowadzącego (choice, truefalse, text, slider).
// imageRevealGrid: rozmiar siatki – small 4×3, medium 6×4, large 8×6 (brak pola = large, stare pytania).
export type ImageRevealGrid = 'small' | 'medium' | 'large';

/** Wyjaśnienie poprawnej odpowiedzi (#126) – pokazywane dopiero w fazie reveal. Ankieta i slajd go nie mają. */
export type QuestionExplanation = { explanation?: string | null; explanationTranslation?: string | null };

export type QuestionData = (
	| { type: 'choice'; answers: string[]; correct: number[]; images?: (string | null)[]; alts?: (string | null)[]; imageReveal?: boolean; imageRevealGrid?: ImageRevealGrid } // images: obrazek odpowiedzi (podpis może być pusty); alts: opis obrazka dla czytnika ekranu
	| { type: 'truefalse'; correct: boolean | null; thumbs?: boolean; imageReveal?: boolean; imageRevealGrid?: ImageRevealGrid } // correct: null = szkic bez wybranej odpowiedzi; thumbs: kciuk w górę/w dół zamiast słów
	| {
			type: 'audio';
			answers: string[];
			correct: number[];
			audioMediaId: string;
			clipMediaId?: string; // wycięty fragment
			startMs: number;
			endMs: number;
			loop: boolean;
			revealEndMs?: number; // dłuższy fragment po odpowiedzi
	  }
	| { type: 'text'; accepted: string[]; typoTolerance: 0 | 1 | 2; imageReveal?: boolean; imageRevealGrid?: ImageRevealGrid }
	| { type: 'order'; items: string[]; partialCredit: boolean }
	| { type: 'poll'; answers: string[]; images?: (string | null)[]; alts?: (string | null)[] } // ankieta: bez poprawnej odpowiedzi i punktów
	| { type: 'slider'; min: number; max: number; step: number; correct: number; margin: 'none' | 'low' | 'medium' | 'high'; unit?: string; unitPosition?: 'after-space' | 'after' | 'before-space' | 'before'; imageReveal?: boolean; imageRevealGrid?: ImageRevealGrid }
	| { type: 'slide'; text: string } // slajd: tytuł (prompt) + tekst + obrazek, bez odpowiedzi
) & QuestionExplanation;

export const questions = sqliteTable(
	'questions',
	{
		id: text('id').primaryKey(),
		quizId: text('quiz_id')
			.notNull()
			.references(() => quizzes.id, { onDelete: 'cascade' }),
		position: integer('position').notNull(),
		type: text('type', { enum: ['choice', 'truefalse', 'audio', 'text', 'order', 'poll', 'slider', 'slide'] }).notNull(),
		prompt: text('prompt').notNull(),
		promptTranslation: text('prompt_translation'), // opcjonalny 2. wiersz (np. EN + PL)
		imageMediaId: text('image_media_id').references(() => media.id),
		timeLimit: integer('time_limit').notNull().default(20),
		pointsMultiplier: integer('points_multiplier').notNull().default(1), // 0, 1, 2
		data: text('data', { mode: 'json' }).$type<QuestionData>().notNull()
	},
	(t) => [index('questions_quiz_idx').on(t.quizId, t.position)]
);

// ── Moderacja nicków ─────────────────────────────────────────────────────

export const blockedWords = sqliteTable('blocked_words', {
	word: text('word').primaryKey(),
	addedBy: text('added_by').references(() => users.id),
	createdAt: createdAt()
});

// ── Ustawienia aplikacji (klucz → wartość) ──────────────────────────────

export const appSettings = sqliteTable('app_settings', {
	key: text('key').primaryKey(), // np. 'org_name', 'org_logo_media_id'
	value: text('value').notNull()
});

// ── Prośby o dostęp (#262) ──────────────────────────────────────────────
// Osoba z dozwolonej domeny prosi o konto w panelu, admin zatwierdza ręcznie. E-mail zapisany małymi literami.
// ip: do limitów i diagnozy. Prośby starsze niż 30 dni są usuwane. Logika: src/lib/server/access-requests.ts.

export const accessRequests = sqliteTable(
	'access_requests',
	{
		id: text('id').primaryKey(),
		email: text('email').notNull().unique(),
		name: text('name').notNull(),
		locale: text('locale', { enum: ['pl', 'en', 'uk'] }).notNull().default('pl'),
		ip: text('ip'),
		createdAt: createdAt()
	},
	(t) => [index('access_requests_created_idx').on(t.createdAt)]
);

/** Raport z rozegranej gry: nick, miejsce i punkty graczy + zbiorcze statystyki pytań. Bez przebiegu odpowiedzi graczy; usuwany po 90 dniach. */
export type GameReportData = {
	teamMode: boolean;
	questions: { prompt: string; type: string; answered: number; correct: number; wrong: number; avgMs: number | null }[];
	players: { nick: string; score: number; rank: number }[];
};

export const gameReports = sqliteTable(
	'game_reports',
	{
		id: text('id').primaryKey(),
		quizId: text('quiz_id')
			.notNull()
			.references(() => quizzes.id, { onDelete: 'cascade' }),
		hostId: text('host_id'),
		title: text('title').notNull(),
		playerCount: integer('player_count').notNull(),
		startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull(),
		endedAt: integer('ended_at', { mode: 'timestamp_ms' }).notNull(),
		data: text('data', { mode: 'json' }).$type<GameReportData>().notNull(),
		createdAt: createdAt()
	},
	(t) => [index('game_reports_quiz_idx').on(t.quizId, t.endedAt)]
);

// ── Trwałe statystyki (#283) ────────────────────────────────────────────
// Dane pod roczne podsumowania. Bez kluczy obcych: wpisy zostają po usunięciu raportu, quizu, motywu i konta
// i nie obejmuje ich sprzątanie raportów po 90 dniach. Tylko liczby zbiorcze – bez nicków, wyników i miejsc graczy.
// Logika: src/lib/server/game-stats.ts.

/** Jedna rozegrana gra (ta sama, dla której powstał raport; id = id raportu). */
export const gameStats = sqliteTable(
	'game_stats',
	{
		id: text('id').primaryKey(),
		hostId: text('host_id'),
		quizId: text('quiz_id'),
		ownerId: text('owner_id'), // autor quizu w chwili gry
		quizTitle: text('quiz_title').notNull(),
		locale: text('locale'),
		themeId: text('theme_id'),
		themeSlug: text('theme_slug'),
		startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull(),
		endedAt: integer('ended_at', { mode: 'timestamp_ms' }).notNull(),
		playerCount: integer('player_count').notNull(),
		teamMode: integer('team_mode', { mode: 'boolean' }).notNull().default(false),
		/** Rozegrane pozycje quizu (pytania i slajdy) i ich liczba według typu, np. {"audio":3,"choice":7}. */
		questionCount: integer('question_count').notNull(),
		questionTypes: text('question_types', { mode: 'json' }).$type<Record<string, number>>().notNull(),
		answerCount: integer('answer_count').notNull(),
		correctCount: integer('correct_count').notNull(),
		wrongCount: integer('wrong_count').notNull(),
		avgAnswerMs: integer('avg_answer_ms'),
		createdAt: createdAt()
	},
	(t) => [index('game_stats_ended_idx').on(t.endedAt), index('game_stats_owner_idx').on(t.ownerId, t.endedAt)]
);

export const QUIZ_EVENT_TYPES = ['created', 'deleted'] as const;

/** Utworzenie (także kopia) i usunięcie quizu. userId = autor quizu. */
export const quizEvents = sqliteTable(
	'quiz_events',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		quizId: text('quiz_id').notNull(),
		userId: text('user_id'),
		type: text('type', { enum: QUIZ_EVENT_TYPES }).notNull(),
		createdAt: createdAt()
	},
	(t) => [index('quiz_events_quiz_idx').on(t.quizId, t.type), index('quiz_events_created_idx').on(t.createdAt)]
);

// ── Publikacja podsumowania roku (#296) ─────────────────────────────────
// Data podsumowania roku: app_settings 'summary_date_<rok>', przełącznik „Udostępnij autorom” (#302): 'summary_share_<rok>'.
// Logika: src/lib/server/summary-publish.ts.
// Bez kluczy obcych: migawka i zapis wysyłki zostają po usunięciu konta, quizu i gry.

/** Liczby zapisane w chwili publikacji: userId = autor, null = cała aplikacja. Opublikowany rok czyta tylko migawkę. */
export const summarySnapshots = sqliteTable(
	'summary_snapshots',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		year: integer('year').notNull(),
		userId: text('user_id'),
		/** Wersja kodu liczenia (SUMMARY_DATA_VERSION) i rok wydania wyglądu (editions/index.ts) w chwili publikacji. */
		dataVersion: integer('data_version').notNull(),
		edition: integer('edition').notNull(),
		data: text('data', { mode: 'json' }).notNull(),
		createdAt: createdAt()
	},
	(t) => [index('summary_snapshots_year_idx').on(t.year, t.userId)]
);

/** Mail o podsumowaniu roku – jeden na użytkownika i rok. 'pending' → 'sending' → 'sent' / 'failed'; po restarcie wysyłamy tylko 'pending'.
 * sent_at: przy 'sent' – chwila wysłania, przy 'sending' – początek próby (#302: przerwane po 10 min można wysłać ponownie). */
export const summaryMails = sqliteTable(
	'summary_mails',
	{
		year: integer('year').notNull(),
		userId: text('user_id').notNull(),
		status: text('status', { enum: ['pending', 'sending', 'sent', 'failed'] }).notNull().default('pending'),
		sentAt: integer('sent_at', { mode: 'timestamp_ms' }),
		createdAt: createdAt()
	},
	(t) => [primaryKey({ columns: [t.year, t.userId] })]
);

/** Belka „Twoje podsumowanie jest gotowe” w panelu (#297): kiedy autor obejrzał podsumowanie roku i kiedy schował belkę. */
export const summaryViews = sqliteTable(
	'summary_views',
	{
		year: integer('year').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		seenAt: integer('seen_at', { mode: 'timestamp_ms' }),
		hiddenAt: integer('hidden_at', { mode: 'timestamp_ms' })
	},
	(t) => [primaryKey({ columns: [t.year, t.userId] })]
);

// ── Historia wersji quizu ───────────────────────────────────────────────
// Stan quizu PO zapisie (tytuł, ustawienia, pytania). Autozapisy tej samej osoby w ciągu kilku minut
// łączą się w jedną wersję (aktualizowana jest ostatnia), żeby historia nie puchła od zapisów co parę sekund.
// Przywrócenie wersji = zwykły zapis jej stanu (powstaje nowa wersja, więc i przywrócenie da się cofnąć).

export type QuizRevisionData = {
	title: string;
	description: string | null;
	themeId: string | null;
	locale: 'pl' | 'en' | 'uk';
	settings: QuizSettings;
	questions: {
		type: string;
		prompt: string;
		promptTranslation: string | null;
		imageMediaId: string | null;
		timeLimit: number;
		pointsMultiplier: number;
		data: QuestionData;
	}[];
};

export const quizRevisions = sqliteTable(
	'quiz_revisions',
	{
		id: text('id').primaryKey(),
		quizId: text('quiz_id')
			.notNull()
			.references(() => quizzes.id, { onDelete: 'cascade' }),
		userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
		/** Wersja quizu (updatedAt w ms) po ostatnim zapisie, który trafił do tej pozycji historii. */
		version: integer('version').notNull(),
		/** Pozycja powstała z przywrócenia starszej wersji (data tamtej wersji w ms). */
		restoredFrom: integer('restored_from'),
		questionCount: integer('question_count').notNull(),
		data: text('data', { mode: 'json' }).$type<QuizRevisionData>().notNull(),
		createdAt: createdAt(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().default(now)
	},
	(t) => [index('quiz_revisions_quiz_idx').on(t.quizId, t.updatedAt)]
);

// ── Foldery quizów ───────────────────────────────────────────────────────
// Foldery są prywatne dla każdego użytkownika: autor układa po swojemu także quizy, które ktoś mu
// udostępnił. Quiz jest w co najwyżej jednym folderze danego użytkownika. Usunięcie folderu nie usuwa quizów.

export const quizFolders = sqliteTable(
	'quiz_folders',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		createdAt: createdAt()
	},
	(t) => [index('quiz_folders_user_idx').on(t.userId)]
);

export const quizFolderItems = sqliteTable(
	'quiz_folder_items',
	{
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		quizId: text('quiz_id')
			.notNull()
			.references(() => quizzes.id, { onDelete: 'cascade' }),
		folderId: text('folder_id')
			.notNull()
			.references(() => quizFolders.id, { onDelete: 'cascade' })
	},
	(t) => [primaryKey({ columns: [t.userId, t.quizId] }), index('quiz_folder_items_folder_idx').on(t.folderId)]
);

// ── Zgłoszenia (błędy, pomysły, pytania do admina) ──────────────────────
// Numer zgłoszenia = id (rośnie). Po usunięciu konta autora zgłoszenie zostaje z authorId = null
// („usunięty użytkownik”). Logika i walidacja: src/lib/server/support.ts.

export const SUPPORT_KINDS = ['bug', 'idea', 'question'] as const;
export type SupportKind = (typeof SUPPORT_KINDS)[number];
export const SUPPORT_STATUSES = ['new', 'in_progress', 'closed'] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
export const SUPPORT_EVENT_ACTIONS = ['created', 'status', 'reply', 'mail'] as const;
export const SUPPORT_MESSAGE_ROLES = ['admin', 'reporter'] as const;
export type SupportMessageRole = (typeof SUPPORT_MESSAGE_ROLES)[number];
export type SupportEventAction = (typeof SUPPORT_EVENT_ACTIONS)[number];
/** Dane techniczne (przeglądarka, adres strony, wersja…) – płaski obiekt, przycięty przez support.ts. */
export type SupportTech = Record<string, string | number | boolean | null>;

export const supportTickets = sqliteTable(
	'support_tickets',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
		kind: text('kind', { enum: SUPPORT_KINDS }).notNull(),
		title: text('title').notNull(),
		body: text('body').notNull(),
		status: text('status', { enum: SUPPORT_STATUSES }).notNull().default('new'),
		adminReply: text('admin_reply'),
		onBehalfOfPlayer: integer('on_behalf_of_player', { mode: 'boolean' }).notNull().default(false),
		pin: text('pin'),
		quizId: text('quiz_id').references(() => quizzes.id, { onDelete: 'set null' }),
		tech: text('tech', { mode: 'json' }).$type<SupportTech>(),
		// Zrzut ekranu (opcjonalny); plik usuwany razem ze zgłoszeniem.
		screenshotMediaId: text('screenshot_media_id').references(() => media.id, { onDelete: 'set null' }),
		createdAt: createdAt(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().default(now),
		closedAt: integer('closed_at', { mode: 'timestamp_ms' })
	},
	(t) => [index('support_tickets_status_idx').on(t.status, t.createdAt), index('support_tickets_author_idx').on(t.authorId)]
);

/** Historia zgłoszenia: kto, co i kiedy (detail: nowy status albo adres, na który wysłano e-mail). */
export const supportTicketEvents = sqliteTable(
	'support_ticket_events',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		ticketId: integer('ticket_id')
			.notNull()
			.references(() => supportTickets.id, { onDelete: 'cascade' }),
		actorId: text('actor_id').references(() => users.id, { onDelete: 'set null' }),
		action: text('action', { enum: SUPPORT_EVENT_ACTIONS }).notNull(),
		detail: text('detail'),
		createdAt: createdAt()
	},
	(t) => [index('support_ticket_events_ticket_idx').on(t.ticketId)]
);

// Rozmowa w zgłoszeniu (#250): wiadomości admina i zgłaszającego, od najstarszej. role zapisana przy wysłaniu
// (późniejsza zmiana roli konta nie przestawia starych wiadomości). author_id = null: konto usunięte.
export const supportMessages = sqliteTable(
	'support_messages',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		ticketId: integer('ticket_id')
			.notNull()
			.references(() => supportTickets.id, { onDelete: 'cascade' }),
		authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
		role: text('role', { enum: SUPPORT_MESSAGE_ROLES }).notNull(),
		body: text('body').notNull(),
		createdAt: createdAt()
	},
	(t) => [index('support_messages_ticket_idx').on(t.ticketId)]
);
