import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { ulid } from 'ulidx';
import type { RequestHandler } from './$types';
import * as schema from '@planilhaestudos/shared/db/schema';
import { getDbContext } from '$lib/server/db';
import { assertPlanOwnership } from '$lib/server/repos/study-repo';

export const POST: RequestHandler = async ({ params, locals, request }) => {
	if (!locals.user) error(401, 'Não autenticado');

	const { db } = await getDbContext(locals.d1Bookmark);
	const [entry] = await db
		.select()
		.from(schema.notebookEntries)
		.where(eq(schema.notebookEntries.id, params.entryId))
		.limit(1);

	if (!entry) error(404, 'Anotação não encontrada');
	await assertPlanOwnership(db, locals.user.id, entry.planId);

	const formData = await request.formData();
	const file = formData.get('file');
	if (!(file instanceof File)) {
		return Response.json({ error: 'Arquivo inválido.' }, { status: 400 });
	}
	if (file.size > 15 * 1024 * 1024) {
		return Response.json({ error: 'Tamanho máximo permitido: 15 MB.' }, { status: 413 });
	}

	const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
	const attId = ulid();
	const r2Key = `users/${locals.user.id}/notebooks/${entry.id}/${attId}-${safeName}`;
	let bytes = await file.arrayBuffer();
	let mimeType = file.type || 'application/octet-stream';

	// Tenta otimizar imagens via Cloudflare Images binding quando disponível na Edge
	if (mimeType.startsWith('image/') && env.IMAGES) {
		try {
			const stream = new Response(bytes).body;
			if (stream) {
				const transformed = await env.IMAGES.input(stream)
					.transform({ width: 1600, fit: 'scale-down' })
					.output({ format: 'image/webp', quality: 85 });
				const outRes = transformed.response();
				bytes = await outRes.arrayBuffer();
				mimeType = 'image/webp';
			}
		} catch {
			// Em dev local sem binding remoto Images, preserva os bytes originais
		}
	}

	await env.FILES_R2.put(r2Key, bytes, {
		httpMetadata: { contentType: mimeType },
		customMetadata: { userId: locals.user.id, entryId: entry.id }
	});

	await db.insert(schema.notebookAttachments).values({
		id: attId,
		notebookEntryId: entry.id,
		r2Key,
		fileName: file.name,
		mimeType,
		sizeBytes: bytes.byteLength
	});

	return Response.json({
		ok: true,
		attachment: {
			id: attId,
			r2Key,
			fileName: file.name,
			mimeType,
			sizeBytes: bytes.byteLength
		}
	});
};
