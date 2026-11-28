import { error, fail } from '@sveltejs/kit';
import QRCode from 'qrcode';
import type { Actions, PageServerLoad } from './$types';
import { buildSnapshot, canHost, loadQuiz, quizAccess, quizReadyProblem } from '#lib/server/quizzes.js';
import { games } from '#lib/server/games.js';
import { saveReport } from '#lib/server/reports.js';
import { errText, panelDict } from '#lib/i18n/panel.js';

export const load: PageServerLoad = ({ params, locals }) => {
	if (!canHost(quizAccess(locals.user!, params.id))) error(404, panelDict(locals.lang).err.quizNotFound);
	const loaded = loadQuiz(params.id)!;
	return { quiz: { id: loaded.quiz.id, title: loaded.quiz.title, questionCount: loaded.questions.length } };
};

export const actions: Actions = {
	start: async ({ params, locals, url }) => {
		if (!canHost(quizAccess(locals.user!, params.id))) error(404, panelDict(locals.lang).err.quizNotFound);
		const snapshot = buildSnapshot(params.id);
		if (!snapshot || snapshot.questions.length === 0) return fail(400, { error: panelDict(locals.lang).err.noQuestions });
		// Zapis przyjmuje szkice – niekompletne pytanie zatrzymuje start (edytor pokazuje, czego brakuje).
		const problem = quizReadyProblem(params.id);
		if (problem) {
			const why = errText(locals.lang, problem.key).replace(/[.]$/, '');
			return fail(400, { error: panelDict(locals.lang).err.notReady(problem.n, why.charAt(0).toLowerCase() + why.slice(1)) });
		}
		const hostId = locals.user!.id;
		const { pin, hostToken } = games().create(snapshot, hostId, {
			onEnd: (report) => {
				try {
					saveReport(hostId, report);
				} catch (e) {
					console.error('[raporty] zapis nie powiódł się', e);
				}
			}
		});
		const host = url.host;
		const joinUrl = `${url.origin}/play?pin=${pin}`;
		return {
			game: {
				pin,
				hostToken,
				joinHost: host,
				qr: await QRCode.toDataURL(joinUrl, { margin: 1, width: 320 })
			}
		};
	}
};
