import { WorkflowEntrypoint } from 'cloudflare:workers';
import type { WorkflowEvent, WorkflowStep } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { ensureD1Schema } from '@planilhaestudos/shared/db/migrate';
import * as schema from '@planilhaestudos/shared/db/schema';
import { computeFullPlanAnalytics, formatHoursDecimalPtBr, formatPercentPtBr, getLocalClock } from '@planilhaestudos/shared/domain';
import type { WeeklyDigestWorkflowParams } from '@planilhaestudos/shared/types';

export class WeeklyDigestWorkflow extends WorkflowEntrypoint<Env, WeeklyDigestWorkflowParams> {
	override async run(event: WorkflowEvent<WeeklyDigestWorkflowParams>, step: WorkflowStep) {
		const { userId, planId, weekEndIso } = event.payload;

		const stats = await step.do('aggregate-weekly-metrics', async () => {
			await ensureD1Schema(this.env.DB);
			const db = drizzle(this.env.DB, { schema });

			const [[u], [plan], disciplines, days, blocks] = await Promise.all([
				db.select().from(schema.user).where(eq(schema.user.id, userId)).limit(1),
				db.select().from(schema.studyPlans).where(eq(schema.studyPlans.id, planId)).limit(1),
				db.select().from(schema.planDisciplines).where(eq(schema.planDisciplines.planId, planId)),
				db.select().from(schema.studyDays).where(eq(schema.studyDays.planId, planId)),
				db.select().from(schema.studyBlocks).where(eq(schema.studyBlocks.planId, planId))
			]);

			if (!u || !plan) return null;
			const summary = computeFullPlanAnalytics({
				disciplines,
				days,
				blocks,
				clock: getLocalClock(new Date(), plan.timezone)
			});

			return {
				email: u.email,
				userName: u.name,
				planName: plan.name,
				studiedNetHours: summary.studiedNetHours,
				plannedNetHours: summary.plannedNetHours,
				questionsResolved: summary.questionsResolved,
				overallAccuracy: summary.overallAccuracy,
				lowAccuracyBlocksCount: summary.lowAccuracyBlocksCount
			};
		});

		if (!stats) return { skipped: true };

		await step.do('enqueue-digest-email', async () => {
			const html = `<h2>Resumo Semanal — ${stats.planName}</h2>
				<p>Olá, <strong>${stats.userName}</strong>! Aqui está seu fechamento até ${weekEndIso}:</p>
				<ul>
					<li>Horas Líquidas Acumuladas: <strong>${formatHoursDecimalPtBr(stats.studiedNetHours)}h / ${formatHoursDecimalPtBr(stats.plannedNetHours)}h</strong></li>
					<li>Questões Resolvidas: <strong>${stats.questionsResolved}</strong> (${formatPercentPtBr(stats.overallAccuracy, 1)} de acerto)</li>
					<li>Baterias com alerta &lt; 75%: <strong>${stats.lowAccuracyBlocksCount}</strong></li>
				</ul>`;

			await this.env.JOBS_QUEUE.send({
				type: 'SEND_TRANSACTIONAL_EMAIL',
				to: stats.email,
				subject: `Diagnóstico Semanal (${weekEndIso}) — ${stats.planName}`,
				html,
				text: `Horas estudadas: ${stats.studiedNetHours}h. Questões: ${stats.questionsResolved}.`
			});
		});

		return { ok: true, sentTo: stats.email };
	}
}
