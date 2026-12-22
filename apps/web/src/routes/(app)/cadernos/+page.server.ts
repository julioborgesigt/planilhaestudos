import type { PageServerLoad } from './$types';
import { getDbContext } from '$lib/server/db';
import { getNotebooksWorkspace } from '$lib/server/repos/study-repo';

export const load: PageServerLoad = async ({ parent, locals, url }) => {
	const { activePlanId } = await parent();
	const disciplineSlug = url.searchParams.get('disciplina') ?? undefined;
	const { db } = await getDbContext(locals.d1Bookmark);
	return await getNotebooksWorkspace(db, locals.user!.id, activePlanId, disciplineSlug);
};
