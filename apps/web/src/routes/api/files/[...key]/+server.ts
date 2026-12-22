import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Não autenticado');

	const key = params.key;
	if (!key || (!key.startsWith(`users/${locals.user.id}/`) && !key.startsWith(`exports/${locals.user.id}/`))) {
		error(403, 'Acesso negado a este objeto R2.');
	}

	const obj = await env.FILES_R2.get(key);
	if (!obj) error(404, 'Arquivo não encontrado no Cloudflare R2.');

	const headers = new Headers();
	headers.set(
		'Content-Type',
		obj.httpMetadata?.contentType ?? 'application/octet-stream'
	);
	headers.set('Cache-Control', 'private, max-age=3600');

	return new Response(obj.body, { status: 200, headers });
};
