import { env } from 'cloudflare:workers';
import type { RequestHandler } from './$types';
import { createAuth } from '$lib/server/auth';
import { getDbContext } from '$lib/server/db';
import { verifyTurnstileToken } from '$lib/server/turnstile';

const handler: RequestHandler = async ({ request, url, getClientAddress }) => {
	const ip = request.headers.get('cf-connecting-ip') ?? getClientAddress?.() ?? '127.0.0.1';

	if (request.method === 'POST') {
		try {
			const rl = await env.AUTH_LIMITER.limit({ key: `auth:${ip}` });
			if (!rl.success) {
				return Response.json(
					{ error: 'Muitas tentativas. Aguarde 1 minuto e tente novamente.' },
					{ status: 429 }
				);
			}
		} catch {
			// Ignora se limiter não disponível em teste isolado
		}

		if (url.pathname.endsWith('/sign-up/email') || url.pathname.endsWith('/sign-in/email')) {
			const turnstileHeader = request.headers.get('x-turnstile-token');
			const validTurnstile = await verifyTurnstileToken(turnstileHeader, ip);
			if (!validTurnstile) {
				return Response.json(
					{ error: 'Falha na verificação anti-bot (Cloudflare Turnstile).' },
					{ status: 403 }
				);
			}
		}
	}

	const { db } = await getDbContext();
	const auth = createAuth(db, url.origin);
	return await auth.handler(request);
};

export const GET = handler;
export const POST = handler;
