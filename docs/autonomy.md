# Automatyzacja Proem Quiz

Zgłoszenie z etykietą `automation:ready` (nadaną przez właściciela) → **Supervisor** uruchamia kodera Claude
w świeżym checkoutcie → testy (po porażce koder ma jedną poprawkę na podstawie logu) → PR → prośba o review
Codexa → **Opiekun PR** scala, gdy CI jest zielone, Codex nie ma uwag dla aktualnego SHA, nie ma konfliktu,
a żadna zmieniona ścieżka nie jest chroniona. Konflikt z `main` i uwagi Codexa Opiekun zleca do automatycznej
poprawki (sekcja „Automatyczne poprawki”). Wdrożenie na Mikrusa zostaje ręczne.

Kod: `infra/autonomy/`. Testy: `tests/autonomy.test.mjs` (część `npm test`).

## Codzienna obsługa (ściąga)

| Chcę… | Robię |
|---|---|
| zlecić zadanie | issue na GitHubie z opisem i kryteriami odbioru + etykiety `automation:ready` i `role:code` |
| zobaczyć postęp | komentarze automatu pod issue i PR-em (link do PR-a, testy, koszt) |
| zareagować na problem | filtr etykiety `automation:needs-human` – komentarz mówi dlaczego; popraw sam albo zdejmij etykietę i nadaj `automation:ready` ponownie |
| wznowić zgłoszenie po „wyczerpane próby” | na workerze `cd ~/trusted && node infra/autonomy/supervisor/run-once.mjs --reset-attempts <N>`, potem `automation:ready` (automat sam oddaje takie zgłoszenie człowiekowi z tym poleceniem w komentarzu) |
| wdrożyć na Mikrusa | jak dotąd: Actions → „Build i deploy” → Run workflow |
| zawęzić auto-merge | `autoMergePaths` w `~/.config/proem/autonomy.json` na workerze (domyślnie `["**"]` = cały kod poza `protectedPaths`) |
| przeczytać, co zrobił automat | issue z etykietą `automation:report` – raport dzienny: scalone, co sprawdzić po deployu, poprawki, co czeka |
| zatrzymać automat | `touch ~/.local/state/proem-autonomy/SUPERVISOR_PAUSE` (i/lub `MERGE_PAUSE`); wznowienie: usuń plik |
| sprawdzić koszty | Claude Console → workspace `proem-quiz` (limit 200 USD/mies.) |
| zaktualizować automat po zmianach w `infra/` | na workerze: `cd ~/trusted && git pull --ff-only` |
| sprawdzić, czy worker jest zdrowy | `node infra/autonomy/doctor.mjs` |
| Codex ma limit / nie odpowiada | nic – Opiekun sam ponawia prośbę o review po 1 h, 2 h, potem co 4 h; po 24 h bez skutku oznacza PR `automation:needs-human` |

## Granice

| Kto | Ma | Nie ma |
|---|---|---|
| Koder Claude (użytkownik `proem-test`) | narzędzia Read/Glob/Grep/Edit/Write w świeżym checkoutcie, klucz API | powłoki, sieci, tokenu GitHuba, dostępu do `~worker` |
| Testy (użytkownik `proem-test`) | świeży HOME, cache npm, `CHROME_PATH` | tokenu GitHuba, klucza API, Dockera, dostępu do `~worker` |
| Publikacja (Supervisor) | token instalacji GitHub App (1 h, w zmiennej środowiskowej) | dowolnych poleceń od modelu |
| Opiekun PR | ten sam token, merge z `sha` = sprawdzony head | `Actions: write`, `Workflows`, administracji |

- Polityka (ścieżki auto-merge, chronione, wymagane checki, limity) pochodzi wyłącznie z pliku hosta
  `~/.config/proem/autonomy.json`, nigdy z gałęzi ani treści issue.
