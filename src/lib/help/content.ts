// Treść zakładki Pomoc (PL, EN i UK obok siebie – poprawka tekstu = zwykły PR).
// Zasady: krótkie kroki, nazwy przycisków jak w panelu (pogrubione **…**), bez zrzutów ekranu
// (nie starzeją się przy zmianach wyglądu). tests/help.test.ts pilnuje, by wszystkie wersje były kompletne.

export type HelpLang = 'pl' | 'en' | 'uk';
export type HelpBlock = { title: string; summary: string; steps?: string[]; tips?: string[] };
export type HelpSection = { id: string; adminOnly?: boolean; pl: HelpBlock; en: HelpBlock; uk: HelpBlock };

export const HELP: HelpSection[] = [
	{
		id: 'start',
		pl: {
			title: 'Pierwsze kroki',
			summary: 'Logowanie, weryfikacja dwuetapowa i język panelu.',
			steps: [
				'Konto zakłada administrator – dostajesz e-mail z zaproszeniem. Kliknij link i ustaw hasło.',
				'Logujesz się adresem e-mail i hasłem na **quiz.proem.pl/login**.',
				'**Administratorzy** muszą mieć weryfikację dwuetapową (kod z aplikacji na telefonie, np. Google Authenticator). Pozostali mogą ją włączyć dobrowolnie: **Moje konto → Włącz weryfikację dwuetapową**. Od tej chwili przy logowaniu podajesz też kod z aplikacji.',
				'Kody zapasowe zapisz w bezpiecznym miejscu – pozwolą wejść, gdy zgubisz telefon.',
				'Język panelu zmienisz w menu języka (przycisk z kodem języka, np. **PL**): Polski, English albo Українська.'
			],
			tips: [
				'Zapomniane hasło: na stronie logowania kliknij „Nie pamiętasz hasła?” – link przyjdzie e-mailem.',
				'Nie masz konta? Gdy administrator włączył prośby o dostęp, na stronie logowania jest link „Nie masz konta? Poproś o dostęp”. Wpisz **Imię i nazwisko**, służbowy **E-mail** w jednej z dozwolonych domen (lista jest na stronie prośby) i wybierz **Język panelu**. Potem kliknij **Wyślij prośbę**. Prośbę sprawdzi administrator, a odpowiedź przyjdzie e-mailem.',
				'Przy pierwszym wejściu do panelu przewodnik pokaże listę quizów, przycisk **Utwórz quiz** i Pomoc. Gdy go zamkniesz albo klikniesz **Pomiń**, sam już nie wróci. Chcesz go zobaczyć jeszcze raz? Na górze Pomocy kliknij **Przewodniki**, a potem **Panel**.'
			]
		},
		en: {
			title: 'Getting started',
			summary: 'Signing in, two-step verification and panel language.',
			steps: [
				'An administrator creates your account – you get an invitation e-mail. Click the link and set a password.',
				'Sign in with your e-mail and password at **quiz.proem.pl/login**.',
				'**Administrators** must use two-step verification (a code from a phone app, e.g. Google Authenticator). Everyone else can turn it on if they want: **My account → Turn on two-step verification**. From then on you also enter the code from the app when signing in.',
				'Keep the backup codes somewhere safe – they let you in if you lose your phone.',
				'Change the panel language in the language menu (the button with the language code, e.g. **EN**): Polski, English or Українська.'
			],
			tips: [
				'Forgot your password? On the sign-in page click “Forgot your password?” – the link arrives by e-mail.',
				'No account? When an administrator has turned on access requests, the sign-in page shows the link “No account? Request access”. Enter your **Full name** and your work **Email** in one of the allowed domains (the list is on the request page), and choose the **Panel language**. Then click **Send request**. An administrator reviews the request and the answer arrives by e-mail.',
				'The first time you open the panel, a guide shows the quiz list, the **Create quiz** button and Help. Once you close it or click **Skip**, it won’t come back on its own. Want to see it again? At the top of Help click **Guides**, then **Panel**.'
			]
		},
		uk: {
			title: 'Перші кроки',
			summary: 'Вхід, двоетапна перевірка й мова панелі.',
			steps: [
				'Обліковий запис створює адміністратор – ви отримуєте лист із запрошенням. Натисніть посилання й встановіть пароль.',
				'Входьте за адресою ел. пошти й паролем на **quiz.proem.pl/login**.',
				'**Адміністратори** мусять мати двоетапну перевірку (код із застосунку на телефоні, напр. Google Authenticator). Інші можуть увімкнути її за бажанням: **Мій обліковий запис → Увімкнути двоетапну перевірку**. Відтоді під час входу ви вводите також код із застосунку.',
				'Збережіть резервні коди в надійному місці – вони дадуть змогу увійти, якщо ви загубите телефон.',
				'Мову панелі змінюйте в меню мови (кнопка з кодом мови, напр. **UK**): Polski, English або Українська.'
			],
			tips: [
				'Забули пароль? На сторінці входу натисніть «Забули пароль?» – посилання прийде ел. поштою.',
				'Немає облікового запису? Коли адміністратор увімкнув запити на доступ, на сторінці входу є посилання «Немає облікового запису? Попросіть доступ». Вкажіть **Ім’я та прізвище**, у полі **Ел. пошта** – робочу адресу в одному з дозволених доменів (список є на сторінці запиту) – і виберіть **Мова панелі**. Потім натисніть **Надіслати запит**. Запит перевірить адміністратор, а відповідь прийде ел. поштою.',
				'Коли ви вперше відкриєте панель, путівник покаже список вікторин, кнопку **Створити вікторину** і Допомогу. Якщо ви закриєте його або натиснете **Пропустити**, сам він більше не з’явиться. Хочете побачити його ще раз? Угорі Допомоги натисніть **Путівники**, а потім **Панель**.'
			]
		}
	},
	{
		id: 'create',
		pl: {
			title: 'Tworzenie quizu',
			summary: 'Nowy quiz, pytania, obrazki i fragmenty piosenek.',
			steps: [
				'Na liście **Quizy** wpisz tytuł i kliknij **Utwórz quiz**. Na telefonie najpierw dotknij **+** obok nagłówka „Quizy”.',
				'Wybierz typ pytania i kliknij **Dodaj pytanie**. Na telefonie użyj **+** obok „Pytanie 1 z 1” albo przycisku na dole edytora.',
				'Wpisz treść i odpowiedzi, a potem zaznacz **poprawna**. Nowe pytanie nie ma zaznaczonej odpowiedzi, więc wybierasz ją sam. Zmiany zapisuj przyciskiem **Zapisz** (albo Ctrl+S). Gdy wszystko jest zapisane, przycisk pokazuje **Zapisano**.',
				'Gdy w pytaniu czegoś brakuje, pod treścią widać **Do uzupełnienia** z listą braków, a puste pola mają ramkę. Jeśli klikniesz **Uruchom grę** z brakami, zrobią się czerwone, a **Pokaż pytanie** przeniesie Cię do pierwszego z nich.',
				'**Prawda / fałsz**: kliknij kafelek **Prawda** albo **Fałsz**, żeby oznaczyć poprawną odpowiedź.',
				'Obrazek do pytania: **Dodaj obrazek**. Zdjęcie z telefonu zostanie samo zmniejszone. Zamiast tekstu odpowiedzi możesz dać obrazek: **obrazek zamiast tekstu**.',
				'**Odsłaniaj obrazek stopniowo** (w ustawieniach pytania z obrazkiem): obrazek widać tylko na ekranie prowadzącego, a kolorowe kwadraty znikają w losowych miejscach, aż przed końcem czasu widać go w całości. Telefony pokazują wtedy „Patrz na ekran”. Pod przełącznikiem jest **Rozmiar siatki**: **Duże pola** (12) pasują do prostego obrazka, **Małe pola** (48) do obrazka z wieloma szczegółami, a domyślne są **Średnie** (24). Przy pionowym obrazku siatka się obraca, żeby pola były bliżej kwadratu. Ustaw co najmniej 10 s, przy krótszym czasie obrazek odsłania się za szybko.',
				'Pytanie audio („jaka to piosenka?”): wgraj plik MP3, przeciągnij niebieskie pole na fali, żeby wybrać fragment, i sprawdź go przyciskiem **Odsłuchaj fragment**.',
				'**Wyjaśnienie (opcjonalnie)** pod odpowiedziami: napisz krótko, dlaczego odpowiedź jest poprawna. Po zakończeniu pytania wyjaśnienie widać na ekranie i na telefonach, a ranking pojawia się dopiero po kliknięciu **Dalej**. Po ostatnim pytaniu nie ma rankingu: przycisk **Pokaż zwycięzców** od razu kończy grę.',
				'Kolejność pytań zmienisz strzałkami albo przeciągając je na liście. **Duplikuj** kopiuje pytanie.'
			],
			tips: [
				'Typy pytań: **Wybór (ABCD)**, **Prawda / fałsz**, **Audio**, **Wpisywana odpowiedź**, **Ułóż w kolejności**, **Ankieta** (bez punktów), **Suwak** (liczba) i **Slajd** (sam tekst, bez pytania).',
				'Pole **Tłumaczenie / drugi wiersz** pokazuje się pod pytaniem mniejszą czcionką – np. wersja angielska dla lekcji.',
				'**Suwak**: w polu **Położenie jednostki** wybierasz, czy jednostka stoi przed liczbą, czy po niej, ze spacją albo bez (np. „850 $” albo „$850”).',
				'Limity plików: audio do 30 MB, obrazki do 20 MB.',
				'Przy pierwszym otwarciu edytora przewodnik pokaże listę pytań, rodzaj pytania, czas i punkty oraz przycisk **Uruchom grę**. Chcesz go zobaczyć jeszcze raz? Na górze Pomocy kliknij **Przewodniki**, a potem **Edytor quizu**. Przewodnik pokaże się, gdy znowu otworzysz edytor.'
			]
		},
		en: {
			title: 'Creating a quiz',
			summary: 'New quiz, questions, images and song clips.',
			steps: [
				'On the **Quizzes** list type a title and click **Create quiz**. On a phone, first tap **+** next to the “Quizzes” heading.',
				'Choose a question type and click **Add question**. On a phone use **+** next to “Question 1 of 1” or the button at the bottom of the editor.',
				'Type the question and answers, then tick **correct**. A new question has no correct answer marked, so you choose it yourself. Save with **Save** (or Ctrl+S). When everything is saved, the button shows **Saved**.',
				'When something is missing, **Needs attention** appears under the question with a list of what to fix, and the empty fields are outlined. If you click **Start game** anyway, they turn red and **Show question** takes you to the first one.',
				'**True / false**: click the **True** or **False** tile to mark the correct answer.',
				'Picture for the question: **Add image**. Photos from a phone are resized automatically. An answer can be a picture instead of text: **image instead of text**.',
				'**Reveal the image gradually** (in the settings of a question with an image): the image is shown only on the host screen and coloured squares disappear in random places until it is fully visible before time runs out. Phones show “Watch the screen”. Below the switch is **Grid size**: **Large tiles** (12) suit a simple image, **Small tiles** (48) an image with lots of detail, and **Medium** (24) is the default. For a portrait image the grid is rotated so the tiles stay closer to squares. Set at least 10 s – with less time the image is revealed too quickly.',
				'Audio question (“name that song”): upload an MP3, drag the blue area on the waveform to pick the clip and check it with **Play clip**.',
				'**Explanation (optional)** under the answers: write briefly why the answer is correct. When the question ends, the explanation appears on the screen and on phones, and the leaderboard comes only after you click **Next**. After the last question there is no leaderboard: **Show winners** ends the game straight away.',
				'Reorder questions with the arrows or by dragging them in the list. **Duplicate** copies a question.'
			],
			tips: [
				'Question types: **Multiple choice (ABCD)**, **True / false**, **Audio**, **Type the answer**, **Put in order**, **Poll** (no points), **Slider** (a number) and **Slide** (text only, no question).',
				'The **Translation / second line** field appears under the question in a smaller font – e.g. a Polish version for a lesson.',
				'**Slider**: in **Unit position** you choose whether the unit goes before or after the number, with or without a space (e.g. “850 $” or “$850”).',
				'File limits: audio up to 30 MB, images up to 20 MB.',
				'The first time you open the editor, a guide shows the question list, the question type, time and points, and the **Start game** button. Want to see it again? At the top of Help click **Guides**, then **Quiz editor**. The guide appears the next time you open the editor.'
			]
		},
		uk: {
			title: 'Створення вікторини',
			summary: 'Нова вікторина, питання, зображення й фрагменти пісень.',
			steps: [
				'У списку **Вікторини** введіть назву й натисніть **Створити вікторину**. На телефоні спершу торкніться **+** біля заголовка «Вікторини».',
				'Виберіть тип питання й натисніть **Додати питання**. На телефоні скористайтеся **+** біля «Питання 1 з 1» або кнопкою внизу редактора.',
				'Введіть питання й відповіді, а потім позначте **правильна**. Нове питання не має позначеної відповіді, тож ви вибираєте її самі. Зберігайте кнопкою **Зберегти** (або Ctrl+S). Коли все збережено, кнопка показує **Збережено**.',
				'Коли чогось бракує, під питанням з’являється **Потребує уваги** зі списком того, що треба виправити, а порожні поля мають рамку. Якщо все одно натиснете **Почати гру**, вони стануть червоними, а **Показати питання** перенесе вас до першого з них.',
				'**Правда / неправда**: натисніть плитку **Правда** або **Неправда**, щоб позначити правильну відповідь.',
				'Зображення до питання: **Додати зображення**. Фото з телефона буде зменшено автоматично. Замість тексту відповіді можна дати зображення: **зображення замість тексту**.',
				'**Відкривати зображення поступово** (у налаштуваннях питання із зображенням): зображення видно лише на екрані ведучого, а кольорові квадрати зникають у випадкових місцях, аж поки перед кінцем часу його не буде видно повністю. Телефони тоді показують «Дивіться на екран». Під перемикачем є **Розмір сітки**: **Великі поля** (12) підходять для простого зображення, **Малі поля** (48) – для зображення з багатьма деталями, а типово вибрано **Середні** (24). Для вертикального зображення сітка повертається, щоб поля були ближчими до квадрата. Встановіть щонайменше 10 с – за коротшого часу зображення відкривається надто швидко.',
				'Аудіопитання («вгадай пісню»): завантажте MP3, перетягніть синю область на хвилі, щоб вибрати фрагмент, і перевірте його кнопкою **Прослухати фрагмент**.',
				'**Пояснення (необов’язково)** під відповідями: коротко напишіть, чому відповідь правильна. Після завершення питання пояснення видно на екрані й на телефонах, а рейтинг з’являється лише після натискання **Далі**. Після останнього питання рейтингу немає: кнопка **Показати переможців** одразу завершує гру.',
				'Порядок питань змінюйте стрілками або перетягуванням у списку. **Дублювати** копіює питання.'
			],
			tips: [
				'Типи питань: **Вибір відповіді (ABCD)**, **Правда / неправда**, **Аудіо**, **Введи відповідь**, **Розстав по порядку**, **Опитування** (без балів), **Повзунок** (число) і **Слайд** (лише текст, без питання).',
				'Поле **Переклад / другий рядок** з’являється під питанням меншим шрифтом – напр. український переклад для уроку англійської.',
				'**Повзунок**: у полі **Розташування одиниці** ви вибираєте, чи одиниця стоїть перед числом чи після нього, з пробілом чи без (напр. «850 $» або «$850»).',
				'Обмеження файлів: аудіо до 30 МБ, зображення до 20 МБ.',
				'Коли ви вперше відкриєте редактор, путівник покаже список питань, тип питання, час і бали та кнопку **Почати гру**. Хочете побачити його ще раз? Угорі Допомоги натисніть **Путівники**, а потім **Редактор вікторини**. Путівник з’явиться, коли ви знову відкриєте редактор.'
			]
		}
	},
	{
		id: 'settings',
		pl: {
			title: 'Ustawienia quizu',
			summary: 'Czas, punkty, nicki, drużyny i muzyka.',
			steps: [
				'W edytorze kliknij **Ustawienia**. Tu wybierasz motyw (kolory i logo) oraz **Język gry** – napisy na ekranie i telefonach.',
				'**Gracze mogą zmienić język napisów** – np. dziecko z Ukrainy ma przyciski na telefonie po ukraińsku, a pytania zostają w języku quizu. Na lekcji języka wyłącz, żeby cała gra była w jednym języku.',
				'**Domyślny czas na odpowiedź** dostaje każde nowe pytanie. W samym pytaniu możesz go zmienić (przyciski 10/20/30/60 albo pole **inny**).',
				'**Punkty** w pytaniu: **Zwykłe**, **Podwójne** (np. ostatnie pytanie) albo **Bez** (rozgrzewka). Gdy pytanie ma podwójne punkty albo jest bez punktów, gracze widzą plakietkę na ekranie i na telefonie. Ankieta i slajd nie dają punktów, więc plakietki nie mają.',
				'**Prawda / fałsz** z kciukami: w ustawieniach pytania (obok czasu i punktów) zaznacz **Pokaż jako kciuk w górę / kciuk w dół**. Kafelki w edytorze od razu pokazują kciuki.',
				'**Nicki graczy**: **Losowe lub własne** (z filtrem słów), **Tylko losowe** (najbezpieczniej dla młodszych dzieci) albo **Tylko własne** (każdy wpisuje imię lub nick). Własne nicki pisane cyrylicą widać alfabetem łacińskim (Олена → Olena), chyba że quiz jest po ukraińsku. Losowy nick pasuje do postaci gracza (np. „Ciekawska Kaczuszka”). Gdy gracz wybierze inną postać, losowy nick zmienia się razem z nią, a wpisany zostaje bez zmian.',
				'**Tryb drużynowy**: jeden telefon na drużynę. **Czas na naradę** to osobny licznik po odliczaniu przed pytaniem: drużyny widzą pytanie i odpowiedzi, ale jeszcze nie odpowiadają. Odliczanie i narada trwają dokładnie tyle, ile ustawisz. W drużynie może być do 6 osób – ich imiona widać w rankingu pod nazwą drużyny.',
				'**Muzyka w tle** gra z komputera prowadzącego. Milknie przy pytaniach audio i na podium. **Plansza na koniec gry**: **Pierwsza dziesiątka** to podium i pod nim miejsca 4–10, a **Tylko podium (1–3)** pokazuje większe podium na cały ekran. Każdy gracz i tak widzi swoje miejsce na telefonie.'
			]
		},
		en: {
			title: 'Quiz settings',
			summary: 'Time, points, nicknames, teams and music.',
			steps: [
				'In the editor click **Settings**. Here you choose the theme (colours and logo) and the **Game language** – texts on the screen and on phones.',
				'**Players can change the language on their phones** – e.g. a child from Ukraine sees the buttons in Ukrainian while the questions stay in the quiz language. In a language lesson turn it off so the whole game is in one language.',
				'Every new question gets the **Default answer time**. You can change it in the question itself (10/20/30/60 buttons or the **other** field).',
				'**Points** per question: **Standard**, **Double** (e.g. the last question) or **None** (a warm-up). With double or no points, players see a badge on the screen and on their phones. Polls and slides never give points, so they have no badge.',
				'**True / false** with thumbs: in the question settings (next to time and points) tick **Show as thumbs up / thumbs down**. The tiles in the editor show the thumbs straight away.',
				'**Player nicknames**: **Random or custom** (with a word filter), **Random only** (safest for younger children) or **Custom only** (everyone types a name or nickname). Custom nicknames typed in Cyrillic are shown in the Latin alphabet (Олена → Olena) unless the quiz is in Ukrainian. A random nickname matches the player’s character (e.g. “Curious Duck”). When the player picks a different character, the random nickname changes with it, while a typed one stays as it is.',
				'**Team mode**: one phone per team. **Team discussion time** is a separate timer after the pre-question countdown: teams see the question and answers but cannot answer yet. The countdown and the discussion each last exactly as long as you set. A team can have up to 6 people – their names appear under the team name in the leaderboard.',
				'**Background music** plays from the host computer. It stops during audio questions and on the podium. **End-of-game board**: **Top 10** shows the podium with places 4–10 below it, and **Podium only (1–3)** shows a bigger podium across the whole screen. Every player still sees their own place on their phone.'
			]
		},
		uk: {
			title: 'Налаштування вікторини',
			summary: 'Час, бали, нікнейми, команди й музика.',
			steps: [
				'У редакторі натисніть **Налаштування**. Тут ви вибираєте тему (кольори й логотип) і **Мову гри** – написи на екрані й телефонах.',
				'**Гравці можуть змінити мову написів** – напр. дитина з України бачить кнопки українською, а питання залишаються мовою вікторини. На уроці мови вимкніть, щоб уся гра була однією мовою.',
				'Кожне нове питання отримує **Час на відповідь за замовчуванням**. У самому питанні його можна змінити (кнопки 10/20/30/60 або поле **інший**).',
				'**Бали** за питання: **Звичайні**, **Подвійні** (напр. останнє питання) або **Без балів** (розминка). За подвійних балів і без балів гравці бачать позначку на екрані й на телефоні. Опитування і слайд не дають балів, тож позначки не мають.',
				'**Правда / неправда** з пальцями: у налаштуваннях питання (поруч із часом і балами) позначте **Показувати як палець угору / вниз**. Плитки в редакторі одразу показують пальці.',
				'**Нікнейми гравців**: **Випадкові або власні** (з фільтром слів), **Лише випадкові** (найбезпечніше для молодших дітей) або **Лише власні** (кожен вводить ім’я чи нікнейм). Власні нікнейми, написані кирилицею, показуються латиницею (Олена → Olena), якщо вікторина не українською. Випадковий нікнейм відповідає персонажу гравця (напр. «Допитлива Качечка»). Коли гравець обирає іншого персонажа, випадковий нікнейм змінюється разом із ним, а введений залишається без змін.',
				'**Командний режим**: один телефон на команду. **Час на обговорення в команді** – окремий лічильник після відліку перед питанням: команди бачать питання й відповіді, але ще не відповідають. Відлік і обговорення тривають рівно стільки, скільки ви встановите. У команді може бути до 6 осіб – їхні імена видно в рейтингу під назвою команди.',
				'**Фонова музика** грає з комп’ютера ведучого. Вона затихає на аудіопитаннях і на п’єдесталі. **Фінальний екран**: **Перша десятка** – це п’єдестал і під ним місця 4–10, а **Лише п’єдестал (1–3)** показує більший п’єдестал на весь екран. Кожен гравець однаково бачить своє місце на телефоні.'
			]
		}
	},
	{
		id: 'host',
		pl: {
			title: 'Prowadzenie gry',
			summary: 'Uruchomienie, PIN, ekran dla widzów i sterowanie.',
			steps: [
				'Podłącz komputer do projektora lub telewizora i do głośników albo wyślij obraz z tabletu na telewizor (AirPlay, Chromecast). Otwórz quiz i kliknij **Uruchom grę**.',
				'Na ekranie pojawi się **PIN** i kod QR. Gracze wchodzą na **quiz.proem.pl** na telefonie i wpisują PIN (albo skanują kod).',
				'Komputer z drugim ekranem: **Otwórz ekran dla widzów** – otwiera osobne okno. Przeciągnij je na projektor i naciśnij **F** (pełny ekran). Na Twoim ekranie zostaje widok prowadzącego.',
				'Okno widzów musi być widoczne na drugim ekranie. Pełny ekran na tym samym monitorze, za którym przełączasz się do prowadzenia (np. Ctrl + strzałka na Macu), przeglądarka usypia i obraz się nie odświeża. Gdy tak się stanie, widok prowadzącego pokaże ostrzeżenie.',
				'Tablet albo jeden ekran powielony na telewizor: zostań w widoku prowadzącego i kliknij **Pełny ekran**. Widzowie widzą to samo co Ty.',
				'Kliknij **Test dźwięku**, zanim wejdą gracze. Jeśli przeglądarka zablokuje dźwięk, kliknij dowolny przycisk na stronie.',
				'Przy graczu (w poczekalni, a w trakcie gry w panelu **Gracze**): ołówek otwiera **Zmień nazwę** – poprawisz literówkę w nicku lub nazwie drużyny, a punkty zostają. **Losuj** nadaje losowy nick. **×** usuwa gracza: **Popraw nazwę** odsyła telefon do formularza, żeby gracz wpisał nazwę jeszcze raz (w trakcie gry traci punkty), a **Usuń i zablokuj** sprawia, że z tego telefonu już nie wróci.',
				'**Zamknij dołączanie** nie wpuszcza nowych graczy – w poczekalni i w trakcie gry. Kto już gra, wraca po utracie zasięgu bez przeszkód. **Otwórz dołączanie** znowu wpuszcza nowych, także po **Start**, nawet jeśli quiz nie pozwala dołączać w trakcie gry.',
				'**Ustawienia** w poczekalni zmieniają tylko tę grę, np. tryb drużynowy albo muzykę. W polu **Plansza na koniec gry** wybierasz, czy po ostatnim pytaniu ekran pokaże pierwszą dziesiątkę, czy tylko podium. Quiz w edytorze zostaje bez zmian. Tryb drużynowy przełączysz, dopóki nikt nie dołączył, a po **Start** ustawień już nie zmienisz.',
				'Gdy wszyscy są, kliknij **Start**. Dalej: **spacja** lub strzałka w prawo przechodzi do kolejnego kroku, **R** odtwarza fragment piosenki ponownie.',
				'Po wynikach ostatniego pytania kliknij **Pokaż zwycięzców**. Ekran od razu pokaże podium, bez rankingu, żeby nie zepsuć niespodzianki. Telefony graczy pokazują w tym czasie „Patrz na ekran!”. Swoje miejsce gracze zobaczą, gdy na ekranie pojawi się 1. miejsce. Raport zapisuje się sam.'
			],
			tips: [
				'Przy pierwszej grze w poczekalni pokaże się krótki przewodnik (PIN i kod QR, **Otwórz ekran dla widzów**, **Ustawienia** i start). Widzisz go tylko ty, nie widzowie ani gracze. Żeby zobaczyć go jeszcze raz, na górze Pomocy kliknij **Przewodniki**, a potem **Poczekalnia gry**.',
				'W jednej grze może być do 300 graczy.',
				'Między pytaniami gracz widzi na telefonie swoje miejsce i to, jak się zmieniło: awans na zielono („W górę o 2 miejsca”), a po spadku zwykły szary tekst („Wcześniej 5. miejsce”). Pod punktami widzi, ile mu brakuje do awansu („Brakuje 16 pkt do awansu”). Na wspólnym ekranie widać tylko awanse.',
				'W poczekalni gracz widzi na telefonie swoją postać i nick, tak jak widzisz je Ty. Po wysłaniu odpowiedzi widzi, co wybrał („Twoja odpowiedź: …”). Czy odpowiedź jest dobra, dowie się dopiero razem z wynikami na ekranie. Przy suwaku napis „Przesuń suwak” przypomina, że liczba na starcie to tylko środek zakresu. Po ankiecie telefon pokazuje „Wyniki ankiety są na ekranie”.',
				'Lista w poczekalni sama przewija się do tego, kto właśnie dołączył. Gdy przewiniesz ją w górę, np. żeby poprawić czyjąś nazwę, lista stoi w miejscu. Wróć na sam dół, a znów będzie pokazywać nowych.',
				'Przy pytaniu audio słupki na ekranie ruszają się razem z muzyką: bas po lewej, wysokie tony po prawej. Jeśli przeglądarka na to nie pozwala (np. iPad przed pierwszym dotknięciem), piosenka gra normalnie, a słupki poruszają się równo, jak zwykła animacja.',
				'Napis „Okno prowadzącego nie odpowiada” w rogu ekranu widzów znaczy, że karta prowadzącego jest w tle albo przeglądarka ją uśpiła. Obraz gry zostaje, a gdy wrócisz do karty prowadzącego, ekran od razu się odświeży. W czasie gry nie zostawiaj tej karty długo w tle.'
			]
		},
		en: {
			title: 'Running a game',
			summary: 'Starting, PIN, audience screen and controls.',
			steps: [
				'Connect the computer to the projector or TV and to the speakers, or send the tablet screen to the TV (AirPlay, Chromecast). Open the quiz and click **Start game**.',
				'The screen shows a **PIN** and a QR code. Players go to **quiz.proem.pl** on their phones and enter the PIN (or scan the code).',
				'Computer with a second screen: **Open audience screen** – opens a separate window. Drag it to the projector and press **F** (full screen). The host view stays on your screen.',
				'The audience window must stay visible on the second screen. In full screen on the same monitor that you switch away from to host (e.g. Ctrl + arrow on a Mac), the browser puts it to sleep and the picture stops refreshing. When that happens, the host view shows a warning.',
				'Tablet or one screen mirrored to the TV: stay in the host view and click **Full screen**. The audience sees the same as you.',
				'Click **Sound test** before players join. If the browser blocks sound, click any button on the page.',
				'Next to a player (in the lobby, and during the game in the **Players** panel): the pencil opens **Change name** – fix a typo in a nickname or team name and the points are kept. **Random** gives a random nickname. **×** removes the player: **Fix name** sends the phone back to the join form so the player can type the name again (during the game they lose their points), and **Remove and block** means they cannot come back from that phone.',
				'**Close joining** keeps new players out – in the lobby and during the game. Players who are already in come back after losing signal as usual. **Open joining** lets new players in again, also after **Start**, even if the quiz does not allow joining during the game.',
				'**Settings** in the lobby change only this game, e.g. team mode or music. In **End-of-game board** you choose whether the screen shows the top 10 or only the podium after the last question. The quiz in the editor stays the same. Team mode can be switched only until someone joins, and after **Start** the settings can no longer be changed.',
				'When everyone is in, click **Start**. Then **space** or the right arrow moves to the next step, **R** replays the song clip.',
				'After the results of the last question, click **Show winners**. The screen goes straight to the podium, without a leaderboard, so the surprise is not spoiled. Meanwhile the players’ phones show “Watch the screen!”. Players see their place when 1st place appears on the screen. The report is saved automatically.'
			],
			tips: [
				'At your first game a short guide shows in the lobby (PIN and QR code, **Open audience screen**, **Settings** and start). Only you see it, not the audience or the players. To see it again, click **Guides** at the top of Help, then **Game lobby**.',
				'Up to 300 players can join one game.',
				'Between questions each player sees their place on the phone and how it changed since the last leaderboard: moving up in green (“Up 2 places”), and after dropping a calm grey line (“Previously 5th place”). Below the score they see how many points they need to move up (“16 pts to move up”). The shared screen shows only players moving up.',
				'In the lobby each player sees their character and nickname on the phone, just as you see them. After sending an answer they see what they picked (“Your answer: …”). Whether it is correct they find out only with the results on the screen. On a slider question “Move the slider” reminds them that the starting number is just the middle of the range. After a poll the phone shows “The poll results are on the screen”.',
				'The lobby list scrolls by itself to whoever has just joined. If you scroll it up, e.g. to fix someone’s name, it stays put. Scroll back to the very bottom and it follows new players again.',
				'During an audio question the bars on screen move with the music: bass on the left, high notes on the right. If the browser does not allow it (e.g. an iPad before the first tap), the song plays normally and the bars move evenly, like a simple animation.',
				'“The host window is not responding” in the corner of the audience screen means the host tab is in the background or the browser has put it to sleep. The game picture stays, and as soon as you go back to the host tab the screen updates. During a game, do not leave that tab in the background for long.'
			]
		},
		uk: {
			title: 'Проведення гри',
			summary: 'Запуск, PIN, екран для глядачів і керування.',
			steps: [
				'Підключіть комп’ютер до проєктора чи телевізора та до колонок або передайте зображення з планшета на телевізор (AirPlay, Chromecast). Відкрийте вікторину й натисніть **Почати гру**.',
				'На екрані з’являться **PIN** і QR-код. Гравці відкривають **quiz.proem.pl** на телефоні й вводять PIN (або сканують код).',
				'Комп’ютер із другим екраном: **Відкрити екран для глядачів** – відкриває окреме вікно. Перетягніть його на проєктор і натисніть **F** (повний екран). На вашому екрані залишається вигляд ведучого.',
				'Вікно для глядачів має бути видимим на другому екрані. На повному екрані того самого монітора, з якого ви перемикаєтеся до керування (напр. Ctrl + стрілка на Mac), браузер присипляє його, і зображення не оновлюється. Тоді вигляд ведучого покаже попередження.',
				'Планшет або один екран, продубльований на телевізор: залишайтеся у вигляді ведучого й натисніть **Повний екран**. Глядачі бачать те саме, що й ви.',
				'Натисніть **Тест звуку**, перш ніж приєднаються гравці. Якщо браузер заблокує звук, натисніть будь-яку кнопку на сторінці.',
				'Біля гравця (у лобі, а під час гри – на панелі **Гравці**): олівець відкриває **Змінити назву** – виправте помилку в нікнеймі чи назві команди, бали зберігаються. **Випадкова** дає випадковий нікнейм. **×** видаляє гравця: **Виправити назву** повертає телефон до форми, щоб гравець ввів назву ще раз (під час гри бали пропадають), а **Видалити й заблокувати** означає, що з цього телефона він уже не повернеться.',
				'**Закрити приєднання** не впускає нових гравців – у лобі й під час гри. Ті, хто вже грає, повертаються після втрати зв’язку як зазвичай. **Відкрити приєднання** знову впускає нових, також після **Починаємо**, навіть якщо вікторина не дозволяє приєднуватися під час гри.',
				'**Налаштування** в лобі змінюють лише цю гру, напр. командний режим чи музику. У полі **Фінальний екран** ви вибираєте, чи після останнього питання екран покаже першу десятку, чи лише п’єдестал. Вікторина в редакторі не змінюється. Командний режим можна перемкнути, доки ніхто не приєднався, а після **Починаємо** налаштування вже не змінити.',
				'Коли всі на місці, натисніть **Починаємо**. Далі **пробіл** або стрілка праворуч переходить до наступного кроку, **R** повторює фрагмент пісні.',
				'Після результатів останнього питання натисніть **Показати переможців**. Екран одразу покаже п’єдестал, без рейтингу, щоб не зіпсувати сюрприз. Телефони гравців тим часом показують «Дивіться на екран!». Своє місце гравці побачать, коли на екрані з’явиться 1-ше місце. Звіт зберігається автоматично.'
			],
			tips: [
				'Під час першої гри в лобі з’явиться короткий путівник (PIN і QR-код, **Відкрити екран для глядачів**, **Налаштування** і старт). Його бачите лише ви, а не глядачі чи гравці. Щоб побачити його ще раз, угорі Допомоги натисніть **Путівники**, а потім **Лобі гри**.',
				'В одній грі може бути до 300 гравців.',
				'Між питаннями гравець бачить на телефоні своє місце і зміну від попереднього рейтингу: підйом – зеленим («Вище на 2 місця»), а після падіння – спокійно, сірим текстом («Раніше на 5-му місці»). Під балами видно, скільки бракує до вищого місця («Ще 16 балів до вищого місця»). На спільному екрані видно лише підйоми.',
				'У лобі гравець бачить на телефоні свого персонажа й нік – так, як їх бачите ви. Після відповіді він бачить, що обрав («Ваша відповідь: …»). Чи правильна відповідь, він дізнається лише разом із результатами на екрані. У питанні з повзунком напис «Пересуньте повзунок» нагадує, що число на початку – це лише середина діапазону. Після опитування телефон показує «Результати опитування на екрані».',
				'Список у лобі сам прокручується до того, хто щойно приєднався. Якщо ви прокрутите його вгору, напр. щоб виправити чиєсь ім’я, він залишиться на місці. Прокрутіть у самий низ – і він знову показуватиме нових гравців.',
				'Під час аудіопитання стовпчики на екрані рухаються разом із музикою: баси ліворуч, високі тони праворуч. Якщо браузер цього не дозволяє (напр. iPad до першого дотику), пісня грає звичайно, а стовпчики рухаються рівномірно, як проста анімація.',
				'Напис «Вікно ведучого не відповідає» в кутку екрана для глядачів означає, що вкладка ведучого у фоні або браузер її приспав. Зображення гри залишається, а щойно ви повернетеся до вкладки ведучого, екран одразу оновиться. Під час гри не залишайте цю вкладку надовго у фоні.'
			]
		}
	},
	{
		id: 'checklist',
		pl: {
			title: 'Przed wydarzeniem – lista kontrolna',
			summary: 'Co sprawdzić dzień wcześniej i na miejscu.',
			steps: [
				'Przejdź cały quiz sam: **Uruchom grę** i dołącz z własnego telefonu.',
				'Sprawdź, czy obraz trafia na projektor (okno dla widzów na pełnym ekranie) i czy działają głośniki (**Test dźwięku**).',
				'Upewnij się, że na sali jest Wi-Fi albo dobry zasięg – gracze grają na swoich telefonach.',
				'Zrób próbną grę na 2–3 telefonach (najlepiej iPhone i Android).',
				'Podłącz komputer lub tablet do zasilania i wyłącz usypianie ekranu.'
			]
		},
		en: {
			title: 'Before the event – checklist',
			summary: 'What to check the day before and on site.',
			steps: [
				'Play the whole quiz yourself: **Start game** and join from your own phone.',
				'Check that the picture reaches the projector (audience window in full screen) and that the speakers work (**Sound test**).',
				'Make sure there is Wi-Fi or good mobile signal in the room – players use their own phones.',
				'Run a trial game on 2–3 phones (ideally an iPhone and an Android).',
				'Plug the computer or tablet in and turn off screen sleep.'
			]
		},
		uk: {
			title: 'Перед заходом – контрольний список',
			summary: 'Що перевірити напередодні й на місці.',
			steps: [
				'Пройдіть усю вікторину самі: **Почати гру** й приєднайтеся з власного телефона.',
				'Перевірте, чи зображення потрапляє на проєктор (вікно для глядачів на повний екран) і чи працюють колонки (**Тест звуку**).',
				'Переконайтеся, що в залі є Wi-Fi або добрий мобільний зв’язок – гравці грають на своїх телефонах.',
				'Проведіть пробну гру на 2–3 телефонах (найкраще iPhone і Android).',
				'Підключіть комп’ютер чи планшет до живлення й вимкніть сплячий режим екрана.'
			]
		}
	},
	{
		id: 'trouble',
		pl: {
			title: 'Gdy coś nie działa',
			summary: 'Najczęstsze problemy i szybkie rozwiązania.',
			steps: [
				'**Gracz nie może dołączyć** – sprawdź PIN i czy wpisuje adres **quiz.proem.pl**. Jeśli gra już trwa, w ustawieniach musi być włączone **Dołączanie w trakcie gry**.',
				'**Telefon się rozłączył** (blokada ekranu, Wi-Fi) – wystarczy wrócić do przeglądarki. Gra wznowi się sama z tymi samymi punktami.',
				'**Nie słychać dźwięku** – kliknij dowolny przycisk na stronie prowadzącego (przeglądarka wymaga kliknięcia), sprawdź głośność urządzenia i głośników, użyj **Test dźwięku**.',
				'**Okno dla widzów się nie otwiera** – zezwól w przeglądarce na wyskakujące okna dla quiz.proem.pl.',
				'**Plik jest za duży** – audio do 30 MB, obrazki do 20 MB. Długą piosenkę skróć albo zapisz w niższej jakości.',
				'Nadal nie działa? Kliknij **Zgłoś problem** w menu i opisz, co się dzieje.'
			]
		},
		en: {
			title: 'When something goes wrong',
			summary: 'The most common problems and quick fixes.',
			steps: [
				'**A player cannot join** – check the PIN and that they type **quiz.proem.pl**. If the game has already started, **Joining during the game** must be on in the settings.',
				'**A phone disconnected** (screen lock, Wi-Fi) – just go back to the browser. The game resumes with the same points.',
				'**No sound** – click any button on the host page (browsers require a click), check the device and speaker volume, use **Sound test**.',
				'**The audience window does not open** – allow pop-ups for quiz.proem.pl in the browser.',
				'**The file is too large** – audio up to 30 MB, images up to 20 MB. Shorten a long song or save it in lower quality.',
				'Still not working? Click **Report a problem** in the menu and describe what happens.'
			]
		},
		uk: {
			title: 'Коли щось не працює',
			summary: 'Найчастіші проблеми та швидкі рішення.',
			steps: [
				'**Гравець не може приєднатися** – перевірте PIN і чи вводить він адресу **quiz.proem.pl**. Якщо гра вже триває, у налаштуваннях має бути ввімкнено **Приєднання під час гри**.',
				'**Телефон від’єднався** (блокування екрана, Wi-Fi) – достатньо повернутися до браузера. Гра продовжиться сама з тими самими балами.',
				'**Немає звуку** – натисніть будь-яку кнопку на сторінці ведучого (браузер вимагає натискання), перевірте гучність пристрою та колонок, скористайтеся **Тест звуку**.',
				'**Вікно для глядачів не відкривається** – дозвольте в браузері спливні вікна для quiz.proem.pl.',
				'**Файл завеликий** – аудіо до 30 МБ, зображення до 20 МБ. Довгу пісню скоротіть або збережіть у нижчій якості.',
				'Досі не працює? Натисніть **Повідомити про проблему** в меню й опишіть, що відбувається.'
			]
		}
	},
	{
		id: 'feedback',
		pl: {
			title: 'Zgłaszanie problemów',
			summary: 'Błąd, pomysł albo pytanie wyślesz administratorom prosto z panelu.',
			steps: [
				'Kliknij **Zgłoś problem** w menu, pod **Pomoc**.',
				'Wybierz **Rodzaj**: **Błąd**, **Pomysł** albo **Pytanie**. Wpisz **Tytuł** i **Opis**: co robiłeś, co się stało i czego się spodziewałeś.',
				'Możesz dodać **Zrzut ekranu**: kliknij **Wybierz plik**, przeciągnij obraz albo wklej go (Ctrl+V). PNG, JPG albo WebP, do 5 MB.',
				'Problem z gry? Rozwiń **Dotyczy gry** i podaj **PIN** albo wybierz **Quiz**. Jeśli piszesz za gracza, zaznacz **Zgłaszam w imieniu gracza**. W trakcie gry kliknij w pasku prowadzącego **Więcej** (trzy kropki), a potem **Zgłoś problem**: formularz otworzy się w nowej karcie z PIN-em i quizem, a gra będzie trwała dalej.',
				'Kliknij **Wyślij zgłoszenie**. Zobaczysz numer zgłoszenia, a administratorzy dostaną e-mail.',
				'Pod formularzem jest lista **Moje zgłoszenia**: numer, tytuł, data i status. Rozwiń zgłoszenie, żeby przeczytać ostatnią wiadomość, albo kliknij **Otwórz zgłoszenie**: zobaczysz całą rozmowę i w polu **Dopisz coś do zgłoszenia** odpowiesz administratorowi albo dodasz nowe szczegóły.'
			],
			tips: [
				'Dopóki nie wyślesz zgłoszenia, tekst czeka w tej przeglądarce. Wylogowanie go usuwa.',
				'Razem ze zgłoszeniem wysyłamy dane techniczne: przeglądarkę i system, stronę, z której przechodzisz, język panelu, rozdzielczość ekranu i wersję aplikacji.',
				'Nie wpisuj imion i nazwisk graczy. Wystarczy nick.',
				'Gdy administrator napisze w rozmowie albo zamknie zgłoszenie, możesz dostać e-mail z wiadomością i linkiem do zgłoszenia. Dopisek do zamkniętego zgłoszenia otwiera je ponownie.',
				'Administrator ma w menu **Zgłoszenia** zamiast **Zgłoś problem**. Własny problem zgłasza przyciskiem **Zgłoś problem** na tej stronie.'
			]
		},
		en: {
			title: 'Reporting problems',
			summary: 'Send a bug, an idea or a question to the administrators straight from the panel.',
			steps: [
				'Click **Report a problem** in the menu, below **Help**.',
				'Choose the **Type**: **Bug**, **Idea** or **Question**. Enter a **Title** and a **Description**: what you were doing, what happened and what you expected.',
				'You can add a **Screenshot**: click **Choose file**, drag an image or paste it (Ctrl+V). PNG, JPG or WebP, up to 5 MB.',
				'A problem during a game? Expand **About a game** and enter the **PIN** or choose the **Quiz**. If you write for a player, tick **I’m reporting on behalf of a player**. During a game, click **More** (three dots) in the host bar and then **Report a problem**: the form opens in a new tab with the PIN and quiz, and the game carries on.',
				'Click **Send report**. You will see the report number, and the administrators will get an e-mail.',
				'Below the form is the **My reports** list: number, title, date and status. Expand a report to read the latest message, or click **Open report**: you’ll see the whole conversation and can answer the administrator or add something you remembered in **Add something to the report**.'
			],
			tips: [
				'Until you send the report, the text is kept in this browser. Signing out deletes it.',
				'Along with the report we send technical details: browser and system, the page you came from, panel language, screen resolution and app version.',
				'Do not enter players’ first or last names. A nickname is enough.',
				'When an administrator writes in the conversation or closes your report, you may get an email with the message and a link to the report. Adding something to a closed report reopens it.',
				'Administrators have **Reports** in the menu instead of **Report a problem**. To report a problem themselves, they use the **Report a problem** button on that page.'
			]
		},
		uk: {
			title: 'Повідомлення про проблеми',
			summary: 'Помилку, ідею чи питання можна надіслати адміністраторам просто з панелі.',
			steps: [
				'Натисніть **Повідомити про проблему** в меню, під **Допомога**.',
				'Виберіть **Тип**: **Помилка**, **Ідея** або **Питання**. Введіть **Заголовок** і **Опис**: що ви робили, що сталося і чого ви очікували.',
				'Можна додати **Знімок екрана**: натисніть **Вибрати файл**, перетягніть зображення або вставте його (Ctrl+V). PNG, JPG або WebP, до 5 МБ.',
				'Проблема під час гри? Розгорніть **Стосується гри** і вкажіть **PIN** або виберіть **Вікторина**. Якщо пишете за гравця, позначте **Повідомляю від імені гравця**. Під час гри натисніть на панелі ведучого **Більше** (три крапки), а потім **Повідомити про проблему**: форма відкриється в новій вкладці з PIN-кодом і вікториною, а гра триватиме далі.',
				'Натисніть **Надіслати**. Ви побачите номер повідомлення, а адміністратори отримають e-mail.',
				'Під формою є список **Мої повідомлення**: номер, заголовок, дата і статус. Розгорніть повідомлення, щоб прочитати останній допис, або натисніть **Відкрити повідомлення**: ви побачите всю розмову й у полі **Допишіть щось до повідомлення** зможете відповісти адміністратору або додати те, що згадали.'
			],
			tips: [
				'Доки ви не надішлете повідомлення, текст зберігається в цьому браузері. Вихід із системи його видаляє.',
				'Разом із повідомленням ми надсилаємо технічні дані: браузер і систему, сторінку, з якої ви перейшли, мову панелі, роздільну здатність екрана й версію застосунку.',
				'Не вводьте імена й прізвища гравців. Достатньо нікнейму.',
				'Коли адміністратор напише в розмові або закриє повідомлення, ви можете отримати e-mail з дописом і посиланням на повідомлення. Допис до закритого повідомлення відкриває його знову.',
				'Адміністратор має в меню **Повідомлення** замість **Повідомити про проблему**. Власну проблему він надсилає кнопкою **Повідомити про проблему** на цій сторінці.'
			]
		}
	},
	{
		id: 'reports',
		pl: {
			title: 'Raporty i udostępnianie',
			summary: 'Wyniki po grze, arkusz CSV, quizy wspólne z innymi i podsumowanie roku.',
			steps: [
				'Po każdej grze raport zapisuje się sam: **Raporty** przy quizie. Zobaczysz wyniki i które pytania były najtrudniejsze.',
				'**Pobierz arkusz (CSV dla Excela)** – wyniki do dalszej pracy.',
				'Raporty zawierają tylko nicki graczy i znikają automatycznie po 90 dniach.',
				'**Udostępnij** w edytorze daje innej osobie dostęp do quizu: **może prowadzić grę** (bez zmieniania pytań) albo **może edytować i prowadzić**.',
				'Kiedy Twoje podsumowanie roku jest gotowe, nad listą quizów widać belkę z przyciskiem **Obejrzyj**. Zostaje do 31 grudnia, chyba że schowasz ją krzyżykiem. Wszystkie Twoje podsumowania znajdziesz też w **Moje konto → Twoje podsumowania**. Slajdy mają muzykę i ciche dźwięki. Wyciszysz je głośnikiem u góry slajdu.'
			]
		},
		en: {
			title: 'Reports and sharing',
			summary: 'Results after a game, CSV sheet, quizzes shared with others and the year summary.',
			steps: [
				'A report is saved automatically after every game: **Reports** next to the quiz. You will see the results and which questions were the hardest.',
				'**Download spreadsheet (CSV for Excel)** – results for further work.',
				'Reports contain only player nicknames and are deleted automatically after 90 days.',
				'**Share** in the editor gives another person access to the quiz: **can host the game** (without changing questions) or **can edit and host**.',
				'When your year summary is ready, a banner with a **Watch** button appears above the quiz list. It stays until 31 December unless you hide it with the cross. All your summaries are also in **My account → Your summaries**. The slides have music and quiet sound effects. Mute them with the speaker at the top of the slide.'
			]
		},
		uk: {
			title: 'Звіти й спільний доступ',
			summary: 'Результати після гри, таблиця CSV, вікторини, спільні з іншими, і підсумок року.',
			steps: [
				'Після кожної гри звіт зберігається сам: **Звіти** біля вікторини. Ви побачите результати й те, які питання були найскладнішими.',
				'**Завантажити таблицю (CSV для Excel)** – результати для подальшої роботи.',
				'Звіти містять лише нікнейми гравців і автоматично зникають через 90 днів.',
				'**Поділитися** в редакторі дає іншій людині доступ до вікторини: **може проводити гру** (без зміни питань) або **може редагувати й проводити**.',
				'Коли ваш підсумок року готовий, над списком вікторин з’являється банер із кнопкою **Переглянути**. Він залишається до 31 грудня, якщо ви не сховаєте його хрестиком. Усі ваші підсумки є також у **Мій обліковий запис → Ваші підсумки**. Слайди мають музику й тихі звуки. Вимкнути їх можна динаміком угорі слайда.'
			]
		}
	},
	{
		id: 'admin',
		adminOnly: true,
		pl: {
			title: 'Dla administratora',
			summary: 'Użytkownicy, motywy, logo, ustawienia, symulator graczy i podsumowanie roku.',
			steps: [
				'**Użytkownicy → Zaproś osobę**: podaj e-mail, imię, rolę (**Autor** albo **Administrator**) i język konta. Lektorom anglojęzycznym ustaw **English**, osobom z Ukrainy – **Українська**.',
				'Lista quizów otwiera się na filtrze **Moje**. Gdy wybierzesz inny filtr, np. **Wszystkie**, panel zapamięta go na tym urządzeniu.',
				'Link z zaproszenia działa 7 dni – potem kliknij **Nowy link**. Konto, które nie zostało aktywowane (np. z literówką w e-mailu), możesz **usunąć**. Aktywne konto można tylko **zablokować** – jego quizy zostają.',
				'**Prośby o dostęp** są na górze strony **Użytkownicy**. Liczba przy tej pozycji w menu to prośby, które czekają. Przy każdej prośbie widać imię, e-mail, język i datę. Wybierz rolę (domyślnie **Autor**) i kliknij **Zatwierdź**: konto powstanie jak przy **Zaproś osobę**, a zaproszenie pójdzie e-mailem w języku z prośby. **Odrzuć** wysyła uprzejmy e-mail bez podania powodu. W obu przypadkach prośba znika z listy. Gdy e-mail nie jest skonfigurowany, skopiuj link zaproszenia i przekaż go tej osobie. Prośby starsze niż 30 dni znikają same.',
				'**Motywy**: styl ekranów, kolory, czcionka i logo. Autor wybiera motyw w ustawieniach quizu. Gdy motyw nie ma logo, w tym miejscu ekranu gry nic się nie wyświetla – nawet nazwa motywu.',
				'**Ustawienia**: stan kopii zapasowych i sekcja **O aplikacji** (wersja, miejsce na serwerze). W karcie **Zgłoszenia** zaznaczasz administratorów, którzy dostają e-mail o nowym zgłoszeniu, i klikasz **Zapisz**. Gdy nikt nie jest zaznaczony, e-mail dostają wszyscy administratorzy. Zablokowany administrator albo osoba, która przestała być administratorem, maili nie dostaje. W karcie **Prośby o dostęp** zaznacz **Włącz prośby o dostęp** (domyślnie są wyłączone) i wpisz **Dozwolone domeny e-mail**: po jednej w wierszu albo po przecinku, najwyżej 20. O konto poprosi tylko osoba z adresem dokładnie w jednej z tych domen. Adres w subdomenie, np. ktos@sub.proem.pl, nie przejdzie. E-mail o nowej prośbie dostają ci sami administratorzy co przy zgłoszeniach.',
				'W karcie **Statystyki** (w **Ustawieniach**) dodasz kod narzędzia do statystyk, np. Umami. Zaznacz **Włączone** (domyślnie wyłączone) i wklej kod w pole **Kod do osadzenia w <head>**. Potem wybierz strony: **Strony gry (gracze, projektor)**, **Panel** albo obie. Na strony logowania, zmiany hasła i weryfikacji dwuetapowej kod nie trafia nigdy. Gdy skrypt wysyła dane na inną domenę niż ta, z której się ładuje, wpisz ją w **Dodatkowe domeny**, np. https://api.example.com. Działają tylko adresy https://. Kod uruchomi się u każdego, także u graczy, więc wklejaj tylko kod z zaufanego narzędzia.',
				'Nowa wersja aplikacji trafia na serwer dopiero po ręcznym wdrożeniu w GitHub Actions – numer wersji widać w stopce panelu.',
				'**Symulator graczy** to próba gry z botami przed wydarzeniem. Uruchom grę na tablecie, a symulator otwórz na drugim urządzeniu. Wybierz grę albo wpisz PIN, ustaw **Liczbę botów** (do 300) i kliknij **Start**.',
				'Boty dołączają jak telefony graczy i odpowiadają na każdy typ pytania. Czasem się mylą albo nie odpowiadają, kilka rozłącza się na chwilę i wraca. Gdy połączenie zerwie się samo, bot też wraca. W kolumnie **Stan** widać, kiedy i dlaczego bot się rozłączył. **Zatrzymaj** rozłącza wszystkie boty. Boty rozłączą się też, gdy wybierzesz inną grę. Nie chowaj karty symulatora w trakcie gry. Po próbie usuń raport z tej gry: **Raporty** przy quizie, potem **Usuń raport**.',
				'Gdy żadne okno prowadzącego nie jest połączone z grą, lista w symulatorze pokazuje przy niej „Prowadzący rozłączony od … min”. Taka gra znika sama po 15 minutach, a powrót prowadzącego wcześniej ją zostawia. Żeby usunąć ją od razu, kliknij **Zakończ grę** – serwer rozłączy telefony graczy.',
				'**Podsumowanie** pokazuje rok w liczbach: graczy, gry, kalendarz dni z grami, rekordy, najczęściej grane quizy i listę wszystkich gier. Rok wybierzesz u góry strony. Liczby pochodzą ze statystyk gier, które zbieramy od 16.12.2026. Nie znikają po 90 dniach ani po usunięciu quizu. Starsze gry są w nich tylko wtedy, gdy 16.12.2026 miały jeszcze raport. W kalendarzu dni sprzed pierwszej zapisanej gry są wyszarzone. Daty liczymy według czasu w Polsce. Przycisk **Obejrzyj podsumowanie** pokazuje ten rok jako slajdy na cały ekran. Na slajdach są gracze, kalendarz, rekordowa gra, pytania, podium quizów, czas odpowiedzi i autorzy (imię i pierwsza litera nazwiska). Dotknij prawej części slajdu, żeby przejść dalej, a lewej, żeby wrócić. Przytrzymaj palec na slajdzie, żeby go zatrzymać. Na komputerze działają też strzałki i spacja. Muzyka i ciche dźwięki zaczynają grać po pierwszym dotknięciu albo kliknięciu. Głośnik u góry slajdu wycisza dźwięk, a to urządzenie zapamięta wybór.',
				'Na dole strony **Podsumowanie** jest karta **Podsumowania autorów**. **Twoje podsumowanie** pokazuje te same slajdy z twoimi liczbami, a imię z listy – liczby tej osoby: gry, które poprowadziła, gry na jej quizach (także prowadzone przez kogoś innego), nowe quizy, także usunięte później. Na liście są osoby, które w tym roku stworzyły quiz, poprowadziły grę albo ktoś grał w ich quiz. Slajd bez danych się nie pokazuje, a zamiast slajdu o autorach jest slajd o quizach tej osoby. Autorzy widzą swoje slajdy dopiero po publikacji podsumowania roku.',
				'**Ustawienia → Podsumowanie roku**: wpisz **Data podsumowania** i kliknij **Zapisz**. Liczby obejmą czas od 1 stycznia do tego dnia włącznie. Jeśli podsumowanie jest udostępnione autorom (opis niżej), tego dnia o 10:00 (czas polski) podsumowanie się opublikuje, a autorzy aktywni w tym roku dostaną e-mail w języku swojego panelu, z linkiem do swoich slajdów. Mail nie zdradza liczb. Data musi przypadać w bieżącym roku, najwcześniej dzisiaj. Puste pole oznacza brak publikacji. Po publikacji daty nie da się zmienić, a karta pokazuje, ile maili wyszło. Opublikowane liczby się nie zmieniają, nawet gdy ktoś później usunie quiz albo konto. **Wyślij mail testowy do mnie** wysyła ci taki sam e-mail z linkiem do twojego podsumowania – także przed publikacją.',
				'W tej samej karcie jest przełącznik **Udostępnij autorom podsumowanie** z bieżącym rokiem. Zaznacz go i kliknij **Zapisz**. Domyślnie jest wyłączony: podsumowanie się nie publikuje, maile nie wychodzą, a autor, który otworzy link, zobaczy, że podsumowanie jest niedostępne. Ty nadal widzisz wszystkie podglądy i możesz wysłać mail testowy. Gdy włączysz przełącznik po dacie podsumowania, podsumowanie opublikuje się od razu. Najpierw zapytamy, czy wysłać maile, i podamy ich liczbę. Kliknij **Wyślij**. Wyłączenie po publikacji odbiera autorom dostęp. Ponowne włączenie go przywraca, a maile nie idą drugi raz. Gdy jakiś mail nie wyszedł, karta pokaże, ile maili jest niewysłanych. Rozwiń tę linię, żeby zobaczyć adresatów. **Wyślij ponownie niewysłane** wyśle je jeszcze raz. Ten przycisk działa tylko przy włączonym przełączniku. **Podgląd belki** pokaże ci nad listą quizów belkę taką, jaką zobaczą autorzy, także przed publikacją. Autorzy podglądu nie widzą, a krzyżyk chowa go tylko na twoim ekranie.',
				'**Zgłoszenia**: liczba przy tej pozycji w menu to nowe zgłoszenia. Filtr na górze pokazuje **Otwarte** (nowe i w toku), **Nowe**, **W toku**, **Zamknięte**, **Moje** (wysłane przez ciebie) albo **Wszystkie**. Drugi rząd zawęża listę do rodzaju: **Wszystkie rodzaje**, **Błąd**, **Pomysł** albo **Pytanie**. Oba filtry działają razem. W zgłoszeniu jest **Rozmowa**: wpisz wiadomość i kliknij **Wyślij** albo **Wyślij i zamknij**. Pierwsza wiadomość zmienia status z **Nowe** na **W toku**. Przy zaznaczonym polu **Powiadom zgłaszającego mailem** zgłaszający dostanie e-mail z wiadomością. Gdy zgłaszający coś dopisze, dostaniesz e-mail, a na liście pojawi się **Nowa wiadomość**. Status zmienisz też ręcznie (**Zapisz status**, **Zamknij zgłoszenie**, **Otwórz ponownie**) – bez maila. Kliknij zrzut ekranu, żeby go powiększyć; **Otwórz w nowej karcie** pokaże go osobno. Każda zmiana trafia do **Historia**. **Usuń** kasuje zgłoszenie razem z historią i zrzutem.'
			]
		},
		en: {
			title: 'For administrators',
			summary: 'Users, themes, logo, settings, the player simulator and the year summary.',
			steps: [
				'**Users → Invite a person**: enter the e-mail, name, role (**Author** or **Administrator**) and account language.',
				'The quiz list opens on the **Mine** filter. When you pick another filter, e.g. **All**, the panel remembers it on this device.',
				'The invitation link works for 7 days – after that click **New link**. An account that was never activated (e.g. a typo in the e-mail) can be **deleted**. Active accounts can only be **blocked** – their quizzes stay.',
				'**Access requests** are at the top of the **Users** page. The number next to this menu item shows requests that are waiting. Each request shows the name, email, language and date. Pick a role (**Author** by default) and click **Approve**: the account is created as with **Invite a person**, and the invitation goes out by email in the language from the request. **Reject** sends a polite email with no reason given. Either way the request leaves the list. If email is not set up, copy the invitation link and pass it on to the person. Requests older than 30 days disappear on their own.',
				'**Themes**: screen style, colours, font and logo. Authors pick a theme in the quiz settings. A theme without a logo shows nothing in that spot on the game screen – not even the theme name.',
				'**Settings**: backup status and the **About** section (version, server space). In the **Reports** card, tick the administrators who get an email about a new report and click **Save**. If nobody is ticked, all administrators get the email. A blocked administrator, or someone who is no longer an administrator, gets no emails. In the **Access requests** card, tick **Turn on access requests** (off by default) and fill in **Allowed email domains**: one per line or comma-separated, up to 20. Only people whose address is exactly in one of these domains can ask for an account. An address in a subdomain, e.g. someone@sub.proem.pl, is not accepted. Emails about new requests go to the same administrators as report emails.',
				'In the **Analytics** card (in **Settings**) you can add code from an analytics tool, e.g. Umami. Tick **On** (off by default) and paste the code into **Code to embed in <head>**. Then choose the pages: **Game pages (players, projector)**, **Panel**, or both. The code never runs on the sign-in, password and two-step verification pages. If the script sends data to a different domain than the one it loads from, enter it in **Extra domains**, e.g. https://api.example.com. Only https:// addresses work. The code runs for everyone, players included, so paste only code from a tool you trust.',
				'A new app version reaches the server only after a manual deploy in GitHub Actions – the version number is in the panel footer.',
				'**Player simulator** is a rehearsal with bots before an event. Start the game on the tablet and open the simulator on a second device. Choose the game or enter the PIN, set the **Number of bots** (up to 300) and click **Start**.',
				'Bots join like players’ phones and answer every question type. Sometimes they are wrong or do not answer, and a few disconnect for a moment and come back. If the connection drops on its own, the bot comes back too. The **Status** column shows when and why a bot disconnected. **Stop** disconnects all bots. They also disconnect when you choose another game. Do not hide the simulator tab during the game. After the rehearsal delete the report of this game: **Reports** next to the quiz, then **Delete report**.',
				'When no host window is connected to a game, the simulator list shows “Host disconnected for … min” next to it. Such a game disappears on its own after 15 minutes; if the host comes back earlier, it stays. To remove it right away, click **End game** – the server disconnects the players’ phones.',
				'**Summary** shows the year in numbers: players, games, a calendar of game days, records, the most played quizzes and a list of all games. Pick the year at the top of the page. The numbers come from game statistics collected since 16.12.2026. They do not disappear after 90 days or when a quiz is deleted. Older games are included only if they still had a report on 16.12.2026. Days before the first recorded game are greyed out in the calendar. Dates follow Polish time. The **Watch the summary** button shows the year as full-screen slides. The slides show players, the calendar, the record game, questions, the quiz podium, answer time and authors (first name and the first letter of the surname). Tap the right part of a slide to go on and the left part to go back. Hold your finger on a slide to pause it. On a computer, the arrow keys and the space bar work too. Music and quiet sound effects start after your first tap or click. The speaker at the top of the slide mutes the sound, and this device remembers your choice.',
				'At the bottom of the **Summary** page there is the **Author summaries** card. **Your summary** shows the same slides with your numbers, and a name from the list shows that person’s numbers: games they hosted, games on their quizzes (also hosted by someone else) and new quizzes, including ones deleted later. The list has people who created a quiz, hosted a game or had their quiz played this year. A slide with no data is skipped, and the authors slide is replaced by a slide about the person’s quizzes. Authors see their own slides only after the year summary is published.',
				'**Settings → Year summary**: enter the **Summary date** and click **Save**. The numbers cover 1 January up to and including that day. If the summary is shared with authors (see below), on that day at 10:00 (Polish time) the summary is published, and authors who were active this year get an email in their panel language with a link to their slides. The email does not give away any numbers. The date must be in the current year, today at the earliest. An empty field means no publication. After publication the date can no longer be changed, and the card shows how many emails went out. Published numbers do not change, even if someone later deletes a quiz or an account. **Send me a test email** sends you the same email with a link to your own summary – also before publication.',
				'The same card has the **Share the summary with authors** switch with the current year. Tick it and click **Save**. It is off by default: the summary is not published, no emails go out, and an author who opens the link sees that the summary is not available. You still see all previews and can send a test email. If you turn the switch on after the summary date, the summary is published right away. First we ask whether to send the emails and show how many. Click **Send**. Turning it off after publication takes access away from authors. Turning it back on gives access back, and no emails are sent a second time. If some emails did not go out, the card shows how many are unsent. Expand that line to see the recipients. **Resend unsent emails** sends them again. This button works only when the switch is on. **Banner preview** shows you the banner above the quiz list as authors will see it, also before publication. Authors do not see the preview, and its cross hides it only on your screen.',
				'**Reports**: the number next to this menu item shows new reports. The filter at the top shows **Open** (new and in progress), **New**, **In progress**, **Closed**, **Mine** (sent by you) or **All**. The second row narrows the list by type: **All types**, **Bug**, **Idea** or **Question**. Both filters work together. Each report has a **Conversation**: type a message and click **Send** or **Send and close**. The first message changes the status from **New** to **In progress**. With **Email the reporter** ticked, the reporter gets an email with your message. When the reporter adds something, you get an email and the list shows **New message**. You can also change the status by hand (**Save status**, **Close report**, **Reopen**) – no email is sent. Click the screenshot to enlarge it; **Open in a new tab** shows it on its own. Every change goes into the **History**. **Delete** removes the report together with its history and screenshot.'
			]
		},
		uk: {
			title: 'Для адміністратора',
			summary: 'Користувачі, теми, логотип, налаштування, симулятор гравців і підсумок року.',
			steps: [
				'**Користувачі → Запросити людину**: вкажіть ел. пошту, ім’я, роль (**Автор** або **Адміністратор**) і мову облікового запису.',
				'Список вікторин відкривається з фільтром **Мої**. Коли ви вибираєте інший фільтр, напр. **Усі**, панель запам’ятовує його на цьому пристрої.',
				'Посилання-запрошення діє 7 днів – потім натисніть **Нове посилання**. Обліковий запис, який не активували (напр. через помилку в адресі), можна **видалити**. Активний обліковий запис можна лише **заблокувати** – його вікторини залишаються.',
				'**Запити на доступ** – угорі сторінки **Користувачі**. Число біля цього пункту меню – це запити, які чекають. Біля кожного запиту видно ім’я, e-mail, мову й дату. Виберіть роль (типово **Автор**) і натисніть **Схвалити**: обліковий запис буде створено, як через **Запросити людину**, а запрошення надійде e-mailом мовою із запиту. **Відхилити** надсилає ввічливий e-mail без зазначення причини. В обох випадках запит зникає зі списку. Якщо e-mail не налаштовано, скопіюйте посилання-запрошення й передайте його цій людині. Запити, старші за 30 днів, зникають самі.',
				'**Теми**: стиль екранів, кольори, шрифт і логотип. Автор вибирає тему в налаштуваннях вікторини. Тема без логотипа нічого не показує в цьому місці на екрані гри – навіть назви теми.',
				'**Налаштування**: стан резервних копій і розділ **Про застосунок** (версія, місце на сервері). У картці **Повідомлення** позначте адміністраторів, які отримують e-mail про нове повідомлення, і натисніть **Зберегти**. Якщо нікого не позначено, e-mail отримують усі адміністратори. Заблокований адміністратор або той, хто вже не адміністратор, листів не отримує. У картці **Запити на доступ** позначте **Увімкнути запити на доступ** (типово вимкнено) і впишіть **Дозволені домени e-mail**: по одному в рядку або через кому, не більше 20. Попросити обліковий запис може лише людина з адресою саме в одному з цих доменів. Адреса в піддомені, напр. someone@sub.proem.pl, не підійде. Листи про нові запити отримують ті самі адміністратори, що й листи про повідомлення.',
				'У картці **Статистика** (у **Налаштуваннях**) можна додати код інструмента статистики, напр. Umami. Позначте **Увімкнено** (типово вимкнено) і вставте код у поле **Код для вбудовування в <head>**. Потім виберіть сторінки: **Сторінки гри (гравці, проєктор)**, **Панель** або обидва варіанти. На сторінки входу, зміни пароля та двоетапної перевірки код не потрапляє ніколи. Якщо скрипт надсилає дані на інший домен, ніж той, з якого завантажується, впишіть його в **Додаткові домени**, напр. https://api.example.com. Працюють лише адреси https://. Код виконається в кожного, також у гравців, тому вставляйте лише код із перевіреного інструмента.',
				'Нова версія застосунку потрапляє на сервер лише після ручного розгортання в GitHub Actions – номер версії видно в нижньому колонтитулі панелі.',
				'**Симулятор гравців** – це репетиція гри з ботами перед заходом. Запустіть гру на планшеті, а симулятор відкрийте на другому пристрої. Виберіть гру або введіть PIN, вкажіть **Кількість ботів** (до 300) і натисніть **Старт**.',
				'Боти приєднуються як телефони гравців і відповідають на всі типи питань. Іноді вони помиляються або не відповідають, кілька ботів на хвилинку від’єднуються й повертаються. Якщо з’єднання обірветься само, бот теж повернеться. У стовпці **Стан** видно, коли і чому бот від’єднався. **Зупинити** від’єднує всіх ботів. Боти від’єднуються також, коли ви вибираєте іншу гру. Не ховайте вкладку симулятора під час гри. Після репетиції видаліть звіт цієї гри: **Звіти** біля вікторини, потім **Видалити звіт**.',
				'Коли до гри не під’єднане жодне вікно ведучого, список у симуляторі показує біля неї «Ведучий від’єднаний уже … хв». Така гра зникає сама через 15 хвилин; якщо ведучий повернеться раніше, вона залишається. Щоб видалити її одразу, натисніть **Завершити гру** – сервер від’єднає телефони гравців.',
				'**Підсумок** показує рік у числах: гравців, ігри, календар днів з іграми, рекорди, вікторини, у які грали найчастіше, і список усіх ігор. Рік можна вибрати вгорі сторінки. Числа беруться зі статистики ігор, яку ми збираємо з 16.12.2026. Вона не зникає через 90 днів чи після видалення вікторини. Старіші ігри є в ній лише тоді, коли 16.12.2026 вони ще мали звіт. У календарі дні до першої записаної гри позначені сірим. Дати – за польським часом. Кнопка **Переглянути підсумок** показує цей рік у вигляді слайдів на весь екран. На слайдах: гравці, календар, рекордна гра, питання, подіум вікторин, час відповіді й автори (ім’я та перша літера прізвища). Торкніться правої частини слайда, щоб перейти далі, або лівої, щоб повернутися. Утримуйте палець на слайді, щоб зупинити його. На комп’ютері також працюють стрілки та пробіл. Музика й тихі звуки починають грати після першого дотику чи кліку. Динамік угорі слайда вимикає звук, а цей пристрій запам’ятає ваш вибір.',
				'Унизу сторінки **Підсумок** є картка **Підсумки авторів**. **Ваш підсумок** показує ті самі слайди з вашими числами, а ім’я зі списку – числа цієї людини: ігри, які вона провела, ігри у її вікторини (також проведені кимось іншим) і нові вікторини, також видалені пізніше. У списку – люди, які цього року створили вікторину, провели гру або в чию вікторину хтось грав. Слайд без даних не показується, а замість слайда про авторів є слайд про вікторини цієї людини. Автори бачать свої слайди лише після публікації підсумку року.',
				'**Налаштування → Підсумок року**: вкажіть **Дата підсумку** і натисніть **Зберегти**. Числа охоплять час від 1 січня до цього дня включно. Якщо підсумок відкрито авторам (див. нижче), того дня о 10:00 (за польським часом) підсумок буде опубліковано, а автори, активні цього року, отримають e-mail мовою своєї панелі з посиланням на свої слайди. Лист не розкриває чисел. Дата має бути в поточному році, найраніше сьогодні. Порожнє поле означає, що публікації не буде. Після публікації дату змінити не можна, а картка показує, скільки листів надіслано. Опубліковані числа не змінюються, навіть якщо хтось пізніше видалить вікторину чи обліковий запис. **Надіслати тестовий лист мені** надсилає вам такий самий лист із посиланням на ваш підсумок – також до публікації.',
				'У тій самій картці є перемикач **Відкрити авторам підсумок** з поточним роком. Позначте його і натисніть **Зберегти**. Типово він вимкнений: підсумок не публікується, листи не надсилаються, а автор, який відкриє посилання, побачить, що підсумок недоступний. Ви й далі бачите всі попередні перегляди й можете надіслати тестовий лист. Якщо ввімкнути перемикач після дати підсумку, підсумок буде опубліковано одразу. Спершу ми запитаємо, чи надсилати листи, і покажемо їх кількість. Натисніть **Надіслати**. Вимкнення після публікації забирає в авторів доступ. Повторне ввімкнення повертає його, а листи вдруге не надсилаються. Якщо якісь листи не надійшли, картка покаже, скільки їх не надіслано. Розгорніть цей рядок, щоб побачити адресатів. **Надіслати ненадіслані ще раз** надішле їх знову. Ця кнопка працює лише при ввімкненому перемикачі. **Попередній перегляд банера** покаже вам над списком вікторин банер таким, яким його побачать автори, також до публікації. Автори попереднього перегляду не бачать, а хрестик ховає його лише на вашому екрані.',
				'**Повідомлення**: число біля цього пункту меню – це нові повідомлення. Фільтр угорі показує **Відкриті** (нові й у роботі), **Нові**, **У роботі**, **Закриті**, **Мої** (надіслані вами) або **Усі**. Другий ряд звужує список за типом: **Усі типи**, **Помилка**, **Ідея** або **Питання**. Обидва фільтри працюють разом. У повідомленні є **Розмова**: напишіть повідомлення і натисніть **Надіслати** або **Надіслати й закрити**. Перше повідомлення змінює статус з **Нові** на **У роботі**. Якщо позначено **Повідомити автора електронною поштою**, автор отримає e-mail з вашим повідомленням. Коли автор щось допише, ви отримаєте e-mail, а в списку з’явиться **Нове повідомлення**. Статус можна змінити й вручну (**Зберегти статус**, **Закрити повідомлення**, **Відкрити знову**) – без e-mailу. Натисніть знімок екрана, щоб збільшити його; **Відкрити в новій вкладці** покаже його окремо. Кожна зміна потрапляє в **Історія**. **Видалити** стирає повідомлення разом з історією та знімком.'
			]
		}
	}
];

