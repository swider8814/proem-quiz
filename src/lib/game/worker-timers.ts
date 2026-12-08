// Timery symulatora graczy oparte na takcie z Web Workera (karta w tle spowalnia zwykłe setTimeout).
// Gdy workera nie da się uruchomić, działa zwykły setInterval.
import type { Timers } from './bots.js';

export function workerTimers(): Timers & { dispose(): void } {
	const queue = new Map<number, { at: number; fn: () => void }>();
	let seq = 0;
	const run = () => {
		const now = Date.now();
		for (const [id, t] of queue) {
			if (t.at > now) continue;
			queue.delete(id);
			try {
				t.fn();
			} catch {
				/* błąd jednego bota nie zatrzymuje pozostałych */
			}
		}
	};
	let worker: Worker | null = null;
	let fallback: ReturnType<typeof setInterval> | null = null;
	const useFallback = () => {
		worker?.terminate();
		worker = null;
		fallback ??= setInterval(run, 50);
	};
	try {
		worker = new Worker(new URL('./tick-worker.ts', import.meta.url), { type: 'module' });
		worker.onmessage = run;
		worker.onerror = useFallback;
	} catch {
		useFallback();
	}
	return {
		set(fn, ms) {
			const id = ++seq;
			queue.set(id, { at: Date.now() + ms, fn });
			return id;
		},
		clear(id) {
			queue.delete(id as number);
		},
		dispose() {
			worker?.terminate();
			worker = null;
			if (fallback) clearInterval(fallback);
			fallback = null;
			queue.clear();
		}
	};
}
