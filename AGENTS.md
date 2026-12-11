# Proem Quiz – wskazówki dla agentów

Aplikacja do quizów na żywo z pytaniami audio, używana na wydarzeniach fundacji,
także przez dzieci. SvelteKit 3 (adapter-node) + Socket.IO + SQLite (Drizzle), Node 22, Docker.
Model zagrożeń: `docs/threat-model.md`.

## Uruchamianie i testy
- `npm run check` – TypeScript + Svelte
- `npm run build` – build produkcyjny (wymagany przed testami e2e)
- `npm test` – testy jednostkowe i Socket.IO (wymaga ffmpeg)
- `npm run test:e2e` – testy HTTP i bezpieczeństwa na osobnym procesie serwera
- `npm run test:ui` – cała gra i edytor w Chrome (prowadzący + telefony); `CHROME_PATH` wskazuje przeglądarkę
- `npm run test:load` – 300 graczy przez Socket.IO, serwer na jednym rdzeniu (progi opóźnień i RAM)
- `npm run test:load:media` – pełny serwer na jednym rdzeniu, 300 telefonów naraz pobiera obrazki odpowiedzi
- Nowy test jednostkowy wystarczy nazwać `tests/<nazwa>.test.mjs` albo `tests/<nazwa>.test.ts` – `npm test` znajdzie go
  sam, bez zmian w `package.json`. Nowy test e2e (z osobnym procesem serwera) = wpis na liście w `tests/run-e2e.mjs`.
  Nowy test UI = plik `tests/<nazwa>.e2e.mjs`.

