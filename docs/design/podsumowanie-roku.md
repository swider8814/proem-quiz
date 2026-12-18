# Podsumowanie roku – projekt

Dwa widoki z trwałych statystyk gier (`game_stats`, `quiz_events` – #283). Dane w prototypie są przykładowe.

## 1. Strona w panelu (tylko admin): „Podsumowanie”
Pozycja w menu panelu admina, `/panel/summary`. Przełącznik lat (2026, 2027…). Układ:
- lewa, szeroka kolumna: kalendarz w siatce (Pn–Nd) – każdy dzień z grami pokolorowany wg liczby graczy w tym dniu
  (do 30: jasnożółty `#fff1c2`, 31–60: `--gold`, ponad 60: granat z białym tekstem), dzień z liczbą graczy dużą cyfrą
  i „1 gra / 2 gry”; dni sprzed startu statystyk wyszarzone; legenda pod spodem. Dla całego roku: 12 miesięcy pod sobą
  (albo mniejsze miesiące w siatce), bieżący rok do dzisiaj.
- pod kalendarzem lista „Wszystkie gry”: data, quiz, liczba graczy.
- prawa kolumna: granatowa karta z liczbą graczy i gier; lista faktów (rekordowa gra, najlepszy dzień, quizy stworzone,
  aktywni autorzy, pytania audio %, poprawne odpowiedzi %); „Najczęściej grane” – top 3 z liczbą gier, graczy i autorem.
- przycisk „Obejrzyj podsumowanie” → widok 2.

## 2. Podsumowanie w formie stories: `podsumowanie-roku-prototyp.html`
Klikalny prototyp (otwórz w przeglądarce). Zasady:
- slajd 9:16; na telefonie pełny ekran, na większym ekranie na środku, a po bokach powiększone, rozmyte plamy kolorów
  slajdu, które płynnie zmieniają barwę;
- paski postępu u góry, auto-przejście ~5 s; dotyk: lewa ⅓ wstecz, reszta dalej, przytrzymanie = pauza; strzałki i ←/→, spacja;
- przejście: nowy slajd rozlewa się kołem od miejsca dotknięcia (od boku przy strzałkach);
- na każdym slajdzie jedna wielka ikona Lucide, wysunięta zza krawędzi, w odcieniu tła (zawsze pod treścią): dynamiczny
  wjazd, potem stały delikatny ruch (dryf + kołysanie), dopóki slajd jest widoczny;
- nagłówki wchodzą słowo po słowie, liczby nabijają się od zera i lekko „podskakują” na końcu;
- taśmy z przesuwającym się tekstem (~50 px/s) na starcie, przy liczbie graczy i w finale;
- `prefers-reduced-motion`: bez animacji i bez auto-przejścia, od razu stan końcowy.
