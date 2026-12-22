import { env } from 'cloudflare:workers';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import { ensureD1Schema } from '@planilhaestudos/shared/db/migrate';
import * as relations from '@planilhaestudos/shared/db/relations';
import * as tables from '@planilhaestudos/shared/db/schema';

export const fullSchema = { ...tables, ...relations };
export type AppDatabase = DrizzleD1Database<typeof fullSchema>;

export interface DbSessionContext {
	db: AppDatabase;
	rawD1: D1Database;
	getBookmark: () => string | null;
}

/**
 * Inicializa Drizzle ORM sobre Cloudflare D1 com suporte à D1 Sessions API (Read Replication).
 */
export async function getDbContext(bookmark?: string | null): Promise<DbSessionContext> {
	await ensureD1Schema(env.DB);

	if (typeof env.DB.withSession === 'function') {
		const d1Session = bookmark
			? env.DB.withSession(bookmark)
			: env.DB.withSession('first-unconstrained');

		return {
			db: drizzle(d1Session as unknown as D1Database, { schema: fullSchema }),
			rawD1: env.DB,
			getBookmark: () => d1Session.getBookmark()
		};
	}

	return {
		db: drizzle(env.DB, { schema: fullSchema }),
		rawD1: env.DB,
		getBookmark: () => null
	};
}
