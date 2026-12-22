import { eq } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import * as schema from '@planilhaestudos/shared/db/schema';
import { getDbContext } from '$lib/server/db';
import { getSessionsAndAgendaView } from '$lib/server/repos/study-repo';

export const load: PageServerLoad = async ({ parent, locals, url }) => {
	const { activePlanId } = await parent();
	const weekParam = url.searchParams.get('semana');
	const weekNumber = weekParam ? Number(weekParam) : 1;

	const { db } = await getDbContext(locals.d1Bookmark);
	const [[userRow], view] = await Promise.all([
		db
			.select({ calendarFeedToken: schema.user.calendarFeedToken })
			.from(schema.user)
			.where(eq(schema.user.id, locals.user!.id))
			.limit(1),
		getSessionsAndAgendaView(db, locals.user!.id, activePlanId, {
			weekNumber: weekNumber > 0 ? weekNumber : undefined
		})
	]);

	return {
		...view,
		selectedWeek: weekNumber,
		calendarUrl: userRow?.calendarFeedToken
			? `${url.origin}/api/calendar/${userRow.calendarFeedToken}.ics`
			: null
	};
};
