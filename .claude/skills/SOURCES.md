# Skąd są skille w tym folderze

Kopie skilli z zewnętrznych projektów, wrzucone do repo, żeby korzystały z nich wszystkie sesje agentów
(także worker na proem-worker). Aktualizuje je człowiek – agent ich nie zmienia.

| Folder | Źródło | Wersja | Licencja |
|---|---|---|---|
| `miodkuj/` | własny skill fundacji | – | – |
| `impeccable/` | https://github.com/pbakaus/impeccable | 4.13.1 | Apache 2.0 (`impeccable/LICENSE`, `impeccable/NOTICE.md`) |
| `ui-ux-pro-max/` | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill | 2.15.0 | MIT (`ui-ux-pro-max/LICENSE`) |
| `taste-skill/` | https://github.com/Leonxlnx/taste-skill | 2.5.1 | MIT (`taste-skill/LICENSE`) |
| `modern-web-guidance/` | https://github.com/GoogleChrome/modern-web-guidance-src (npm `modern-web-guidance`) | 2026_11_16 | Apache 2.0 (`modern-web-guidance/LICENSE`, `THIRD_PARTY_NOTICES`) |

## Zmiany względem oryginałów
- `impeccable/`: bez folderu `scripts/` (launcher pobiera i uruchamia program z sieci). Pozostałe pliki bez zmian.
- `taste-skill/`: bez folderów `scripts/` i `assets/` (bramka i gotowe sekcje stron sprzedażowych); w `SKILL.md`
  usunięty blok `hooks:` z nagłówka, bo uruchamiał nieobecny `scripts/gate.mjs`.
- `ui-ux-pro-max/`: bez `scripts/tests/`.
- Wszystkie pliki: końce linii zamienione z CRLF na LF.
