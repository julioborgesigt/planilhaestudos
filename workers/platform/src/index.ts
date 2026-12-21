import { DurableObject, WorkerEntrypoint, WorkflowEntrypoint } from 'cloudflare:workers';
import type { WorkflowEvent, WorkflowStep } from 'cloudflare:workers';
import type {
	ImportWorkflowParams,
	PlatformQueueMessage,
	WeeklyDigestWorkflowParams
} from '@planilhaestudos/shared/types';

export class PomodoroTimerDO extends DurableObject<Env> {
	async fetch(_request: Request): Promise<Response> {
		return Response.json({ status: 'ok', object: 'PomodoroTimerDO' });
	}
}

export class StudyCoachAgent extends DurableObject<Env> {
	async fetch(_request: Request): Promise<Response> {
		return Response.json({ status: 'ok', object: 'StudyCoachAgent' });
	}
}

export class ImportSpreadsheetWorkflow extends WorkflowEntrypoint<Env, ImportWorkflowParams> {
	async run(event: WorkflowEvent<ImportWorkflowParams>, step: WorkflowStep) {
		return await step.do('init-import', async () => ({
			jobId: event.payload.jobId,
			status: 'initialized'
		}));
	}
}

export class WeeklyDigestWorkflow extends WorkflowEntrypoint<Env, WeeklyDigestWorkflowParams> {
	async run(event: WorkflowEvent<WeeklyDigestWorkflowParams>, step: WorkflowStep) {
		return await step.do('init-digest', async () => ({
			planId: event.payload.planId,
			status: 'initialized'
		}));
	}
}

export default class PlatformService extends WorkerEntrypoint<Env> {
	async ping(): Promise<{ ok: true; worker: string; env: string }> {
		return { ok: true, worker: 'pcpe-platform', env: this.env.APP_ENV };
	}

	override async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname === '/health') {
			return Response.json({ ok: true, worker: 'pcpe-platform', env: this.env.APP_ENV });
		}
		return new Response('PCPE Platform Worker RPC Service', { status: 200 });
	}

	override async scheduled(_controller: ScheduledController): Promise<void> {
		// Implementado em T-10
	}

	override async queue(batch: MessageBatch<PlatformQueueMessage>): Promise<void> {
		for (const msg of batch.messages) {
			msg.ack();
		}
	}

	override async email(_message: ForwardableEmailMessage): Promise<void> {
		// Implementado em T-11
	}
}
