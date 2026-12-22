import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDbContext } from '$lib/server/db';
import { assertPlanOwnership, invalidatePlanCaches } from '$lib/server/repos/study-repo';

export const POST: RequestHandler = async ({ params, locals, request }) => {
	if (!locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(locals.d1Bookmark);
	await assertPlanOwnership(db, locals.user.id, params.planId);

	const payload = await request.text();
	const id = env.POMODORO_DO.idFromName(`plan:${params.planId}`);
	const stub = env.POMODORO_DO.get(id);

	const res = await stub.fetch(
		new Request(`https://pomodoro.internal/command?planId=${encodeURIComponent(params.planId)}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: payload
		})
	);

	await invalidatePlanCaches(params.planId);
	return res;
};
