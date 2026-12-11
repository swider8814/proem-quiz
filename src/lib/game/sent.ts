import { withUnit } from './slider.js';

/**
 * Podgląd wysłanej odpowiedzi na telefonie (#202): co gracz sam wybrał – kafelek (kolor, kształt, tekst) albo wpisany
 * tekst / wartość suwaka. Liczony tylko z wyboru gracza i treści pytania, bez danych z serwera o poprawności:
 * przed fazą `reveal` telefon nie wie, czy odpowiedź jest dobra.
 */
export type SentAnswer =
	| { kind: 'tile'; i: number; label: string; image?: string; thumb?: 'up' | 'down' }
	| { kind: 'value'; label: string }
	| { kind: 'order' };

type SentQuestion = {
	type: string;
	thumbs?: boolean;
	answers?: string[];
	answerAlts?: (string | null)[];
	answerImages?: (string | null)[];
	slider?: { unit: string; unitPosition?: string };
};

type Payload = { choice?: number | boolean; text?: string; value?: number; order?: unknown };

export function sentAnswer(q: SentQuestion, p: Payload, words: { true: string; false: string }, num: (n: number) => string): SentAnswer | null {
	switch (q.type) {
		case 'choice':
		case 'audio':
		case 'poll': {
			if (typeof p.choice !== 'number') return null;
			const i = p.choice;
			// Ten sam opis co nazwa kafelka dla czytnika ekranu: tekst, opis obrazka albo litera.
			const label = q.answers?.[i] || q.answerAlts?.[i] || String.fromCharCode(65 + i);
			const image = q.answerImages?.[i] || undefined;
			return { kind: 'tile', i, label, ...(image ? { image } : {}) };
		}
		case 'truefalse':
			if (typeof p.choice !== 'boolean') return null;
			// Prawda = kafelek a1, fałsz = a0 – jak przyciski na telefonie.
			return { kind: 'tile', i: p.choice ? 1 : 0, label: p.choice ? words.true : words.false, ...(q.thumbs ? { thumb: p.choice ? 'up' : 'down' } : {}) } as SentAnswer;
		case 'text':
			return typeof p.text === 'string' && p.text ? { kind: 'value', label: p.text } : null;
		case 'slider':
			return typeof p.value === 'number' && Number.isFinite(p.value) ? { kind: 'value', label: withUnit(num(p.value), q.slider?.unit, q.slider?.unitPosition) } : null;
		case 'order':
			return { kind: 'order' };
		default:
			return null;
	}
}
