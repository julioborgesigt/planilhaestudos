import type { PageServerLoad } from './$types';
import { getDbContext } from '$lib/server/db';
import { getSessionsAndAgendaView } from '$lib/server/repos/study-repo';

export const load: PageServerLoad = async ({ parent, locals, url }) => {
	const { activePlanId } = await parent();
	const weekParam = url.searchParams.get('semana');
	const weekNumber = weekParam ? Number(weekParam) : 1;
	const disciplineId = url.searchParams.get('disciplina') || undefined;
	const statusFilter = url.searchParams.get('status') || undefined;

	const { db } = await getDbContext(locals.d1Bookmark);
	const view = await getSessionsAndAgendaView(db, locals.user!.id, activePlanId, {
		weekNumber: weekNumber > 0 ? weekNumber : undefined,
		disciplineId,
		statusFilter
	});

	return {
		...view,
		selectedWeek: weekNumber,
		selectedDisciplineId: disciplineId ?? '',
		selectedStatus: statusFilter ?? ''
	};
};
