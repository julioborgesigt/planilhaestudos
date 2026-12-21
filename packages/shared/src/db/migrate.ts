import { INIT_MIGRATION_SQL } from './init-sql.ts';

let schemaVerifiedInIsolate = false;

/**
 * Garante de forma idempotente (1x por isolate) que as tabelas base existem no D1.
 * Em produção usamos `cf d1 migrations apply`, mas este guard evita erros em `vite preview`,
 * testes `workerd` efêmeros ou ambientes locais recém-clonados.
 */
export async function ensureD1Schema(d1: D1Database): Promise<void> {
	if (schemaVerifiedInIsolate) return;

	const existing = await d1
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'study_plans' LIMIT 1")
		.first<{ name: string }>();

	if (existing?.name === 'study_plans') {
		schemaVerifiedInIsolate = true;
		return;
	}

	const statements: string[] = INIT_MIGRATION_SQL.split('--> statement-breakpoint')
		.map((s: string) => s.trim())
		.filter((s: string) => s.length > 0);

	if (statements.length > 0) {
		await d1.batch(statements.map((stmt: string) => d1.prepare(stmt)));
	}

	schemaVerifiedInIsolate = true;
}

export function resetSchemaVerificationCacheForTests(): void {
	schemaVerifiedInIsolate = false;
}
