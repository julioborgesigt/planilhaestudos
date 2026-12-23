import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { gzipSync, strToU8 } from 'fflate';
import { ensureD1Schema } from '@planilhaestudos/shared/db/migrate';
import * as schema from '@planilhaestudos/shared/db/schema';
import { getLocalClock, parseHhMmToMinutes } from '@planilhaestudos/shared/domain';

export async function runDailyBackupSnapshot(
	env: Env
): Promise<{ r2Key: string; tablesExported: number; sizeBytes: number }> {
	await ensureD1Schema(env.DB);
	const db = drizzle(env.DB, { schema });
	const clock = getLocalClock(new Date(), env.DEFAULT_TIMEZONE || 'America/Recife');

	const [plans, disciplines, days, blocks, notebooks, revisions] = await Promise.all([
		db.select().from(schema.studyPlans),
		db.select().from(schema.planDisciplines),
		db.select().from(schema.studyDays),
		db.select().from(schema.studyBlocks),
		db.select().from(schema.notebookEntries),
		db.select().from(schema.revisionItems)
	]);

	const snapshot = {
		exportedAt: new Date().toISOString(),
		dateIso: clock.todayIso,
		tables: {
			studyPlans: plans,
			planDisciplines: disciplines,
			studyDays: days,
			studyBlocks: blocks,
			notebookEntries: notebooks,
			revisionItems: revisions
		}
	};

	const compressed = gzipSync(strToU8(JSON.stringify(snapshot)), { level: 6 });
	const r2Key = `backups/d1-${clock.todayIso}.json.gz`;

	await env.FILES_R2.put(r2Key, compressed, {
		httpMetadata: {
			contentType: 'application/gzip'
		}
	});

	return {
		r2Key,
		tablesExported: 6,
		sizeBytes: compressed.byteLength
	};
}

export async function handleScheduled(controller: ScheduledController, env: Env): Promise<void> {
	await ensureD1Schema(env.DB);
	const db = drizzle(env.DB, { schema });
	const clock = getLocalClock(new Date(controller.scheduledTime), env.DEFAULT_TIMEZONE || 'America/Recife');

	if (controller.cron === '0 3 * * *') {
		await runDailyBackupSnapshot(env);
		return;
	}

	if (controller.cron === '*/15 * * * *') {
		// Detecta blocos atrasados hoje e grava métrica no Analytics Engine
		const todayEmptyBlocks = await db
			.select({
				id: schema.studyBlocks.id,
				planId: schema.studyBlocks.planId,
				endTime: schema.studyBlocks.endTime
			})
			.from(schema.studyBlocks)
			.where(
				and(
					eq(schema.studyBlocks.date, clock.todayIso),
					isNull(schema.studyBlocks.minutesStudied)
				)
			);

		const overdueCount = todayEmptyBlocks.filter(
			(b) => clock.minutesSinceMidnight >= parseHhMmToMinutes(b.endTime)
		).length;

		try {
			env.ANALYTICS.writeDataPoint({
				blobs: ['cron_15m_overdue_check', clock.todayIso],
				doubles: [overdueCount],
				indexes: ['cron']
			});
		} catch {
			// Ignora em teste
		}
		return;
	}

	if (controller.cron === '0 23 * * SUN') {
		const alertUsers = await db
			.select()
			.from(schema.user)
			.where(eq(schema.user.emailAlertsEnabled, true));

		for (const u of alertUsers) {
			if (!u.activePlanId) continue;
			await env.JOBS_QUEUE.send({
				type: 'SEND_TRANSACTIONAL_EMAIL',
				to: u.email,
				subject: `Fechamento Semanal — Operação PCPE (${clock.todayIso})`,
				html: `<p>Olá, <strong>${u.name}</strong>! Acesse seu Dashboard para conferir o saldo líquido da semana e sua fila de revisões &lt; 75%.</p>`,
				text: `Olá, ${u.name}! Confira seu saldo líquido semanal da Operação PCPE.`
			});
		}
	}
}
