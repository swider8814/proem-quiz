/**
 * Układ siatki odsłaniania obrazka (#149). Serwer podaje siatkę poziomą (np. 8×6); dla obrazka pionowego
 * (wysokość > szerokość) kolumny i wiersze zamieniają się miejscami, żeby pola były bliżej kwadratu.
 * Liczba pól się nie zmienia, więc kolejność odsłaniania z serwera (`order`) nadal pasuje.
 * Brak wymiarów obrazka (jeszcze się nie wczytał albo błąd) – siatka bez zmian.
 */
export function revealLayout(cols: number, rows: number, width: number, height: number): { cols: number; rows: number } {
	return width > 0 && height > width ? { cols: rows, rows: cols } : { cols, rows };
}
