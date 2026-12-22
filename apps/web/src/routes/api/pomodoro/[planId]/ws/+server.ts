import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDbContext } from '$lib/server/db';
import { assertPlanOwnership } from '$lib/server/repos/study-repo';

export const GET: RequestHandler = async ({ params, locals, request }) => {
	if (!locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(locals.d1Bookmark);
	await assertPlanOwnership(db, locals.user.id, params.planId);

	const id = env.POMODORO_DO.idFromName(`plan:${params.planId}`);
	const stub = env.POMODORO_DO.get(id);

	const upgrade = request.headers.get('Upgrade');
	if (upgrade && upgrade.toLowerCase() === 'websocket') {
		return await stub.fetch(
			new Request(`https://pomodoro.internal/ws?planId=${encodeURIComponent(params.planId)}`, {
				headers: request.headers
			})
		);
	}

	return await stub.fetch(
		new Request(`https://pomodoro.internal/state?planId=${encodeURIComponent(params.planId)}`)
	);
};