/** Krótkie podpowiedzi „?” w panelu; `section` = id sekcji Pomocy z pełnym opisem. */
export const HELP_TIPS = {
	team: {
		section: 'settings',
		pl: 'Jeden telefon na drużynę. Przy dołączaniu wpisuje się nazwę drużyny i imiona. Czas na naradę pokazuje pytanie, zanim drużyny mogą odpowiadać.',
		en: 'One phone per team. When joining, players enter a team name and members. Team discussion time shows the question before teams can answer.',
		uk: 'Один телефон на команду. Під час приєднання вводять назву команди й імена. Час на обговорення показує питання, перш ніж команди можуть відповідати.'
	},
	nick: {
		section: 'settings',
		pl: 'Losowe lub własne – gracz może zmienić losowy nick na swój (filtr słów). Tylko losowe – nikt nie wpisze nic nieodpowiedniego. Tylko własne – każdy wpisuje imię lub nick.',
		en: 'Random or custom – players may replace the random nickname with their own (word filter). Random only – nobody can type anything inappropriate. Custom only – everyone types a name or nickname.',
		uk: 'Випадкові або власні – гравець може замінити випадковий нікнейм своїм (фільтр слів). Лише випадкові – ніхто не введе нічого неприйнятного. Лише власні – кожен вводить ім’я чи нікнейм.'
	},
	points: {
		section: 'settings',
		pl: 'Zwykłe – do 1000 punktów, szybciej znaczy więcej. Podwójne – dwa razy więcej (np. na finał). Bez – pytanie na rozgrzewkę, nie zmienia rankingu.',
		en: 'Standard – up to 1000 points, faster means more. Double – twice as many (e.g. for the finale). None – a warm-up question that does not change the ranking.',
		uk: 'Звичайні – до 1000 балів, що швидше, то більше. Подвійні – удвічі більше (напр. на фінал). Без балів – розминкове питання, не змінює рейтинг.'
	},
	translation: {
		section: 'create',
		pl: 'Druga linia pod pytaniem, mniejszą czcionką – np. tłumaczenie na lekcję języka. Można zostawić puste.',
		en: 'A second line under the question in a smaller font – e.g. a translation for a language lesson. Can be left empty.',
		uk: 'Другий рядок під питанням меншим шрифтом – напр. переклад для уроку мови. Можна залишити порожнім.'
	},
	screen: {
		section: 'host',
		pl: 'Komputer z drugim ekranem: otwiera osobne okno dla projektora. Przeciągnij je na drugi ekran i naciśnij F (nie na swoim monitorze – schowane okno się nie odświeża). Na Twoim ekranie zostaje widok prowadzącego z graczami i przyciskami. Tablet z obrazem na telewizorze: wystarczy Pełny ekran.',
		en: 'Computer with a second screen: opens a separate window for the projector. Drag it to the second screen and press F (not on your own monitor – a hidden window does not refresh). Your screen keeps the host view with players and buttons. Tablet mirrored to a TV: just use Full screen.',
		uk: 'Комп’ютер із другим екраном: відкриває окреме вікно для проєктора. Перетягніть його на другий екран і натисніть F (не на своєму моніторі – сховане вікно не оновлюється). На вашому екрані залишається вигляд ведучого з гравцями й кнопками. Планшет із зображенням на телевізорі: достатньо «Повний екран».'
	},
	share: {
		section: 'reports',
		pl: '„Może prowadzić grę” – uruchamia quiz, ale nie zmienia pytań. „Może edytować i prowadzić” – zmienia pytania i prowadzi, ale nie usunie quizu ani nie udostępni go dalej.',
		en: '“Can host the game” – runs the quiz but cannot change questions. “Can edit and host” – changes questions and hosts, but cannot delete the quiz or share it further.',
		uk: '«Може проводити гру» – запускає вікторину, але не змінює питань. «Може редагувати й проводити» – змінює питання й проводить, але не видалить вікторину й не поділиться нею далі.'
	}
} satisfies Record<string, { section: string; pl: string; en: string; uk: string }>;

export type HelpTipId = keyof typeof HELP_TIPS;

/** **pogrubienie** → <strong>; reszta tekstu escapowana (treść jest nasza, ale bez wyjątków od escapowania). */
export function helpHtml(s: string) {
	const esc = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	return esc.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}
