import { env } from 'cloudflare:workers';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { and, eq } from 'drizzle-orm';
import { ulid } from 'ulidx';
import * as schema from '@planilhaestudos/shared/db/schema';
import { clonePcpeSeedPlan } from '@planilhaestudos/shared/db/seed';
import type { AppDatabase } from './db.ts';

export const DEMO_SESSION_COOKIE = 'pcpe_demo_session';
const DEMO_USER_EMAIL = 'demo.delegado@pcpe.estudos.app';

export function createAuth(db: AppDatabase, requestOrigin: string) {
	return betterAuth({
		secret: env.BETTER_AUTH_SECRET || 'pcpe-dev-secret-change-in-production-32chars-min',
		baseURL: requestOrigin,
		database: drizzleAdapter(db, {
			provider: 'sqlite',
			schema: {
				user: schema.user,
				session: schema.session,
				account: schema.account,
				verification: schema.verification
			}
		}),
		emailAndPassword: {
			enabled: true,
			autoSignIn: true
		},
		secondaryStorage: {
			get: async (key: string) => await env.CACHE_KV.get(`ba:${key}`),
			set: async (key: string, value: string, ttl?: number) => {
				await env.CACHE_KV.put(
					`ba:${key}`,
					value,
					ttl && ttl >= 60 ? { expirationTtl: ttl } : undefined
				);
			},
			delete: async (key: string) => {
				await env.CACHE_KV.delete(`ba:${key}`);
			},
			getAndDelete: async (key: string) => {
				const val = await env.CACHE_KV.get(`ba:${key}`);
				if (val !== null) {
					await env.CACHE_KV.delete(`ba:${key}`);
				}
				return val;
			},
			increment: async (key: string, ttl: number) => {
				const curr = Number((await env.CACHE_KV.get(`ba:${key}`)) ?? '0');
				const next = curr + 1;
				await env.CACHE_KV.put(
					`ba:${key}`,
					String(next),
					ttl >= 60 ? { expirationTtl: ttl } : undefined
				);
				return next;
			}
		},
		databaseHooks: {
			user: {
				create: {
					after: async (createdUser) => {
						await ensureUserProvisionedWithPlan(db, createdUser.id, {
							includeExampleSessions: false
						});
					}
				}
			}
		}
	});
}

/**
 * Garante que o usuário possua tokens de integração (iCal + Inbound Email) e um plano ativo de 84 dias.
 */
export async function ensureUserProvisionedWithPlan(
	db: AppDatabase,
	userId: string,
	opts?: { includeExampleSessions?: boolean }
): Promise<string> {
	const [u] = await db.select().from(schema.user).where(eq(schema.user.id, userId)).limit(1);
	if (!u) throw new Error('Usuário não encontrado');

	const calendarFeedToken = u.calendarFeedToken ?? `cal_${ulid().toLowerCase()}`;
	const inboundNotebookToken = u.inboundNotebookToken ?? `nb_${ulid().toLowerCase()}`;

	if (!u.calendarFeedToken || !u.inboundNotebookToken) {
		await db
			.update(schema.user)
			.set({ calendarFeedToken, inboundNotebookToken, updatedAt: new Date() })
			.where(eq(schema.user.id, userId));
	}

	if (u.activePlanId) {
		const [existingPlan] = await db
			.select({ id: schema.studyPlans.id })
			.from(schema.studyPlans)
			.where(and(eq(schema.studyPlans.id, u.activePlanId), eq(schema.studyPlans.userId, userId)))
			.limit(1);
		if (existingPlan) return existingPlan.id;
	}

	const [anyPlan] = await db
		.select({ id: schema.studyPlans.id })
		.from(schema.studyPlans)
		.where(eq(schema.studyPlans.userId, userId))
		.limit(1);

	if (anyPlan) {
		await db
			.update(schema.user)
			.set({ activePlanId: anyPlan.id, updatedAt: new Date() })
			.where(eq(schema.user.id, userId));
		return anyPlan.id;
	}

	const seeded = await clonePcpeSeedPlan(db as unknown as Parameters<typeof clonePcpeSeedPlan>[0], {
		userId,
		includeExampleSessions: opts?.includeExampleSessions ?? false,
		setAsActiveForUser: true
	});

	return seeded.planId;
}

/**
 * Provisiona ou recupera a conta de demonstração oficial (com as 3 sessões da planilha v41)
 * e grava sessão rápida em D1 + KV para acesso com 1 clique.
 */
export async function createOrReuseDemoSession(
	db: AppDatabase,
	resetData = false
): Promise<{ sessionToken: string; userId: string; planId: string }> {
	let [demoUser] = await db
		.select()
		.from(schema.user)
		.where(eq(schema.user.email, DEMO_USER_EMAIL))
		.limit(1);

	if (!demoUser) {
		const userId = `usr_demo_${ulid().toLowerCase()}`;
		await db.insert(schema.user).values({
			id: userId,
			name: 'Delegado PCPE (Estação Demo v41)',
			email: DEMO_USER_EMAIL,
			emailVerified: true,
			timezone: 'America/Recife',
			calendarFeedToken: `cal_demo_${ulid().toLowerCase()}`,
			inboundNotebookToken: `nb_demo_${ulid().toLowerCase()}`
		});
		[demoUser] = await db
			.select()
			.from(schema.user)
			.where(eq(schema.user.id, userId))
			.limit(1);
	}

	if (resetData) {
		await db.delete(schema.studyPlans).where(eq(schema.studyPlans.userId, demoUser.id));
		await db
			.update(schema.user)
			.set({ activePlanId: null, updatedAt: new Date() })
			.where(eq(schema.user.id, demoUser.id));
	}

	const planId = await ensureUserProvisionedWithPlan(db, demoUser.id, {
		includeExampleSessions: true
	});

	const sessionToken = `demo_tok_${ulid()}`;
	const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

	await db.insert(schema.session).values({
		id: ulid(),
		token: sessionToken,
		userId: demoUser.id,
		expiresAt,
		ipAddress: '127.0.0.1',
		userAgent: 'PCPE-Demo-Station'
	});

	await env.CACHE_KV.put(
		`demo_sess:${sessionToken}`,
		JSON.stringify({ userId: demoUser.id }),
		{ expirationTtl: 30 * 24 * 60 * 60 }
	);

	return { sessionToken, userId: demoUser.id, planId };
}