- Treść issue to dane wejściowe. Start daje tylko etykieta `automation:ready` nadana przez osobę z `allowedLabelers`.
- Skrypty uruchamiaj z zaufanego checkoutu `main` (`~/trusted`), aktualizowanego ręcznie.
- Auto-merge (decyzja właściciela, #142): cały kod poza `protectedPaths` z `infra/autonomy/lib/config.mjs`.
  Zawsze człowiek: CI (`.github/`), `.claude/`, `AGENTS.md`, `scripts/`, `infra/`, Docker, `package*.json`,
  migracje (`drizzle/**`), połączenie z bazą, konta/sesje/2FA (`src/lib/server/auth*`, `hooks.server`, logowanie,
  zaproszenia, reset, `panel/security`, `panel/2fa-setup`, `panel/users`), dostęp do plików (`media`, `game-media`,
  `media-access.ts`), proces serwera (`server/index.js`, `net.js`, `cli.js`) i `.env*`. Silnik gry
  (`server/game/**`, `server/realtime.js`) i `schema.ts` idą automatycznie – zmiana tabel i tak wymaga migracji.
- Uwaga P1 od Codexa: poprawka automatyczna, ale scalenie tylko po przeglądzie człowieka.

## Automatyczne poprawki (#142)

| Sytuacja | Co robi automat | Limit, potem człowiek |
|---|---|---|
| testy nie przeszły przy nowym zgłoszeniu | koder dostaje fragment logu (błąd, oczekiwany element, linia testu) i poprawia; testy od nowa | `fixes.maxTestFixes` (1) |
| konflikt PR-a z `main` | Opiekun zleca „refresh”: Supervisor scala `main` do gałęzi PR-a (zwykły merge, bez force-push), konflikty rozwiązuje koder, pełne testy, nowy commit, nowe review Codexa | `fixes.maxRefresh` (2) na PR |
| Codex zgłosił uwagi do aktualnego SHA | Opiekun zleca „codex”: koder poprawia albo uzasadnia nietrafną uwagę (wtedy człowiek), pełne testy, nowy commit, nowe review | `fixes.maxCodexRounds` (2) na PR |
| `main` przesunął się w trakcie biegu nowego zgłoszenia (#192) | gałąź PR-a powstaje na aktualnym `main`, a przetestowana łatka jest na niego przenoszona (`git apply`, potem `--3way`); opis PR-a podaje obie bazy, pełne CI sprawdza wersję po przeniesieniu. Bez tego zmiana CI na `main` blokowała push (bot nie ma uprawnienia `workflows`) | konflikt łatki z nowym `main` → człowiek (wystarczy ponownie nadać `automation:ready`); taka próba **nie jest liczona** do `maxAutoAttempts` |
| zbyt wiele PR-ów naraz | Supervisor nie bierze nowego zgłoszenia, gdy otwartych PR-ów automatu jest `maxOpenPrs` (1) lub więcej – zgłoszenia idą po kolei, każde startuje od `main` z poprzednim PR-em już scalonym (równoległe biegi kończyły się konfliktami, 13.12) | – |

Poprawki mają pierwszeństwo przed nowymi zgłoszeniami. Kolejka i liczniki są w `state.json` (`fixQueue`, `fixes`),
historia do raportu w `fixLog`. Push poprawki jest fast-forward: jeśli ktoś zmienił gałąź w trakcie, GitHub go
odrzuci, a PR trafi do człowieka. Logi biegu: `~/runs/pr-<N>-<rodzaj>-…/`.

Raport dzienny: Opiekun raz dziennie po `report.hourUtc` (domyślnie 4:00 UTC) dodaje komentarz w issue
`Raport automatu` (etykieta `automation:report`, zakładane samo; albo `report.issue` w konfiguracji).

## Instalacja na workerze

Piaskownica (jako administrator VM): osobny użytkownik `proem-test` uruchamia Claude'a, kod kodera i testy.
Nie ma dostępu do katalogu `worker` (klucze, stan, zaufany checkout).

```bash
sudo useradd -m -s /bin/bash proem-test
sudo chmod 700 /home/worker
sudo install -d -o proem-test -g worker -m 2770 /srv/proem-runs
echo 'worker ALL=(proem-test) NOPASSWD: ALL' | sudo tee /etc/sudoers.d/proem-test
sudo chmod 440 /etc/sudoers.d/proem-test && sudo visudo -c
```

Zaufany checkout i konfiguracja (jako `worker`):

```bash
sudo -iu worker
git clone https://github.com/swider8814/proem-quiz.git ~/trusted
cd ~/trusted && npm ci --ignore-scripts
cp infra/autonomy/policy.example.json ~/.config/proem/autonomy.json
chmod 600 ~/.config/proem/autonomy.json
exit
```

Chromium dla piaskownicy (jako administrator):

```bash
sudo -iu proem-test bash -c 'cd /tmp && npm i --no-save playwright-core@1.65 >/dev/null && npx --no-install playwright-core install chromium && node --input-type=module -e "import { chromium } from \"playwright-core\"; console.log(chromium.executablePath())"'
```

Wynik wpisz jako `chromePath` w `~/.config/proem/autonomy.json` workera, potem jako `worker`:

```bash
cd ~/trusted && node infra/autonomy/doctor.mjs --create-labels
```

Token do prośby o review Codexa (Codex nie odpowiada botom, tylko kontom połączonym z Codexem):
https://github.com/settings/personal-access-tokens/new → nazwa `proem-quiz-codex-review`, wygaśnięcie 1 rok,
Resource owner: swider8814, **Only select repositories → proem-quiz**, Repository permissions:
**Pull requests: Read and write** (nic więcej). Zapis na workerze (wklej token, nie będzie widoczny):

```bash
sudo -u worker bash -c 'read -rsp "Token: " t; echo; umask 077; printf "CODEX_REQUEST_TOKEN=%s\n" "$t" > ~/.config/proem/codex-requester.env'
```

Komentarz „@codex review” pojawi się jako Twój i liczy się w Twoim limicie Codexa; push, PR i merge
nadal robi bot. Doctor pokazuje, kiedy token wygasa (ostrzeżenie na 30 dni przed).

`doctor` sprawdza klucze (chmod 600), GitHub App i jej uprawnienia, ruleset `main`, etykiety, narzędzia
i flagi `claude`, piaskownicę (czy `proem-test` NIE czyta kluczy ani nie zmienia zaufanego checkoutu),
Chromium oraz czystość zaufanego checkoutu. Zaczynamy, gdy pokaże „Wszystko gotowe”.

## Pierwszy przebieg

1. Właściciel zakłada zgłoszenie z etykietami `automation:ready` i `role:code`, np.
   „Pilot automatyzacji: scenariusz próby Proem Quiz 16.12” z treścią: *Dodaj wyłącznie
   docs/rehearsal-16-12.md. Opisz PIN i QR, audio na projektorze, odpowiedź na telefonie, reconnect
   i zakończenie rundy. Użyj fikcyjnych przykładów.*
2. Podgląd (bez zapisu, bez modelu):
   `node infra/autonomy/supervisor/run-once.mjs --issue <N>`
3. Wykonanie: `node infra/autonomy/supervisor/run-once.mjs --issue <N> --apply`
   → PR + komentarz „@codex review”. Raport: `~/runs/issue-<N>-…/report.json`.
4. Po CI i odpowiedzi Codexa: `node infra/autonomy/keeper/run-once.mjs` (podgląd), potem `--apply`.

## Harmonogram (dopiero po udanym pilocie)

```bash
sudo loginctl enable-linger worker
install -d -m 0700 ~/.config/systemd/user
cp infra/autonomy/systemd/proem-autonomy-* ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now proem-autonomy-supervisor.timer proem-autonomy-keeper.timer
journalctl --user -u proem-autonomy-supervisor -n 50 --no-pager
```

Jednostki startują w trybie tylko do odczytu. Wykonanie włącza osobno plik
`~/.config/proem/supervisor.env` / `keeper.env` z linią `PROEM_ARGS=--apply`.

## Hamulce

| Co | Jak |
|---|---|
| Wstrzymaj nowe zadania | `touch ~/.local/state/proem-autonomy/SUPERVISOR_PAUSE` |
| Wstrzymaj scalanie | `touch ~/.local/state/proem-autonomy/MERGE_PAUSE` |
| Pomiń jeden PR | etykieta `keeper:hold` |
| Budżet | pauza przy `budgets.pauseAt` USD w miesiącu (licznik w `state.json`), limit na bieg `budgets.perRun` |
| Wszystko | `systemctl --user stop proem-autonomy-supervisor.timer proem-autonomy-keeper.timer` |

Wznowienie po awarii: etykieta `automation:running` bez trwającego biegu jest zamieniana na
`automation:needs-human` z komentarzem. Prośba o review ma klucz PR + head SHA, więc restart jej nie dubluje.
