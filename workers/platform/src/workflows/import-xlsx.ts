import { WorkflowEntrypoint } from 'cloudflare:workers';
import type { WorkflowEvent, WorkflowStep } from 'cloudflare:workers';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { ulid } from 'ulidx';
import { ensureD1Schema } from '@planilhaestudos/shared/db/migrate';
import * as schema from '@planilhaestudos/shared/db/schema';
import { clonePcpeSeedPlan } from '@planilhaestudos/shared/db/seed';
import { addDaysIso, computeBlockAccuracy, computeBlockAutoObservation } from '@planilhaestudos/shared/domain';
import type { ImportWorkflowParams } from '@planilhaestudos/shared/types';
import { parseImportedXlsxSessionRows } from '../queues/xlsx-io.ts';

export class ImportSpreadsheetWorkflow extends WorkflowEntrypoint<Env, ImportWorkflowParams> {
	override async run(event: WorkflowEvent<ImportWorkflowParams>, step: WorkflowStep) {
		const { jobId, userId, r2Key, planName } = event.payload;

		// Etapa 1: Ler arquivo .xlsx do Cloudflare R2 e extrair sessões preenchidas
		const parsedRows = await step.do('read-and-parse-xlsx-from-r2', async () => {
			await ensureD1Schema(this.env.DB);
			const db = drizzle(this.env.DB, { schema });
			await db
				.update(schema.importExportJobs)
				.set({ status: 'running', updatedAt: new Date() })
				.where(eq(schema.importExportJobs.id, jobId));

			const obj = await this.env.FILES_R2.get(r2Key);
			if (!obj) throw new Error(`Objeto R2 não encontrado: ${r2Key}`);
			const bytes = new Uint8Array(await obj.arrayBuffer());
			return parseImportedXlsxSessionRows(bytes);
		});

		// Etapa 2: Clonar estrutura base de 84 dias / 496 blocos e aplicar sessões importadas
		const importSummary = await step.do('persist-imported-plan-to-d1', async () => {
			await ensureD1Schema(this.env.DB);
			const db = drizzle(this.env.DB, { schema });

			const created = await clonePcpeSeedPlan(db, {
				userId,
				planName: planName ?? 'Plano Importado (.xlsx)',
				includeExampleSessions: false,
				setAsActiveForUser: true
			});

			const disciplines = await db
				.select()
				.from(schema.planDisciplines)
				.where(eq(schema.planDisciplines.planId, created.planId));
			const discBySlug = new Map(disciplines.map((d) => [d.slug, d.id]));

			let appliedSessions = 0;

			for (const row of parsedRows) {
				const [targetBlock] = await db
					.select()
					.from(schema.studyBlocks)
					.where(
						and(
							eq(schema.studyBlocks.planId, created.planId),
							eq(schema.studyBlocks.date, row.date),
							eq(schema.studyBlocks.title, row.blockTitle)
						)
					)
					.limit(1);

				if (!targetBlock) continue;
				const discId = row.disciplineSlug ? (discBySlug.get(row.disciplineSlug) ?? null) : null;

				await db
					.update(schema.studyBlocks)
					.set({
						cycleKind: row.cycleKind,
						disciplineId: discId,
						studyType: row.studyType,
						minutesStudied: row.minutesStudied,
						questionsResolved: row.questionsResolved,
						questionsCorrect: row.questionsCorrect,
						topicFreeText: row.topicLabel,
						updatedAt: new Date()
					})
					.where(eq(schema.studyBlocks.id, targetBlock.id));

				if (discId && row.topicLabel) {
					const nbId = ulid();
					await db.insert(schema.notebookEntries).values({
						id: nbId,
						planId: created.planId,
						disciplineId: discId,
						studyBlockId: targetBlock.id,
						studyDate: row.date,
						topicText: row.topicLabel,
						studyType: row.studyType,
						sourceChannel: 'xlsx_import'
					});

					const acc = computeBlockAccuracy(row.questionsResolved, row.questionsCorrect);
					if (computeBlockAutoObservation(acc, 0.75).needsRevision) {
						await db.insert(schema.revisionItems).values({
							id: ulid(),
							planId: created.planId,
							disciplineId: discId,
							sourceBlockId: targetBlock.id,
							notebookEntryId: nbId,
							topicLabel: row.topicLabel,
							reason: 'low_accuracy',
							triggerAccuracy: acc,
							dueDate: addDaysIso(row.date, 1),
							stage: 1,
							status: 'pending'
						});
					}
				}
				appliedSessions += 1;
			}

			return { planId: created.planId, appliedSessions };
		});

		// Etapa 3: Finalizar job e limpar cache KV
		await step.do('finalize-import-job', async () => {
			const db = drizzle(this.env.DB, { schema });
			await db
				.update(schema.importExportJobs)
				.set({
					status: 'completed',
					planId: importSummary.planId,
					updatedAt: new Date()
				})
				.where(eq(schema.importExportJobs.id, jobId));

			await this.env.CACHE_KV.delete(`plan_snapshot:${importSummary.planId}`);
		});

		return importSummary;
	}
}
