import type { PageServerLoad } from './$types';
import { getDbContext } from '$lib/server/db';
import { getTodayStationData } from '$lib/server/repos/study-repo';

export const load: PageServerLoad = async ({ parent, locals, url }) => {
	const { activePlanId } = await parent();
	const requestedDate = url.searchParams.get('data') ?? undefined;
	const { db } = await getDbContext(locals.d1Bookmark);
	return await getTodayStationData(db, locals.user!.id, activePlanId, requestedDate);
};
