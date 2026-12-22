import { asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { strToU8 } from 'fflate';
import { ensureD1Schema } from '@planilhaestudos/shared/db/migrate';
import * as schema from '@planilhaestudos/shared/db/schema';
import type { PlatformQueueMessage } from '@planilhaestudos/shared/types';
import { generatePlanExportXlsxBytes } from './xlsx-io.ts';

export async function handleQueueBatch(
	batch: MessageBatch<PlatformQueueMessage>,
	env: Env
): Promise<void> {
	await ensureD1Schema(env.DB);
	const db = drizzle(env.DB, { schema });

	for (const msg of batch.messages) {
		try {
			await processSingleQueueMessage(msg.body, db, env);
			msg.ack();
		} catch (err) {
			console.error('Queue message processing failed:', msg.body.type, err);
			msg.retry();
		}
	}
}

export async function processSingleQueueMessage(
	payload: PlatformQueueMessage,
	db: ReturnType<typeof drizzle<typeof schema>>,
	env: Env
): Promise<void> {
	if (payload.type === 'INDEX_NOTEBOOK_VECTOR') {
		const [entry] = await db
			.select()
			.from(schema.notebookEntries)
			.where(eq(schema.notebookEntries.id, payload.entryId))
			.limit(1);

		if (!entry) return;

		const [disc] = await db
			.select({ slug: schema.planDisciplines.slug })
			.from(schema.planDisciplines)
			.where(eq(schema.planDisciplines.id, entry.disciplineId))
			.limit(1);

		const fullText = [
			`Tópico: ${entry.topicText}`,
			entry.leiSecaArticles ? `Lei Seca: ${entry.leiSecaArticles}` : '',
			entry.jurisprudencia ? `Jurisprudência STF/STJ: ${entry.jurisprudencia}` : '',
			entry.summaryNotes ? `Resumo: ${entry.summaryNotes}` : '',
			entry.doubtsAttention ? `Atenção: ${entry.doubtsAttention}` : ''
		]
			.filter(Boolean)
			.join('\n');

		try {
			const emb = (await env.AI.run('@cf/baai/bge-m3', {
				text: [fullText.slice(0, 6000)]
			})) as { data?: number[][] };
			const values = emb?.data?.[0];

			if (values && values.length > 0) {
				await env.NOTES_VECTORIZE.upsert([
					{
						id: entry.id,
						values,
						metadata: {
							planId: entry.planId,
							userId: payload.userId,
							disciplineSlug: disc?.slug ?? 'geral',
							studyDate: entry.studyDate
						}
					}
				]);
			}
		} catch {
			// Em dev local offline sem binding remoto AI/Vectorize, marca timestamp processado sem falhar fila
		}

		await db
			.update(schema.notebookEntries)
			.set({ vectorIndexedAt: new Date() })
			.where(eq(schema.notebookEntries.id, entry.id));
		return;
	}

	if (payload.type === 'DELETE_NOTEBOOK_VECTOR') {
		try {
			await env.NOTES_VECTORIZE.deleteByIds([payload.entryId]);
		} catch {
			// Ignora em modo offline
		}
		return;
	}

	if (payload.type === 'SEND_TRANSACTIONAL_EMAIL') {
		try {
			await env.SEND_EMAIL.send({
				from: 'noreply@estudos-pcpe.app',
				to: payload.to,
				subject: payload.subject,
				html: payload.html,
				text: payload.text
			});
		} catch {
			// Emulado localmente
		}
		try {
			env.ANALYTICS.writeDataPoint({
				blobs: ['email_sent', payload.subject.slice(0, 64)],
				doubles: [1],
				indexes: [payload.to]
			});
		} catch {
			// Ignora telemetria em teste
		}
		return;
	}

	if (payload.type === 'EXPORT_PLAN_XLSX') {
		const xlsxBytes = await generatePlanExportXlsxBytes(db, payload.planId);
		const r2Key = `exports/${payload.userId}/${payload.jobId}-plano-pcpe.xlsx`;

		await env.FILES_R2.put(r2Key, xlsxBytes, {
			httpMetadata: {
				contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
			}
		});

		await db
			.update(schema.importExportJobs)
			.set({ status: 'completed', r2OutputKey: r2Key, updatedAt: new Date() })
			.where(eq(schema.importExportJobs.id, payload.jobId));
		return;
	}

	if (payload.type === 'EXPORT_NOTEBOOKS_PDF') {
		const entries = await db
			.select()
			.from(schema.notebookEntries)
			.where(eq(schema.notebookEntries.planId, payload.planId))
			.orderBy(asc(schema.notebookEntries.studyDate));

		const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Cadernos PCPE</title></head><body><h1>Caderno Consolidado (${entries.length} notas)</h1>${entries
			.map((e) => `<section><h2>${e.studyDate} - ${e.topicText}</h2><p>${e.summaryNotes}</p></section>`)
			.join('')}</body></html>`;

		const r2Key = `exports/${payload.userId}/${payload.jobId}-cadernos.html`;
		await env.FILES_R2.put(r2Key, strToU8(html), {
			httpMetadata: { contentType: 'text/html; charset=utf-8' }
		});

		await db
			.update(schema.importExportJobs)
			.set({ status: 'completed', r2OutputKey: r2Key, updatedAt: new Date() })
			.where(eq(schema.importExportJobs.id, payload.jobId));
	}
}
