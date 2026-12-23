import { error } from '@sveltejs/kit';
import * as v from 'valibot';
import { eq } from 'drizzle-orm';
import { command, getRequestEvent } from '$app/server';
import * as schema from '@planilhaestudos/shared/db/schema';
import {
	CreatePlanFromTemplateSchema,
	ResetCycleCursorSchema,
	ToggleEditalTopicSchema,
	UpdateCycleSlotSchema,
	UpdateDisciplineWeightSchema,
	UpdatePlanSettingsSchema
} from '@planilhaestudos/shared/validators';
import { getDbContext } from '$lib/server/db';
import {
	assertPlanOwnership,
	createNewPlanFromPcpeTemplate,
	resetCycleCursor,
	toggleEditalTopicField,
	updateCycleSlot,
	updateDisciplineWeightAndCycleHours,
	updatePlanSettings
} from '$lib/server/repos/study-repo';

export const toggleEditalTopicCommand = command(ToggleEditalTopicSchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	return await toggleEditalTopicField(db, event.locals.user.id, input);
});

export const updateDisciplineWeightCommand = command(
	UpdateDisciplineWeightSchema,
	async (input) => {
		const event = getRequestEvent();
		if (!event.locals.user) error(401, 'Não autenticado');

		const { db } = await getDbContext(event.locals.d1Bookmark);
		return await updateDisciplineWeightAndCycleHours(db, event.locals.user.id, input);
	}
);

export const updatePlanSettingsCommand = command(UpdatePlanSettingsSchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	return await updatePlanSettings(db, event.locals.user.id, input);
});

export const updateCycleSlotCommand = command(UpdateCycleSlotSchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	return await updateCycleSlot(db, event.locals.user.id, input);
});

export const resetCycleCursorCommand = command(ResetCycleCursorSchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	return await resetCycleCursor(db, event.locals.user.id, input);
});

export const createPlanCommand = command(CreatePlanFromTemplateSchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	return await createNewPlanFromPcpeTemplate(db, event.locals.user.id, input);
});

export const switchActivePlanCommand = command(
	v.object({ planId: v.pipe(v.string(), v.minLength(1)) }),
	async (input) => {
		const event = getRequestEvent();
		if (!event.locals.user) error(401, 'Não autenticado');

		const { db } = await getDbContext(event.locals.d1Bookmark);
		await assertPlanOwnership(db, event.locals.user.id, input.planId);

		await db
			.update(schema.user)
			.set({ activePlanId: input.planId, updatedAt: new Date() })
			.where(eq(schema.user.id, event.locals.user.id));

		return { activePlanId: input.planId };
	}
);
