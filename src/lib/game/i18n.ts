// Teksty ekranów gry (gracz + prowadzący) w języku quizu.
export type Locale = 'pl' | 'en' | 'uk';

/**
 * Odmiana liczebników („1 gracz, 2 gracze, 5 graczy”). Formy w kolejności: one, few, many
 * (dla angielskiego few/many = other). Intl.PluralRules zna reguły polskie i ukraińskie.
 */
const forms = (locale: Locale, f: [one: string, few: string, many: string]) => (n: number) => {
	const r = new Intl.PluralRules(locale).select(n);
	return r === 'one' ? f[0] : r === 'few' ? f[1] : f[2];
};

/** Angielski liczebnik porządkowy: 1st, 2nd, 3rd, 4th, 11th–13th, 21st, 22nd… */
const ordinalEn = (n: number) => {
	const tens = n % 100, ones = n % 10;
	const suffix = tens >= 11 && tens <= 13 ? 'th' : ones === 1 ? 'st' : ones === 2 ? 'nd' : ones === 3 ? 'rd' : 'th';
	return `${n}${suffix}`;
};

const pl = {
	enterPin: 'Wpisz PIN gry',
	pinHint: 'PIN widać na ekranie prowadzącego',
	go: 'Dalej',
	join: 'Dołącz do gry',
	yourNick: 'Twój nick',
	teamName: 'Nazwa drużyny',
	drawAgain: 'Wylosuj inny',
	ownNick: 'Wpisz własny nick',
	youAreIn: 'Jesteś w grze!',
	waitForStart: 'Patrz na ekran – zaraz zaczynamy.',
	/** Poczekalnia na telefonie: pod postacią i nickiem gracza (drużyny). */
	seenByHost: 'Tak widzi Cię prowadzący',
	seenByHostTeam: 'Tak widzi Was prowadzący',
	question: 'Pytanie',
	of: 'z',
	getReady: 'Przygotuj się…',
	/** Plakietka mnożnika punktów (×2 / ×0): projektor pełny tekst, telefon krótszy. */
	doublePoints: 'Podwójne punkty',
	doublePointsShort: 'punkty',
	noPoints: 'Bez punktów',
	answerSent: 'Odpowiedź wysłana!',
	orderSent: 'Kolejność wysłana!',
	waitOthers: 'Czekamy na pozostałych…',
	correct: 'Dobrze!',
	wrong: 'Niestety źle',
	missed: 'Czas minął',
	/** Pod „Niestety źle” / „Czas minął” w fazie wyników. */
	goodAnswer: (a: string) => `Dobra odpowiedź: ${a}`,
	goodAnswerOnScreen: 'Dobra odpowiedź na ekranie',
	/** Skrót „punkty” po liczbie (po polsku „pkt” bez odmiany; EN pt/pts, UK бал/бали/балів). */
	points: (_n: number) => 'pkt',
	streak: 'Seria',
	bonus: 'bonus',
	/** Ekran gracza między pytaniami i na końcu: „Twoje miejsce / 3 z 51”, liczba bez kropki. */
	yourPlace: 'Twoje miejsce',
	ofPlayers: (n: number) => `z ${n}`,
	youAre: 'Jesteś na',
	atPlace: (n: number) => `Jesteś na ${n}. miejscu`,
	/** n – strata do gracza wyżej, s – ta sama liczba sformatowana do wyświetlenia. */
	toMoveUp: (n: number, s: string = String(n)) => `Brakuje ${s} pkt do awansu`,
	tied: 'Remis z graczem wyżej',
	leader: 'Prowadzisz!',
	/** Zmiana miejsca na telefonie między pytaniami: awans i (neutralnie) poprzednie miejsce. */
	movedUp: (n: number) => `W górę o ${n} ${forms('pl', ['miejsce', 'miejsca', 'miejsc'])(n)}`,
	wasPlace: (n: number) => `Wcześniej ${n}. miejsce`,
	gameOver: 'Koniec gry!',
	thanks: 'Dziękujemy za wspólną zabawę',
	/** Koniec gry, zanim ekran pokaże 1. miejsce (#274): telefon nie zdradza miejsca. */
	watchScreen: 'Patrz na ekran!',
	resultsSoon: 'Zaraz poznasz wyniki',
	topAndYou: 'Ranking',
	showAll: (n: number) => `Pokaż wszystkich (${n})`,
	hideAll: 'Zwiń listę',
	you: 'Ty',
	true: 'Prawda',
	false: 'Fałsz',
	typeAnswer: 'Wpisz odpowiedź',
	send: 'Wyślij',
	tapInOrder: 'Dotykaj w poprawnej kolejności',
	reset: 'Od nowa',
	dragToOrder: 'Przeciągnij elementy albo użyj strzałek',
	members: 'Członkowie drużyny (opcjonalnie)',
	memberName: (n: number) => `Imię ${n}`,
	addMember: 'dodaj osobę',
	teamTalk: 'Naradźcie się!',
	pickAvatar: 'Wybierz postać',
	/** Nazwy postaci w kolejności AVATAR_ART – dla czytnika ekranu zamiast numeru. */
	avatarNames: ['kot', 'pies', 'miś', 'królik', 'lis', 'sowa', 'pingwin', 'żaba', 'świnka', 'lew', 'myszka', 'kurczak', 'panda', 'koala', 'tygrys', 'krowa', 'owca', 'jeż', 'wiewiórka', 'szop', 'małpka', 'słoń', 'wilk', 'kaczuszka'],
	average: 'Średnia odpowiedzi',
	closeEnough: (n: number) => `Blisko lub dokładnie: ${n}`,
	voted: 'Dziękujemy za głos!',
	/** Ankieta w fazie wyników: jedno podziękowanie wystarczy (po głosie), tu tylko gdzie patrzeć. */
	pollResults: 'Wyniki ankiety są na ekranie',
	noVote: 'Tym razem bez Twojego głosu',
	yourAnswer: 'Twoja odpowiedź',
	/** Nad suwakiem, dopóki gracz go nie ruszy (środek zakresu to nie gotowa odpowiedź). */
	moveSlider: 'Przesuń suwak',
	slideLook: 'Patrz na ekran',
	moveUp: 'Wyżej',
	moveDown: 'Niżej',
	stayInGame: 'Nadal grasz! Przycisk ‚Wstecz’ nie wyrzuca z gry.',
	rejoinHint: 'Rozłączyło Cię? Zeskanuj kod – wrócisz z punktami.',
	disconnected: (n: number) => `Rozłączeni: ${n}`,
	lookAtScreen: 'Odpowiedzi widać na ekranie prowadzącego',
	lookAtImage: 'Patrz na ekran – obrazek się odsłania!',
	kicked: 'Prowadzący usunął Cię z gry.',
	fixName: 'Prowadzący prosi o poprawienie nazwy.',
	fixNameBtn: 'Popraw nazwę',
	joinClosed: 'Dołączanie zamknięte',
	replaced: 'Grasz teraz na innym urządzeniu.',
	/** Przycisk po usunięciu z gry i po przejściu na inne urządzenie – wraca do wpisania PIN-u. */
	joinOther: 'Dołącz do innej gry',
	/** Ekran widzów: okno prowadzącego przestało wysyłać sygnał (np. karta w tle) – obraz gry zostaje. */
	hostLost: 'Okno prowadzącego nie odpowiada. Wróć do jego karty.',
	reconnecting: 'Łączenie…',
	/** Wybór języka napisów na telefonie (etykieta dla czytnika ekranu). */
	language: 'Język',
	/** Podgląd nicka po transliteracji cyrylicy (quiz po polsku / angielsku). */
	shownAs: (n: string) => `Na ekranie: ${n}`,
	err: {
		'no-game': 'Nie ma gry z takim PIN-em.',
		'game-ended': 'Ta gra już się zakończyła.',
		started: 'Gra już trwa – dołączanie jest zamknięte.',
		removed: 'Prowadzący usunął Cię z tej gry.',
		full: 'Gra jest pełna.',
		'nick-short': 'Nick jest za krótki.',
		'nick-blocked': 'Wybierz inny nick.',
		'nick-taken': 'Ten nick jest już zajęty.',
		'team-changed': 'Prowadzący zmienił tryb gry. Sprawdź formularz i dołącz ponownie.',
		'rate-limited': 'Za dużo prób. Odczekaj chwilę.',
		locked: 'Prowadzący zamknął dołączanie do tej gry.',
		closed: 'Czas minął.',
		default: 'Coś poszło nie tak. Spróbuj ponownie.'
	} as Record<string, string>,
	// prowadzący
	joinAt: 'Wejdź na',
	andEnterPin: 'i wpisz PIN',
	players: forms('pl', ['gracz', 'gracze', 'graczy']),
	teams: forms('pl', ['drużyna', 'drużyny', 'drużyn']),
	start: 'Zaczynamy',
	soundTest: 'Test dźwięku',
	waitingForPlayers: 'Czekamy na graczy…',
	answers: forms('pl', ['odpowiedź', 'odpowiedzi', 'odpowiedzi']),
	next: 'Dalej',
	skip: 'Zakończ pytanie',
	endGame: 'Zakończ grę',
	leaderboard: 'Ranking',
	podium: 'Zwycięzcy',
	showWinners: 'Pokaż zwycięzców',
	sumPlayers: (n: number) => `${n} ${forms('pl', ['gracz', 'gracze', 'graczy'])(n)}`,
	sumQuestions: (n: number) => `${n} ${n === 1 ? 'pytanie' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'pytania' : 'pytań'}`,
	sumCorrect: (p: number) => `${p}% dobrych odpowiedzi`,
	sumHardest: (n: number, p: number) => `najtrudniejsze: pytanie ${n} (${p}% dobrze)`,
	listen: 'Słuchaj uważnie…',
	replay: 'Odtwórz ponownie',
	fullscreen: 'Pełny ekran',
	removePlayer: 'Usuń gracza',
	randomNick: 'Losowy nick',
	correctAnswer: 'Poprawna odpowiedź',
	accepted: 'Akceptowane odpowiedzi',
	correctOrder: 'Poprawna kolejność',
	correctCount: 'poprawnie',
	wrongCount: 'źle'
};

