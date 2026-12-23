import { env, waitUntil } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { command, getRequestEvent, query } from '$app/server';
import {
	AppendDrillMistakesSchema,
	DeleteNotebookAttachmentSchema,
	DeleteNotebookEntrySchema,
	SemanticSearchQuerySchema,
	UpsertNotebookEntrySchema
} from '@planilhaestudos/shared/validators';
import { getDbContext } from '$lib/server/db';
import {
	appendDrillMistakesToNotebook,
	deleteNotebookAttachment,
	deleteNotebookEntry,
	searchNotebooksHybrid,
	upsertNotebookEntry
} from '$lib/server/repos/study-repo';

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

export const deleteNotebookEntryCommand = command(DeleteNotebookEntrySchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	const res = await deleteNotebookEntry(db, event.locals.user.id, input.entryId);

	waitUntil(
		(async () => {
			try {
				await env.JOBS_QUEUE.send({
					type: 'DELETE_NOTEBOOK_VECTOR',
					entryId: res.entryId
				});
				for (const r2Key of res.r2Keys) {
					await env.FILES_R2.delete(r2Key);
				}
			} catch {
				// Ignora se fila/R2 não estiverem conectados em dev
			}
		})()
	);

	return res;
});

export const deleteNotebookAttachmentCommand = command(
	DeleteNotebookAttachmentSchema,
	async (input) => {
		const event = getRequestEvent();
		if (!event.locals.user) error(401, 'Não autenticado');

		const { db } = await getDbContext(event.locals.d1Bookmark);
		const res = await deleteNotebookAttachment(db, event.locals.user.id, input.attachmentId);

		waitUntil(
			(async () => {
				try {
					await env.FILES_R2.delete(res.r2Key);
				} catch {
					// Ignora em dev
				}
			})()
		);

		return res;
	}
);

export const appendDrillMistakesCommand = command(AppendDrillMistakesSchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	const res = await appendDrillMistakesToNotebook(db, event.locals.user.id, input);

	waitUntil(
		(async () => {
			try {
				await env.JOBS_QUEUE.send({
					type: 'INDEX_NOTEBOOK_VECTOR',
					entryId: res.entryId,
					planId: res.planId,
					userId: event.locals.user!.id
				});
			} catch {
				// Ignora em dev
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
