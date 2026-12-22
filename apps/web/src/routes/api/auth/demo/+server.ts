import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import * as schema from '@planilhaestudos/shared/db/schema';
import { DEMO_SESSION_COOKIE, createOrReuseDemoSession } from '$lib/server/auth';
import { getDbContext } from '$lib/server/db';

export const POST: RequestHandler = async ({ cookies, request }) => {
	const body = (await request.json().catch(() => ({}))) as { reset?: boolean };
	const { db } = await getDbContext();
	const demo = await createOrReuseDemoSession(db, Boolean(body.reset));

	cookies.set(DEMO_SESSION_COOKIE, demo.sessionToken, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: 60 * 60 * 24 * 30
	});

	return Response.json({ ok: true, planId: demo.planId });
};

export const DELETE: RequestHandler = async ({ cookies }) => {
	const tok = cookies.get(DEMO_SESSION_COOKIE);
	if (tok) {
		const { db } = await getDbContext();
		await db.delete(schema.session).where(eq(schema.session.token, tok));
	}
	cookies.delete(DEMO_SESSION_COOKIE, { path: '/' });
	return Response.json({ ok: true });
};
