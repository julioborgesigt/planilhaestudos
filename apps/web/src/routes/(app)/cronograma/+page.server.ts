import type { PageServerLoad } from './$types';
import { getDbContext } from '$lib/server/db';
import { getDashboardData } from '$lib/server/repos/study-repo';

export const load: PageServerLoad = async ({ parent, locals }) => {
	const { activePlanId } = await parent();
	const { db } = await getDbContext(locals.d1Bookmark);
	return await getDashboardData(db, locals.user!.id, activePlanId);
};