type Dict = typeof pl;

const en: Dict = {
	...pl,
	enterPin: 'Enter game PIN', pinHint: 'The PIN is on the host’s screen', go: 'Next', join: 'Join game', yourNick: 'Your nickname',
	teamName: 'Team name', drawAgain: 'Draw another', ownNick: 'Type your own nickname', youAreIn: 'You’re in!', waitForStart: 'Watch the screen – we’re about to start.',
	seenByHost: 'This is how the host sees you', seenByHostTeam: 'This is how the host sees you',
	question: 'Question', of: 'of', getReady: 'Get ready…', doublePoints: 'Double points', doublePointsShort: 'points', noPoints: 'No points', answerSent: 'Answer sent!', orderSent: 'Order sent!', waitOthers: 'Waiting for the others…', correct: 'Correct!',
	wrong: 'Not quite', missed: 'Time’s up', goodAnswer: (a: string) => `Correct answer: ${a}`, goodAnswerOnScreen: 'The correct answer is on the screen',points: forms('en', ['pt', 'pts', 'pts']), streak: 'Streak', bonus: 'bonus', yourPlace: 'Your place', ofPlayers: (n: number) => `of ${n}`, youAre: 'You are in', atPlace: (n: number) => `You’re in ${ordinalEn(n)} place`,
	toMoveUp: (n: number, s: string = String(n)) => `${s} ${forms('en', ['pt', 'pts', 'pts'])(n)} to move up`, tied: 'Tied with the player ahead', leader: 'You’re in the lead!', movedUp: (n: number) => `Up ${n} ${n === 1 ? 'place' : 'places'}`, wasPlace: (n: number) => `Previously ${ordinalEn(n)} place`, gameOver: 'Game over!', thanks: 'Thanks for playing', watchScreen: 'Watch the screen!', resultsSoon: 'Results are coming up',topAndYou: 'Ranking', showAll: (n: number) => `Show everyone (${n})`, hideAll: 'Collapse list', you: 'You',
	true: 'True', false: 'False', typeAnswer: 'Type your answer', send: 'Send', tapInOrder: 'Tap in the correct order', reset: 'Reset',
	dragToOrder: 'Drag the items or use the arrows', avatarNames: ['cat', 'dog', 'bear', 'rabbit', 'fox', 'owl', 'penguin', 'frog', 'pig', 'lion', 'mouse', 'chick', 'panda', 'koala', 'tiger', 'cow', 'sheep', 'hedgehog', 'squirrel', 'raccoon', 'monkey', 'elephant', 'wolf', 'duckling'], moveUp: 'Up', moveDown: 'Down',
	members: 'Team members (optional)', memberName: (n: number) => `Name ${n}`, addMember: 'add person', teamTalk: 'Talk it over!', pickAvatar: 'Pick a character',
	average: 'Average answer', closeEnough: (n: number) => `Close or exact: ${n}`, voted: 'Thanks for voting!', pollResults: 'The poll results are on the screen',
	noVote: 'You didn’t vote this time', yourAnswer: 'Your answer', moveSlider: 'Move the slider', slideLook: 'Look at the screen',
	stayInGame: 'Still playing! The ‘Back’ button doesn’t take you out of the game.', rejoinHint: 'Dropped out? Scan the code – you keep your points.',
	disconnected: (n: number) => `Disconnected: ${n}`,
	lookAtScreen: 'Answers are on the host’s screen', lookAtImage: 'Watch the screen – the picture is being revealed!', kicked: 'The host removed you from the game.', fixName: 'The host asked you to fix your name.', fixNameBtn: 'Fix name', joinClosed: 'Joining closed', replaced: 'You’re now playing on another device.', joinOther: 'Join another game', hostLost: 'The host window is not responding. Go back to its tab.',
	reconnecting: 'Connecting…',
	language: 'Language',
	shownAs: (n: string) => `On the screen: ${n}`,
	err: {
		'no-game': 'No game with that PIN.', 'game-ended': 'This game has ended.', started: 'The game has started – joining is closed.',
		removed: 'You were removed from this game.', full: 'The game is full.', 'nick-short': 'Nickname is too short.',
		'nick-blocked': 'Please choose another nickname.', 'nick-taken': 'That nickname is taken.', 'team-changed': 'The host changed the game mode. Check the form and join again.', 'rate-limited': 'Too many attempts. Please wait.', locked: 'The host has closed joining for this game.',
		closed: 'Time’s up.', default: 'Something went wrong. Please try again.'
	},
	joinAt: 'Go to', andEnterPin: 'and enter PIN', players: forms('en', ['player', 'players', 'players']), teams: forms('en', ['team', 'teams', 'teams']), start: 'Start', soundTest: 'Sound test',
	waitingForPlayers: 'Waiting for players…', answers: forms('en', ['answer', 'answers', 'answers']), next: 'Next', skip: 'End question', endGame: 'End game',
	leaderboard: 'Leaderboard', podium: 'Winners', showWinners: 'Show winners',sumPlayers: (n: number) => `${n} ${n === 1 ? 'player' : 'players'}`, sumQuestions: (n: number) => `${n} ${n === 1 ? 'question' : 'questions'}`, sumCorrect: (p: number) => `${p}% correct answers`, sumHardest: (n: number, p: number) => `hardest: question ${n} (${p}% correct)`, listen: 'Listen carefully…', replay: 'Play again', fullscreen: 'Full screen',
	removePlayer: 'Remove player', randomNick: 'Random nickname', correctAnswer: 'Correct answer', accepted: 'Accepted answers',
	correctOrder: 'Correct order', correctCount: 'correct', wrongCount: 'wrong'
};

