declare const process: { env: Record<string, string | undefined> };
import { bindings, defineConfig, defineWorker, exports, triggers } from 'cf/config';
import type { PlatformQueueMessage } from '@planilhaestudos/shared/types';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

export const createPlatformWorker = (mode: string) => {
	const suffix = mode === 'staging' ? '-staging' : '';
	return defineWorker({
		name: `pcpe-platform${suffix}`,
		compatibilityDate: '2026-12-01',
		compatibilityFlags: ['nodejs_compat'],
		entrypoint,
		observability: { enabled: true },
		exports: {
			default: exports.worker(),
			PomodoroTimerDO: exports.durableObject({ storage: 'sqlite' }),
			StudyCoachAgent: exports.durableObject({ storage: 'sqlite' }),
			ImportSpreadsheetWorkflow: exports.workflow({ name: `pcpe-import-xlsx${suffix}` }),
			WeeklyDigestWorkflow: exports.workflow({ name: `pcpe-weekly-digest${suffix}` })
		},
		triggers: [
			triggers.scheduled({ schedule: '*/15 * * * *' }),
			triggers.scheduled({ schedule: '0 3 * * *' }),
			triggers.scheduled({ schedule: '0 23 * * SUN' }),
			triggers.queue({
				name: `pcpe-jobs${suffix}`,
				maxBatchSize: 10,
				maxBatchTimeout: 5,
				maxRetries: 3,
				deadLetterQueue: `pcpe-jobs-dlq${suffix}`
			}),
			// E-mail inbound só é ligado se EMAIL_DOMAIN (domínio com Email Routing ativo na conta) estiver definido.
			...(process.env.EMAIL_DOMAIN ? [triggers.email({ addresses: [`*@${process.env.EMAIL_DOMAIN}`] })] : [])
		],
		env: {
			APP_ENV: bindings.text(mode),
			DEFAULT_TIMEZONE: bindings.text('America/Recife'),
			DB: bindings.d1({
				name: `pcpe-estudos-db${suffix}`,
				...(mode === 'development' ? { id: '00000000-0000-4000-8000-000000000001' } : {})
			}),
			CACHE_KV: bindings.kv(),
			FILES_R2: bindings.r2({ name: `pcpe-estudos-files${suffix}` }),
			AI: bindings.ai(),
			NOTES_VECTORIZE: bindings.vectorize({ name: `pcpe-notes-idx${suffix}` }),
			JOBS_QUEUE: bindings.queue<PlatformQueueMessage>({ name: `pcpe-jobs${suffix}` }),
			SEND_EMAIL: bindings.sendEmail(),
			BROWSER: bindings.browser(),
			ANALYTICS: bindings.analyticsEngineDataset({ name: `pcpe_events${suffix}` })
		}
	});
};

export const platformWorker = createPlatformWorker('production');

export default defineConfig(({ mode }) => ({
	worker: createPlatformWorker(mode ?? 'production')
}));
