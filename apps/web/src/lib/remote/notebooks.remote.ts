import { env, waitUntil } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { command, getRequestEvent, query } from '$app/server';
import {
	SemanticSearchQuerySchema,
	UpsertNotebookEntrySchema
} from '@planilhaestudos/shared/validators';
import { getDbContext } from '$lib/server/db';
import { searchNotebooksHybrid, upsertNotebookEntry } from '$lib/server/repos/study-repo';

export const saveNotebookEntryCommand = command(UpsertNotebookEntrySchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	const res = await upsertNotebookEntry(db, event.locals.user.id, input);

	waitUntil(
		(async () => {
			try {
				if (res.shouldReindex) {
					await env.JOBS_QUEUE.send({
						type: 'INDEX_NOTEBOOK_VECTOR',
						entryId: res.entryId,
						planId: res.planId,
						userId: event.locals.user!.id
					});
				}
				env.ANALYTICS.writeDataPoint({
					blobs: ['notebook_saved', res.planId, input.reviewStatus ?? 'nao'],
					doubles: [(input.summaryNotes ?? '').length],
					indexes: [event.locals.user!.id]
				});
			} catch {
				// Silencioso em dev
			}
		})()
	);

	return res;
});

export const searchNotebooksQuery = query(SemanticSearchQuerySchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	return await searchNotebooksHybrid(db, event.locals.user.id, input);
});
