import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDbContext } from '$lib/server/db';
import { assertPlanOwnership } from '$lib/server/repos/study-repo';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Não autenticado');
	const { db } = await getDbContext(locals.d1Bookmark);
	await assertPlanOwnership(db, locals.user.id, params.planId);

	const id = env.STUDY_COACH.idFromName(`coach:${params.planId}`);
	const stub = env.STUDY_COACH.get(id);
	return await stub.fetch(new Request('https://coach.internal/history'));
};

export const POST: RequestHandler = async ({ params, locals, request }) => {
	if (!locals.user) error(401, 'Não autenticado');

	try {
		const rl = await env.AI_LIMITER.limit({ key: `ai:${locals.user.id}` });
		if (!rl.success) {
			return Response.json(
				{ error: 'Limite de requisições ao Mentor IA atingido. Aguarde 1 minuto.' },
				{ status: 429 }
			);
		}
	} catch {
		// Continua se limiter indisponível localmente
	}

	const { db } = await getDbContext(locals.d1Bookmark);
	await assertPlanOwnership(db, locals.user.id, params.planId);

	const body = (await request.json()) as {
		mode?: 'chat' | 'drill';
		message?: string;
		disciplineSlug?: string;
		topicLabel?: string;
		count?: number;
	};

	const id = env.STUDY_COACH.idFromName(`coach:${params.planId}`);
	const stub = env.STUDY_COACH.get(id);
	const endpoint = body.mode === 'drill' ? 'https://coach.internal/drill' : 'https://coach.internal/chat';

	return await stub.fetch(
		new Request(endpoint, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				...body,
				planId: params.planId,
				userId: locals.user.id
			})
		})
	);
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Não autenticado');
	const { db } = await getDbContext(locals.d1Bookmark);
	await assertPlanOwnership(db, locals.user.id, params.planId);

	const id = env.STUDY_COACH.idFromName(`coach:${params.planId}`);
	const stub = env.STUDY_COACH.get(id);
	return await stub.fetch(new Request('https://coach.internal/history', { method: 'DELETE' }));
};
