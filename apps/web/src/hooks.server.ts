import { env } from 'cloudflare:workers';
import type { Handle } from '@sveltejs/kit/hooks';
import { and, eq, gt } from 'drizzle-orm';
import * as schema from '@planilhaestudos/shared/db/schema';
import {
	DEMO_SESSION_COOKIE,
	createAuth,
	ensureUserProvisionedWithPlan
} from '$lib/server/auth';
import { getDbContext } from '$lib/server/db';

const D1_BOOKMARK_COOKIE = 'x-d1-bookmark';

export const handle: Handle = async ({ event, resolve }) => {
	const incomingBookmark = event.cookies.get(D1_BOOKMARK_COOKIE) ?? null;
	const { db, getBookmark } = await getDbContext(incomingBookmark);

	event.locals.user = null;
	event.locals.sessionId = null;
	event.locals.d1Bookmark = incomingBookmark;

	// 1. Verifica sessão Better Auth padrão
	try {
		const auth = createAuth(db, event.url.origin);
		const baSession = await auth.api.getSession({ headers: event.request.headers });
		if (baSession?.user && baSession?.session) {
			const [dbUser] = await db
				.select()
				.from(schema.user)
				.where(eq(schema.user.id, baSession.user.id))
				.limit(1);

			if (dbUser) {
				const activePlanId =
					dbUser.activePlanId ?? (await ensureUserProvisionedWithPlan(db, dbUser.id));
				event.locals.user = {
					id: dbUser.id,
					name: dbUser.name,
					email: dbUser.email,
					timezone: dbUser.timezone || env.DEFAULT_TIMEZONE || 'America/Recife',
					activePlanId
				};
				event.locals.sessionId = baSession.session.id;
			}
		}
	} catch {
		// Prossegue para fallback de sessão demo ou visitante anônimo
	}

	// 2. Fallback: verifica cookie de Estação Demo (1-clique)
	if (!event.locals.user) {
		const demoToken = event.cookies.get(DEMO_SESSION_COOKIE);
		if (demoToken) {
			const [sess] = await db
				.select()
				.from(schema.session)
				.where(
					and(
						eq(schema.session.token, demoToken),
						gt(schema.session.expiresAt, new Date())
					)
				)
				.limit(1);

			if (sess) {
				const [dbUser] = await db
					.select()
					.from(schema.user)
					.where(eq(schema.user.id, sess.userId))
					.limit(1);
				if (dbUser) {
					const activePlanId =
						dbUser.activePlanId ??
						(await ensureUserProvisionedWithPlan(db, dbUser.id, {
							includeExampleSessions: true
						}));
					event.locals.user = {
						id: dbUser.id,
						name: dbUser.name,
						email: dbUser.email,
						timezone: dbUser.timezone || 'America/Recife',
						activePlanId
					};
					event.locals.sessionId = sess.id;
				}
			}
		}
	}

	const response = await resolve(event);

	// Persiste bookmark D1 para consistência Read-Your-Own-Writes em réplicas globais
	const nextBookmark = getBookmark();
	if (nextBookmark && nextBookmark !== incomingBookmark) {
		response.headers.append(
			'Set-Cookie',
			`${D1_BOOKMARK_COOKIE}=${encodeURIComponent(nextBookmark)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=300`
		);
	}

	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

	return response;
};
