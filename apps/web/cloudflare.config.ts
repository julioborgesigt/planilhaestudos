import { bindings, defineConfig } from 'cf/config';
import type { PlatformQueueMessage } from '@planilhaestudos/shared/types';
import { createPlatformWorker } from '../../workers/platform/cloudflare.config.ts';

export default defineConfig(({ mode }) => {
	const currentMode = mode ?? 'production';
	const suffix = currentMode === 'staging' ? '-staging' : '';
	const targetPlatform = createPlatformWorker(currentMode);

	return {
		worker: {
			name: `pcpe-web${suffix}`,
			compatibilityDate: '2026-12-01',
			compatibilityFlags: ['nodejs_compat'],
			observability: { enabled: true },
			env: {
				APP_ENV: bindings.text(currentMode),
				DEFAULT_TIMEZONE: bindings.text('America/Recife'),
				PUBLIC_TURNSTILE_SITE_KEY: bindings.text('1x00000000000000000000AA'),

				DB: bindings.d1({
					name: `pcpe-estudos-db${suffix}`,
					...(currentMode === 'development' ? { id: '00000000-0000-4000-8000-000000000001' } : {})
				}),
				CACHE_KV: bindings.kv(),
				FILES_R2: bindings.r2({ name: `pcpe-estudos-files${suffix}` }),

				AI: bindings.ai(),
				NOTES_VECTORIZE: bindings.vectorize({ name: `pcpe-notes-idx${suffix}` }),
				IMAGES: bindings.images(),

				JOBS_QUEUE: bindings.queue<PlatformQueueMessage>({ name: `pcpe-jobs${suffix}` }),
				SEND_EMAIL: bindings.sendEmail(),

				PLATFORM: bindings.worker({ worker: targetPlatform }),
				POMODORO_DO: bindings.durableObject({
					worker: targetPlatform,
					exportName: 'PomodoroTimerDO'
				}),
				STUDY_COACH: bindings.durableObject({
					worker: targetPlatform,
					exportName: 'StudyCoachAgent'
				}),
				IMPORT_WORKFLOW: bindings.workflow({
					name: `pcpe-import-xlsx${suffix}`,
					worker: targetPlatform,
					exportName: 'ImportSpreadsheetWorkflow'
				}),
				DIGEST_WORKFLOW: bindings.workflow({
					name: `pcpe-weekly-digest${suffix}`,
					worker: targetPlatform,
					exportName: 'WeeklyDigestWorkflow'
				}),

				AUTH_LIMITER: bindings.rateLimit({
					namespace: '1001',
					simple: { limit: 10, period: 60 }
				}),
				AI_LIMITER: bindings.rateLimit({
					namespace: '1002',
					simple: { limit: 30, period: 60 }
				}),
				ANALYTICS: bindings.analyticsEngineDataset({ name: `pcpe_events${suffix}` }),

				BETTER_AUTH_SECRET: bindings.secret(),
				TURNSTILE_SECRET_KEY: bindings.secret()
			}
		}
	};
});
