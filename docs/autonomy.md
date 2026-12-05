# Automatyzacja Proem Quiz (pilot: pakiety A + B)

Zgłoszenie z etykietą `automation:ready` (nadaną przez właściciela) → **Supervisor** uruchamia kodera Claude
w świeżym checkoutcie → testy → PR → prośba o review Codexa → **Opiekun PR** scala, gdy CI jest zielone,
Codex nie ma uwag dla aktualnego SHA, a zmienione ścieżki są na liście auto-merge. Wdrożenie na Mikrusa
zostaje ręczne.

Kod: `infra/autonomy/`. Testy: `tests/autonomy.test.mjs` (część `npm test`).

## Granice

| Kto | Ma | Nie ma |
|---|---|---|
| Koder Claude | narzędzia Read/Glob/Grep/Edit/Write w świeżym checkoutcie, klucz API | powłoki, sieci, tokenu GitHuba |
| Testy | świeży HOME, cache npm, `CHROME_PATH` | tokenu GitHuba, klucza API, Dockera |
| Publikacja (Supervisor) | token instalacji GitHub App (1 h, w zmiennej środowiskowej) | dowolnych poleceń od modelu |
| Opiekun PR | ten sam token, merge z `sha` = sprawdzony head | `Actions: write`, `Workflows`, administracji |

- Polityka (ścieżki auto-merge, chronione, wymagane checki, limity) pochodzi wyłącznie z pliku hosta
  `~/.config/proem/autonomy.json`, nigdy z gałęzi ani treści issue.
- Treść issue to dane wejściowe. Start daje tylko etykieta `automation:ready` nadana przez osobę z `allowedLabelers`.
- Skrypty uruchamiaj z zaufanego checkoutu `main` (`~/trusted`), aktualizowanego ręcznie.
- Pilot: auto-merge wyłącznie dla `docs/rehearsal-16-12.md`. Wszystko inne trafia do człowieka (`automation:needs-human`).

## Instalacja na workerze (użytkownik `worker`)

```bash
sudo -iu worker
git clone https://github.com/swider8814/proem-quiz.git ~/trusted
cd ~/trusted && npm ci --ignore-scripts
npx --no-install playwright-core install chromium
node --input-type=module -e 'import { chromium } from "playwright-core"; console.log(chromium.executablePath())'
cp infra/autonomy/policy.example.json ~/.config/proem/autonomy.json
nano ~/.config/proem/autonomy.json      # chromePath = wynik polecenia wyżej
chmod 600 ~/.config/proem/autonomy.json
node infra/autonomy/doctor.mjs --create-labels
```

`doctor` sprawdza klucze (chmod 600), GitHub App i jej uprawnienia, ruleset `main`, etykiety, narzędzia
i flagi `claude`, Chromium oraz czystość zaufanego checkoutu. Zaczynamy, gdy pokaże „Wszystko gotowe”.

## Pierwszy przebieg (pilot)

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
