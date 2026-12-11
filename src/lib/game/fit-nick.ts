/**
 * Nick na podium łamie się tylko między słowami (#208). Każde słowo jest w osobnym `.w` (bez łamania); gdy najdłuższe
 * słowo nie mieści się w szerokości elementu, czcionka maleje – najwyżej do `MIN` rozmiaru z CSS. Jeśli i wtedy słowo
 * się nie mieści (np. 20 liter bez spacji), dostaje klasę `force-break` i może złamać się w środku.
 * Przelicza się po zmianie szerokości stopnia (rozmiar okna, zmniejszanie podium przez fitPodium) i po wczytaniu czcionek.
 */
const MIN = 0.7;

export function fitNick(node: HTMLElement) {
	let frame = 0;
	const widest = () => Math.max(0, ...[...node.querySelectorAll<HTMLElement>('.w')].map((w) => w.getBoundingClientRect().width));
	const run = () => {
		node.style.fontSize = '';
		node.classList.remove('force-break');
		const max = node.clientWidth;
		if (!max) return;
		const base = parseFloat(getComputedStyle(node).fontSize);
		let fs = base;
		for (let i = 0; i < 12 && widest() > max + 0.5 && fs > base * MIN; i++) {
			fs = Math.max(base * MIN, fs * Math.min(0.97, max / widest()));
			node.style.fontSize = `${fs}px`;
		}
		if (widest() > max + 0.5) node.classList.add('force-break');
	};
	const schedule = () => {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(run);
	};
	run();
	const ro = new ResizeObserver(schedule);
	if (node.parentElement) ro.observe(node.parentElement);
	void document.fonts?.ready.then(schedule);
	return {
		destroy() {
			cancelAnimationFrame(frame);
			ro.disconnect();
		}
	};
}
