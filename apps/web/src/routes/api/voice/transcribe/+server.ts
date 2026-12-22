import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Não autenticado');

	const audioBuffer = await request.arrayBuffer();
	if (audioBuffer.byteLength === 0) {
		return Response.json({ error: 'Áudio vazio.' }, { status: 400 });
	}

	try {
		const rl = await env.AI_LIMITER.limit({ key: `whisper:${locals.user.id}` });
		if (!rl.success) {
			return Response.json({ error: 'Limite de transcrições por minuto atingido.' }, { status: 429 });
		}
	} catch {
		// Continua
	}

	try {
		const bytes = Array.from(new Uint8Array(audioBuffer));
		const res = (await env.AI.run('@cf/openai/whisper-large-v3-turbo' as Parameters<typeof env.AI.run>[0], {
			audio: bytes,
			language: 'pt'
		} as never)) as { text?: string };

		return Response.json({
			ok: true,
			text: res?.text?.trim() ?? '',
			provider: 'workers_ai_whisper'
		});
	} catch {
		return Response.json(
			{
				ok: false,
				error:
					'Binding remoto Workers AI Whisper não conectado neste ambiente local. Em navegadores compatíveis, use também o ditado nativo Web Speech API.'
			},
			{ status: 503 }
		);
	}
};
