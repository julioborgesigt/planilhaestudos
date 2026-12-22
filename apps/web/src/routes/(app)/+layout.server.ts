import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { getDbContext } from '$lib/server/db';
import { listUserPlans } from '$lib/server/repos/study-repo';

export const load: LayoutServerLoad = async ({ locals }) => {
	if (!locals.user || !locals.user.activePlanId) {
		redirect(302, '/login');
	}

	const { db } = await getDbContext(locals.d1Bookmark);
	const plans = await listUserPlans(db, locals.user.id);
	const activePlan = plans.find((p) => p.id === locals.user!.activePlanId) ?? plans[0];

	return {
		user: locals.user,
		plans,
		activePlanId: activePlan?.id ?? locals.user.activePlanId,
		activePlanName: activePlan?.name ?? 'Plano Delegado PCPE'
	};
};
