import { error } from '@sveltejs/kit';
import { command, getRequestEvent } from '$app/server';
import { CompleteRevisionItemSchema } from '@planilhaestudos/shared/validators';
import { getDbContext } from '$lib/server/db';
import { completeOrAdvanceRevision } from '$lib/server/repos/study-repo';

export const handleRevisionActionCommand = command(CompleteRevisionItemSchema, async (input) => {
	const event = getRequestEvent();
	if (!event.locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(event.locals.d1Bookmark);
	return await completeOrAdvanceRevision(db, event.locals.user.id, input);
});