const uk: Dict = {
	...pl,
	enterPin: 'Введіть PIN гри', pinHint: 'PIN видно на екрані ведучого', go: 'Далі', join: 'Приєднатися', yourNick: 'Ваш нік',
	teamName: 'Назва команди', drawAgain: 'Інший нік', ownNick: 'Введіть свій нік', youAreIn: 'Ви в грі!', waitForStart: 'Дивіться на екран – зараз почнемо.',
	seenByHost: 'Так вас бачить ведучий', seenByHostTeam: 'Так вас бачить ведучий',
	question: 'Питання', of: 'з', getReady: 'Приготуйтеся…', doublePoints: 'Подвійні бали', doublePointsShort: 'бали', noPoints: 'Без балів', answerSent: 'Відповідь надіслано!', orderSent: 'Порядок надіслано!', waitOthers: 'Чекаємо на інших…', correct: 'Правильно!',
	wrong: 'На жаль, ні', missed: 'Час минув', goodAnswer: (a: string) => `Правильна відповідь: ${a}`, goodAnswerOnScreen: 'Правильна відповідь на екрані',points: forms('uk', ['бал', 'бали', 'балів']), streak: 'Серія', bonus: 'бонус', yourPlace: 'Ваше місце', ofPlayers: (n: number) => `з ${n}`, youAre: 'Ви на', atPlace: (n: number) => `Ви на ${n}-му місці`,
	toMoveUp: (n: number, s: string = String(n)) => `Ще ${s} ${forms('uk', ['бал', 'бали', 'балів'])(n)} до вищого місця`, tied: 'Нарівні з гравцем попереду', leader: 'Ви лідер!', movedUp: (n: number) => `Вище на ${n} ${forms('uk', ['місце', 'місця', 'місць'])(n)}`, wasPlace: (n: number) => `Раніше на ${n}-му місці`, gameOver: 'Кінець гри!', thanks: 'Дякуємо за гру', watchScreen: 'Дивіться на екран!', resultsSoon: 'Зараз дізнаєтеся результати',topAndYou: 'Рейтинг', showAll: (n: number) => `Показати всіх (${n})`, hideAll: 'Згорнути список', you: 'Ви',
	true: 'Правда', false: 'Неправда', typeAnswer: 'Введіть відповідь', send: 'Надіслати', tapInOrder: 'Торкайтеся у правильному порядку', reset: 'Спочатку',
	dragToOrder: 'Перетягніть елементи або скористайтеся стрілками', avatarNames: ['кіт', 'пес', 'ведмедик', 'кролик', 'лис', 'сова', 'пінгвін', 'жаба', 'свинка', 'лев', 'мишка', 'курча', 'панда', 'коала', 'тигр', 'корова', 'вівця', 'їжак', 'білка', 'єнот', 'мавпочка', 'слон', 'вовк', 'каченя'], moveUp: 'Вище', moveDown: 'Нижче',
	members: 'Учасники команди (необов’язково)', memberName: (n: number) => `Ім’я ${n}`, addMember: 'додати людину', teamTalk: 'Порадьтеся!', pickAvatar: 'Оберіть персонажа',
	average: 'Середня відповідь', closeEnough: (n: number) => `Близько або точно: ${n}`, voted: 'Дякуємо за голос!', pollResults: 'Результати опитування на екрані',
	noVote: 'Цього разу без вашого голосу', yourAnswer: 'Ваша відповідь', moveSlider: 'Пересуньте повзунок', slideLook: 'Дивіться на екран',
	stayInGame: 'Ви все ще граєте! Кнопка «Назад» не виводить із гри.', rejoinHint: 'Випали з гри? Скануйте код – бали збережуться.',
	disconnected: (n: number) => `Від’єднані: ${n}`,
	lookAtScreen: 'Відповіді на екрані ведучого', lookAtImage: 'Дивіться на екран – зображення відкривається!', kicked: 'Ведучий видалив вас із гри.', fixName: 'Ведучий просить виправити назву.', fixNameBtn: 'Виправити назву', joinClosed: 'Приєднання закрито', replaced: 'Ви тепер граєте на іншому пристрої.', joinOther: 'Приєднатися до іншої гри', hostLost: 'Вікно ведучого не відповідає. Поверніться до його вкладки.',
	reconnecting: 'З’єднання…',
	language: 'Мова',
	shownAs: (n: string) => `На екрані: ${n}`,
	err: {
		'no-game': 'Немає гри з таким PIN.', 'game-ended': 'Ця гра вже завершилася.', started: 'Гра вже йде – приєднання закрито.',
		removed: 'Вас видалено з цієї гри.', full: 'Гра заповнена.', 'nick-short': 'Нік закороткий.',
		'nick-blocked': 'Оберіть інший нік.', 'nick-taken': 'Цей нік уже зайнятий.', 'team-changed': 'Ведучий змінив режим гри. Перевірте форму й приєднайтеся ще раз.', 'rate-limited': 'Забагато спроб. Зачекайте.', locked: 'Ведучий закрив приєднання до цієї гри.',
		closed: 'Час минув.', default: 'Щось пішло не так. Спробуйте ще раз.'
	},
	joinAt: 'Зайдіть на', andEnterPin: 'і введіть PIN', players: forms('uk', ['гравець', 'гравці', 'гравців']), teams: forms('uk', ['команда', 'команди', 'команд']), start: 'Починаємо', soundTest: 'Тест звуку',
	waitingForPlayers: 'Чекаємо на гравців…', answers: forms('uk', ['відповідь', 'відповіді', 'відповідей']), next: 'Далі', skip: 'Завершити питання', endGame: 'Завершити гру',
	leaderboard: 'Рейтинг', podium: 'Переможці', showWinners: 'Показати переможців',sumPlayers: (n: number) => `гравців: ${n}`, sumQuestions: (n: number) => `питань: ${n}`, sumCorrect: (p: number) => `${p}% правильних відповідей`, sumHardest: (n: number, p: number) => `найскладніше: питання ${n} (${p}% правильно)`, listen: 'Слухайте уважно…', replay: 'Відтворити знову', fullscreen: 'Повний екран',
	removePlayer: 'Видалити гравця', randomNick: 'Випадковий нік', correctAnswer: 'Правильна відповідь', accepted: 'Прийняті відповіді',
	correctOrder: 'Правильний порядок', correctCount: 'правильно', wrongCount: 'неправильно'
};

const dicts: Record<Locale, Dict> = { pl, en, uk };
export const t = (locale: string | undefined) => dicts[(locale as Locale) ?? 'pl'] ?? pl;
export const errText = (locale: string | undefined, code: string) => t(locale).err[code] ?? t(locale).err.default;
