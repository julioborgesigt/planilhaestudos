import { env, exports } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
	ensureD1Schema,
	resetSchemaVerificationCacheForTests
} from '@planilhaestudos/shared/db/migrate';
import * as schema from '@planilhaestudos/shared/db/schema';
import { clonePcpeSeedPlan } from '@planilhaestudos/shared/db/seed';
import type { CebraspeAssertionItem, PomodoroStateSnapshot } from '@planilhaestudos/shared/types';
import { runDailyBackupSnapshot } from '../src/crons/scheduler.ts';
import { handleInboundEmail } from '../src/email/inbound.ts';
import {
	generatePlanExportXlsxBytes,
	parseImportedXlsxSessionRows
} from '../src/queues/xlsx-io.ts';

describe('Cloudflare Native Platform Primitives (DOs, R2 Backup, XLSX IO, Email Routing)', () => {
	it('PomodoroTimerDO inicia bloco, conclui e persiste minutos estudados no D1', async () => {
		resetSchemaVerificationCacheForTests();
		await ensureD1Schema(env.DB);
		const db = drizzle(env.DB, { schema });

		const userId = 'usr_pomo_01';
		await db.insert(schema.user).values({
			id: userId,
			name: 'Delegado Pomodoro',
			email: 'pomo@pcpe.app',
			emailVerified: true
		});

		const plan = await clonePcpeSeedPlan(db, { userId, includeExampleSessions: false });
		const [firstBlock] = await db
			.select()
			.from(schema.studyBlocks)
			.where(eq(schema.studyBlocks.planId, plan.planId))
			.limit(1);

		expect(firstBlock).toBeDefined();

		const doId = exports.PomodoroTimerDO.idFromName(`plan:${plan.planId}`);
		const stub = exports.PomodoroTimerDO.get(doId);

		// Inicia bloco
		const startRes = await stub.fetch(
			new Request(`https://pomodoro.internal/command?planId=${plan.planId}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					type: 'START_BLOCK',
					blockId: firstBlock.id,
					blockTitle: firstBlock.title,
					disciplineName: 'Direito Penal',
					plannedMinutes: firstBlock.plannedMinutes,
					studyMinutes: 45,
					breakMinutes: 15
				})
			})
		);
		expect(startRes.status).toBe(200);
		const startedSnap = (await startRes.json()) as PomodoroStateSnapshot;
		expect(startedSnap.phase).toBe('focus_running');

		// Conclui bloco creditando os minutos planejados
		const compRes = await stub.fetch(
			new Request(`https://pomodoro.internal/command?planId=${plan.planId}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					type: 'COMPLETE_NOW',
					saveMinutes: firstBlock.plannedMinutes
				})
			})
		);
		expect(compRes.status).toBe(200);
		const compSnap = (await compRes.json()) as PomodoroStateSnapshot;
		expect(compSnap.phase).toBe('completed');

		const [updatedBlock] = await db
			.select()
			.from(schema.studyBlocks)
			.where(eq(schema.studyBlocks.id, firstBlock.id))
			.limit(1);
		expect(updatedBlock.minutesStudied).toBe(firstBlock.plannedMinutes);
	});

	it('StudyCoachAgent gera 5 assertivas Certo/Errado estilo CEBRASPE fundamentadas', async () => {
		resetSchemaVerificationCacheForTests();
		await ensureD1Schema(env.DB);

		const coachId = exports.StudyCoachAgent.idFromName('coach:test_plan');
		const coach = exports.StudyCoachAgent.get(coachId);

		const res = await coach.fetch(
			new Request('https://coach.internal/drill', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					planId: 'test_plan',
					userId: 'usr_coach',
					disciplineSlug: 'direito-penal',
					topicLabel: 'Teoria do Crime — Fato Típico e Ilicitude',
					count: 5
				})
			})
		);

		expect(res.status).toBe(200);
		const body = (await res.json()) as { items: CebraspeAssertionItem[]; source: string };
		expect(body.items).toHaveLength(5);
		for (const item of body.items) {
			expect(['C', 'E']).toContain(item.answer);
			expect(item.statement.length).toBeGreaterThan(20);
			expect(item.explanation.length).toBeGreaterThan(10);
		}
	});

	it('Cron Daily Backup salva snapshot JSON comprimido (.json.gz) no Cloudflare R2', async () => {
		resetSchemaVerificationCacheForTests();
		await ensureD1Schema(env.DB);

		const backup = await runDailyBackupSnapshot(env);
		expect(backup.tablesExported).toBe(6);
		expect(backup.sizeBytes).toBeGreaterThan(20);

		const obj = await env.FILES_R2.get(backup.r2Key);
		expect(obj).not.toBeNull();
	});

	it('Exportador/Importador .xlsx OpenXML gera ZIP válido e re-importa sessões preenchidas', async () => {
		resetSchemaVerificationCacheForTests();
		await ensureD1Schema(env.DB);
		const db = drizzle(env.DB, { schema });

		const userId = 'usr_xlsx_01';
		await db.insert(schema.user).values({
			id: userId,
			name: 'Candidato XLSX',
			email: 'xlsx@pcpe.app',
			emailVerified: true,
			inboundNotebookToken: 'nb_tok_123'
		});

		const plan = await clonePcpeSeedPlan(db, { userId, includeExampleSessions: true });
		const xlsxBytes = await generatePlanExportXlsxBytes(db, plan.planId);
		expect(xlsxBytes.byteLength).toBeGreaterThan(1000);

		const unzipped = unzipSync(xlsxBytes);
		expect(unzipped['xl/workbook.xml']).toBeDefined();

		const parsedSessions = parseImportedXlsxSessionRows(xlsxBytes);
		expect(parsedSessions.length).toBeGreaterThanOrEqual(3);

		// Testa também captura Inbound Email Routing direto para o caderno de Direito Penal
		const rawMime = [
			'From: xlsx@pcpe.app',
			'To: caderno+nb_tok_123+direito-penal@estudos-pcpe.app',
			'Subject: Informativo STF - Busca Domiciliar',
			'Content-Type: text/plain; charset=utf-8',
			'',
			'A entrada forçada em domicílio sem mandado judicial exige fundadas razões.'
		].join('\r\n');

		const emailRes = await handleInboundEmail(
			{
				from: 'xlsx@pcpe.app',
				to: 'caderno+nb_tok_123+direito-penal@estudos-pcpe.app',
				raw: new Response(rawMime).body!,
				rawSize: rawMime.length,
				headers: new Headers(),
				canBeForwarded: true,
				setReject: () => {},
				forward: async () => ({ messageId: 'mock_msg_01' }),
				reply: async () => ({ messageId: 'mock_reply_01' })
			},
			env
		);
		expect(emailRes.createdEntryId).toBeTruthy();
	});
});