## Ikony
- Wszystkie ikony pochodzą z zestawu **Lucide** (https://lucide.dev, licencja ISC – `static/licenses/lucide.txt`),
  wklejone jako ścieżki SVG w `src/lib/Icon.svelte` (bez zależności w czasie działania).
- Nie rysuj ikon samodzielnie i nie przepisuj ich z pamięci. Skopiuj ścieżki z oficjalnego pliku,
  np. `npm pack lucide-static` → `package/icons/<nazwa>.svg`, i dopisz nazwę ikony Lucide w komentarzu.
- Bez emoji i znaków Unicode jako ikon w interfejsie.

## Pomoc i polskie teksty
- Każda zmiana, którą widzi autor quizu, prowadzący albo gracz (nowa opcja, zmieniony przycisk, inne zachowanie),
  wymaga aktualizacji Pomocy w tym samym PR-ze: `src/lib/help/content.ts`, wersje **PL, EN i UK** (tyle samo kroków
  i wskazówek – pilnuje tego `tests/help.test.ts`). Nazwy przycisków i pól pisz dokładnie jak w panelu, pogrubione `**…**`.
- Pomocy **nie** zmieniaj przy poprawkach czysto wizualnych, które nie zmieniają tego, co użytkownik ma wiedzieć albo zrobić:
  wyrównanie, odstępy, kolory, pasek przewijania, wygląd po najechaniu lub dotknięciu, animacje, poprawki układu na telefonie.
  Warunek: te same opcje, te same nazwy przycisków i pól, te same kroki. W opisie PR-a napisz wtedy jednym zdaniem,
  dlaczego Pomoc zostaje bez zmian.
- Polskie teksty widoczne dla ludzi (Pomoc, napisy w panelu i grze, komunikaty) pisz i sprawdzaj według skilla
  **Miodkuj**: `.claude/skills/miodkuj/SKILL.md`. Jeśli masz narzędzie Skill, użyj go; jeśli nie – przeczytaj
  `SKILL.md` oraz `references/plain-polish.md`, `references/polish-patterns.md` i `references/eval.md` i zastosuj je
  do polskiej wersji przed oddaniem zmian. Prosty, bezpośredni polski, bez urzędniczych zwrotów i kalek z angielskiego.
- W tekstach aplikacji, Pomocy, dokumentacji i komentarzach nie odwołujemy się do innych aplikacji quizowych
  (np. Kahoot). Opisujemy zachowanie własnymi słowami.

## Skille projektowe (wygląd i UX)
W `.claude/skills/` są skille do pracy nad wyglądem (źródła i licencje: `.claude/skills/SOURCES.md`). Używaj ich przy
każdej zmianie interfejsu: nowy widok, układ, poprawki wyglądu.
- **impeccable** – krytyka, dopracowanie, typografia, układ (`reference/critique.md`, `polish.md`, `typeset.md`,
  `layout.md`). Panel i ekran gry to tryb **Operate**: precyzja i spójność są ważniejsze niż efekty.
- **ui-ux-pro-max** – dostępność, cele dotyku, typografia, formularze (`references/quick-reference.md`;
  `scripts/search.py` przeszukuje lokalne dane).
- **modern-web-guidance** – aktualne wzorce HTML/CSS/JS z obsługą przeglądarek i zamiennikami (`guides/`).
- **taste-skill** – tylko do oceny, czy coś nie wygląda szablonowo. Jego reguły (zdjęcia, efekty, sekcje) są dla stron
  sprzedażowych – w quizie ich nie stosuj.

Zasady:
- Nie pobieraj kodu z sieci: nie uruchamiaj launchera impeccable (`scripts/impeccable` – celowo go nie ma) ani
  `npx modern-web-guidance`. Czytaj pliki lokalne: kontekst projektu z tego pliku i z kodu, przewodniki z
  `modern-web-guidance/guides/` (szukaj przez `grep -ril`).
- Zasady tego pliku wygrywają z podpowiedziami skilli: ikony tylko z Lucide (nie Phosphor ani Heroicons), bez nowych
  czcionek z Google Fonts, Pomoc i polskie teksty jak wyżej.
- Plików skilli nie zmieniaj; aktualizuje je człowiek.

## Okna z pytaniem
- Nie używaj natywnych `confirm()`, `alert()` ani `prompt()`. Pytania i potwierdzenia: `ask()` / `choose()`
  z `#lib/dialog.svelte.js` (jedno okno w stylu aplikacji, `ConfirmDialog.svelte` w głównym layoucie).
- Formularze POST: `use:enhance={send({ confirm: () => ({ message, confirmLabel }) })}` – przycisk potwierdzenia
  nazwany czynnością („Usuń”, „Zablokuj”), przy akcjach niszczących czerwony.
- W testach przeglądarkowych odpowiadaj na okno przez `appDialogs(page)` z `tests/_helpers.mjs`.

## Pull requesty
- Po otwarciu PR-a i po każdej poprawce do uwag Codexa poproś o review: `scripts/codex-review.sh <numer PR>`
  (dodaje tylko komentarz „@codex review”). Automatyczne review w Codexie jest wyłączone.
- Agent nie zmienia `scripts/codex-review.sh` ani `.claude/settings.json` (zgoda na skrypt opiera się na jego treści);
  zmiany w nich robi i przegląda człowiek.

## Code Review Rules
- Pisz review **po polsku**.
- Priorytety: (1) bezpieczeństwo kont i 2FA, (2) stabilność procesu podczas gry na żywo,
  (3) dane i bezpieczeństwo dzieci, (4) uczciwość gry, (5) działanie na telefonach (zwłaszcza iOS Safari).
- Zgłaszaj tylko problemy, które potrafisz uzasadnić konkretnym scenariuszem (dane wejściowe → skutek).
- Kontrola dostępu musi opierać się na `event.route.id`, nie na surowym `url.pathname`.
- Wszystkie dane od klienta Socket.IO są niezaufane: sprawdzaj typ i długość, bez `String()` na obiektach;
  handler nie może rzucić nieobsłużonego wyjątku.
- Poprawne odpowiedzi ani punkty za bieżące pytanie nie mogą trafić do gracza przed fazą `reveal`.
- Limity prób muszą być rezerwowane synchronicznie, przed operacjami asynchronicznymi.
- Każda nowa luka powinna mieć test regresji w `tests/`.
- Nie zgłaszaj stylu kodu, nazewnictwa ani braku funkcji opisanych jako przyszłe etapy w README.
- Nie zgłaszaj braku aktualizacji Pomocy, jeśli zmiana jest czysto wizualna (patrz „Pomoc i polskie teksty”): nie dodaje
  opcji, nie zmienia nazw przycisków ani pól, kroków ani działania. Brak Pomocy zgłaszaj tylko wtedy, gdy potrafisz wskazać
  konkretne zdanie w Pomocy, które po zmianie jest nieprawdziwe, albo nową rzecz, której użytkownik bez Pomocy nie znajdzie.
