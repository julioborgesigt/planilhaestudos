import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { describe, expect, it } from 'vitest';
import { ensureD1Schema, resetSchemaVerificationCacheForTests } from '@planilhaestudos/shared/db/migrate';
import * as schema from '@planilhaestudos/shared/db/schema';
import { clonePcpeSeedPlan } from '@planilhaestudos/shared/db/seed';
import { computeFullPlanAnalytics } from '@planilhaestudos/shared/domain';

describe('Cloudflare D1 + Drizzle ORM Seed & Analytics Integration (workerd)', () => {
	it('aplica schema no D1, clona 496 blocos em lotes (<100 vars) e reproduz KPIs da planilha', async () => {
		resetSchemaVerificationCacheForTests();
		await ensureD1Schema(env.DB);
		const db = drizzle(env.DB, { schema });

		const userId = 'usr_test_pcpe_01';
		await db.insert(schema.user).values({
			id: userId,
			name: 'Candidato Delegado PCPE',
			email: 'candidato@pcpe.pe.gov.br',
			emailVerified: true,
			timezone: 'America/Recife'
		});

		const cloned = await clonePcpeSeedPlan(db, {
			userId,
			includeExampleSessions: true
		});

		expect(cloned.disciplinesCount).toBe(12);
		expect(cloned.topicsCount).toBe(205);
		expect(cloned.daysCount).toBe(84);
		expect(cloned.blocksCount).toBe(496);

		const [disciplines, days, blocks, notebooks, revisions] = await Promise.all([
			db.select().from(schema.planDisciplines).where(eq(schema.planDisciplines.planId, cloned.planId)),
			db.select().from(schema.studyDays).where(eq(schema.studyDays.planId, cloned.planId)),
			db.select().from(schema.studyBlocks).where(eq(schema.studyBlocks.planId, cloned.planId)),
			db.select().from(schema.notebookEntries).where(eq(schema.notebookEntries.planId, cloned.planId)),
			db.select().from(schema.revisionItems).where(eq(schema.revisionItems.planId, cloned.planId))
		]);

		expect(notebooks).toHaveLength(3);
		expect(revisions).toHaveLength(1);
		expect(revisions[0].triggerAccuracy).toBeCloseTo(0.72, 5);
		expect(revisions[0].reason).toBe('low_accuracy');

		const summary = computeFullPlanAnalytics({
			disciplines,
			days,
			blocks,
			clock: { todayIso: '2026-12-21', minutesSinceMidnight: 8 * 60 }
		});

		expect(summary.plannedNetHours).toBe(528);
		expect(summary.studiedNetHours).toBeCloseTo(1.5, 5);
		expect(summary.questionsResolved).toBe(60);
		expect(summary.questionsCorrect).toBe(48);
		expect(summary.overallAccuracy).toBeCloseTo(0.8, 5);
	});
});
