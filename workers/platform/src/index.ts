import { WorkerEntrypoint } from 'cloudflare:workers';
import type {
	CebraspeAssertionItem,
	PlatformQueueMessage,
	PomodoroStateSnapshot
} from '@planilhaestudos/shared/types';
import { StudyCoachAgent } from './agents/study-coach.ts';
import { handleScheduled, runDailyBackupSnapshot } from './crons/scheduler.ts';
import { PomodoroTimerDO } from './durable-objects/pomodoro-timer.ts';
import { handleInboundEmail } from './email/inbound.ts';
import { handleQueueBatch } from './queues/consumer.ts';
import { ImportSpreadsheetWorkflow } from './workflows/import-xlsx.ts';
import { WeeklyDigestWorkflow } from './workflows/weekly-digest.ts';

export {
	PomodoroTimerDO,
	StudyCoachAgent,
	ImportSpreadsheetWorkflow,
	WeeklyDigestWorkflow
};

export default class PlatformService extends WorkerEntrypoint<Env> {
	async ping(): Promise<{ ok: true; worker: string; env: string }> {
		return { ok: true, worker: 'pcpe-platform', env: this.env.APP_ENV };
	}

	async getPomodoroState(planId: string): Promise<PomodoroStateSnapshot> {
		const ns = (
			this.ctx.exports as unknown as { PomodoroTimerDO: DurableObjectNamespace }
		).PomodoroTimerDO;
		const id = ns.idFromName(`plan:${planId}`);
		const stub = ns.get(id);
		const res = await stub.fetch(
			new Request(`https://pomodoro.internal/state?planId=${encodeURIComponent(planId)}`)
		);
		return (await res.json()) as PomodoroStateSnapshot;
	}

	async generateCebraspeDrill(params: {
		planId: string;
		userId: string;
		disciplineSlug: string;
		topicLabel: string;
		count?: number;
	}): Promise<{ items: CebraspeAssertionItem[]; source: string }> {
		const ns = (
			this.ctx.exports as unknown as { StudyCoachAgent: DurableObjectNamespace }
		).StudyCoachAgent;
		const id = ns.idFromName(`coach:${params.planId}`);
		const stub = ns.get(id);
		const res = await stub.fetch(
			new Request('https://coach.internal/drill', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(params)
			})
		);
		return (await res.json()) as { items: CebraspeAssertionItem[]; source: string };
	}

	async triggerBackupSnapshot(): Promise<{
		r2Key: string;
		tablesExported: number;
		sizeBytes: number;
	}> {
		return await runDailyBackupSnapshot(this.env);
	}

	override async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname === '/health') {
			return Response.json({ ok: true, worker: 'pcpe-platform', env: this.env.APP_ENV });
		}
		return new Response('PCPE Platform Worker RPC Service', { status: 200 });
	}

	override async scheduled(controller: ScheduledController): Promise<void> {
		await handleScheduled(controller, this.env);
	}

	override async queue(batch: MessageBatch<PlatformQueueMessage>): Promise<void> {
		await handleQueueBatch(batch, this.env);
	}

	override async email(message: ForwardableEmailMessage): Promise<void> {
		await handleInboundEmail(message, this.env);
	}
}
