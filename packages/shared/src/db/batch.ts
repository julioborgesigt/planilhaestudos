import type { BatchItem } from 'drizzle-orm/batch';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

/**
 * Limite máximo seguro de parâmetros SQL vinculados por instrução no Cloudflare D1 (limite hard = 100).
 */
export const D1_SAFE_MAX_SQL_VARS = 90;

/**
 * Fatia um array de registros para respeitar o limite de 100 variáveis SQL por statement no D1.
 */
export function chunkRowsForD1<TRow extends Record<string, unknown>>(
	rows: readonly TRow[],
	explicitColumnsCount?: number,
	maxVars = D1_SAFE_MAX_SQL_VARS
): TRow[][] {
	if (rows.length === 0) return [];
	const cols = explicitColumnsCount ?? Math.max(1, Object.keys(rows[0]).length);
	const chunkSize = Math.max(1, Math.floor(maxVars / cols));
	const chunks: TRow[][] = [];

	for (let i = 0; i < rows.length; i += chunkSize) {
		chunks.push(rows.slice(i, i + chunkSize));
	}
	return chunks;
}

/**
 * Prepara múltiplos statements INSERT fatiados prontos para execução atômica via `db.batch([...])`.
 */
export function buildChunkedInsertQueries<
	TSchema extends Record<string, unknown>,
	TTable extends SQLiteTable
>(
	db: DrizzleD1Database<TSchema>,
	table: TTable,
	rows: readonly TTable['$inferInsert'][],
	explicitColumnsCount?: number
): BatchItem<'sqlite'>[] {
	const chunks = chunkRowsForD1(
		rows as readonly Record<string, unknown>[],
		explicitColumnsCount
	) as TTable['$inferInsert'][][];

	return chunks.map((chunk) => db.insert(table).values(chunk));
}

/**
 * Executa inserção em lote transacional via `db.batch` no Cloudflare D1.
 */
export async function batchInsertD1<
	TSchema extends Record<string, unknown>,
	TTable extends SQLiteTable
>(
	db: DrizzleD1Database<TSchema>,
	table: TTable,
	rows: readonly TTable['$inferInsert'][],
	explicitColumnsCount?: number
): Promise<void> {
	const queries = buildChunkedInsertQueries(db, table, rows, explicitColumnsCount);
	if (queries.length === 0) return;

	// Fatia também a quantidade de statements por batch HTTP/D1 em grupos de 100 para máxima estabilidade
	const STATEMENT_BATCH_LIMIT = 100;
	for (let i = 0; i < queries.length; i += STATEMENT_BATCH_LIMIT) {
		const slice = queries.slice(i, i + STATEMENT_BATCH_LIMIT);
		if (slice.length > 0) {
			const [first, ...rest] = slice;
			await db.batch([first, ...rest]);
		}
	}
}
