import { env, waitUntil } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { command, getRequestEvent } from '$app/server';
import {
	AutoAllocateDayBlocksSchema,
	CreateExtraBlockSchema,
	DeleteStudyBlockSchema,
	UpdateStudyBlockSchema,
	UpdateStudyDaySchema
} from '@planilhaestudos/shared/validators';
import { getDbContext } from '$lib/server/db';
import {
	autoAllocateDayWithCycles,
	createExtraStudyBlock,
	deleteExtraStudyBlock,
	updateStudyBlockAndSync,
	updateStudyDayConfig
} from '$lib/server/repos/study-repo';

export const updateStudyBlockCommand = command(UpdateStudyBlockSchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	const result = await updateStudyBlockAndSync(db, event.locals.user.id, input);

	waitUntil(
		(async () => {
			try {
				if (result.notebookChanged && result.notebookEntryId) {
					await env.JOBS_QUEUE.send({
						type: 'INDEX_NOTEBOOK_VECTOR',
						entryId: result.notebookEntryId,
						planId: result.planId,
						userId: event.locals.user!.id
					});
				}
				env.ANALYTICS.writeDataPoint({
					blobs: ['block_updated', result.planId, result.disciplineSlug ?? 'none'],
					doubles: [input.minutesStudied ?? 0, input.questionsResolved ?? 0],
					indexes: [event.locals.user!.id]
				});
			} catch {
				// Não bloqueia fluxo principal em caso de fila local indisponível
			}
		})()
	);

	return result;
});

export const autoAllocateDayCommand = command(AutoAllocateDayBlocksSchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	return await autoAllocateDayWithCycles(
		db,
		event.locals.user.id,
		input.planId,
		input.date,
		input.onlyEmptyBlocks
	);
});

export const createExtraBlockCommand = command(CreateExtraBlockSchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	return await createExtraStudyBlock(db, event.locals.user.id, input);
});

export const deleteExtraBlockCommand = command(DeleteStudyBlockSchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	return await deleteExtraStudyBlock(db, event.locals.user.id, input.blockId);
});

export const updateStudyDayCommand = command(UpdateStudyDaySchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	return await updateStudyDayConfig(db, event.locals.user.id, input);
});
