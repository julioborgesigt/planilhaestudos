# 03 — Modelagem de Dados com Drizzle ORM e Cloudflare D1

Este documento especifica o schema relacional completo para **Cloudflare D1 (SQLite na borda)** usando **`drizzle-orm/sqlite-core` (`v0.45+`)**, cobrindo autenticação (`Better Auth`), suporte multi-usuário e multi-plano, paridade 100% com a planilha PCPE 84 Dias, busca vetorial (`Vectorize`) e armazenamento de anexos (`R2`).

---

## 1. Diagrama Entidade-Relacionamento (ERD)

```mermaid
erDiagram
    user ||--o{ session : "autentica"
    user ||--o{ account : "vincula OAuth/credencial"
    user ||--o{ study_plans : "possui"

    study_plans ||--|{ plan_disciplines : "12 disciplinas"
    study_plans ||--|{ plan_cycles : "Ciclo A e B"
    study_plans ||--o{ plan_holidays : "feriados"
    study_plans ||--|{ plan_block_templates : "modelos de dia"
    study_plans ||--|{ study_days : "84 dias"
    study_plans ||--|{ study_blocks : "496 blocos"
    study_plans ||--o{ import_export_jobs : "workflows R2"

    plan_cycles ||--|{ plan_cycle_slots : "ordem do giro"
    plan_disciplines ||--|{ plan_cycle_slots : "alocada em"
    plan_disciplines ||--|{ edital_topics : "205 topicos"
    plan_disciplines ||--o{ study_blocks : "estudada em"
    plan_disciplines ||--o{ notebook_entries : "caderno"

    study_days ||--|{ study_blocks : "5 a 9 blocos/dia"
    edital_topics ||--o{ study_blocks : "assunto do bloco"
    study_blocks ||--o| notebook_entries : "sincroniza (substitui Chave_Sync)"
    notebook_entries ||--o{ notebook_attachments : "arquivos no R2"
    study_blocks ||--o{ revision_items : "dispara se acerto < 75%"
```

---

## 2. Regras Críticas do Cloudflare D1 para Agentes de IA

> [!CAUTION]
> **Limite de 100 parâmetros vinculados (`SQLITE_MAX_VARIABLE_NUMBER`) no D1:**  
> O Cloudflare D1 permite no máximo **100 variáveis (`?`) por instrução SQL preparada**.  
> Se uma tabela possui `14` colunas, um `db.insert(studyBlocks).values(rows)` com mais de `7` objetos em um único comando **falhará em produção com `too many SQL variables`**!
>
> **Padrão obrigatório para seeds e imports em lote (`packages/shared/src/db/batch.ts`):**
> 1. Fatiar arrays em chunks de `Math.max(1, Math.floor(90 / numCols))`.
> 2. Enviar múltiplos comandos preparados de uma vez via **`db.batch([...queries])`** (transação atômica nativa do D1 em uma única viagem de rede!).

- **Datas e Horários:** armazenar datas civis do cronograma como `TEXT` ISO `YYYY-MM-DD` (evita bugs de deslocamento UTC vs. `America/Recife`), janelas de bloco como `HH:MM` (`04:00`, `06:00`) e timestamps de auditoria como `INTEGER` (epoch milliseconds via `{ mode: 'timestamp_ms' }`).
- **Chaves Primárias:** usar **ULID** ou `crypto.randomUUID()` em `TEXT` (ordenável e seguro para criação otimista offline no cliente).
- **Inteiros vs. Ponto Flutuante:** armazenar metas e tempos realizados em **minutos inteiros** (`planned_minutes = 90`, `minutes_studied = 90`, `net_target_minutes = 315` para `5,25h`) ou centésimos de hora quando aplicável, convertendo para horas decimais (`minutos / 60`) na camada de domínio. Isso elimina erros de arredondamento IEEE-754.

---

## 3. Schema Completo Drizzle (`packages/shared/src/db/schema.ts`)

```ts
import { sql } from 'drizzle-orm';
import {
	AnySQLiteColumn,
	check,
	 index,
	integer,
	real,
	sqliteTable,
	text,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';

// Helpers padrão de auditoria
const timestamps = {
	createdAt: integer('created_at', { mode: 'timestamp_ms' })
		.notNull()
		.$defaultFn(() => new Date()),
	updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
		.notNull()
		.$defaultFn(() => new Date())
		.$onUpdateFn(() => new Date())
};

// ============================================================================
// 1. AUTENTICAÇÃO (Compatível com Better Auth + better-auth-cloudflare)
// ============================================================================

export const user = sqliteTable('user', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	email: text('email').notNull().unique(),
	emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
	image: text('image'),
	timezone: text('timezone').notNull().default('America/Recife'),
	activePlanId: text('active_plan_id'),
	emailAlertsEnabled: integer('email_alerts_enabled', { mode: 'boolean' }).notNull().default(true),
	inboundNotebookToken: text('inbound_notebook_token').unique(), // Para Email Routing -> Caderno
	...timestamps
});

export const session = sqliteTable(
	'session',
	{
		id: text('id').primaryKey(),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
		token: text('token').notNull().unique(),
		ipAddress: text('ip_address'),
		userAgent: text('user_agent'),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		...timestamps
	},
	(t) => [index('idx_session_user').on(t.userId)]
);

export const account = sqliteTable(
	'account',
	{
		id: text('id').primaryKey(),
		accountId: text('account_id').notNull(),
		providerId: text('provider_id').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		accessToken: text('access_token'),
		refreshToken: text('refresh_token'),
		idToken: text('id_token'),
		accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
		refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
		scope: text('scope'),
		password: text('password'),
		...timestamps
	},
	(t) => [index('idx_account_user').on(t.userId)]
);

export const verification = sqliteTable('verification', {
	id: text('id').primaryKey(),
	identifier: text('identifier').notNull(),
	value: text('value').notNull(),
	expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
	...timestamps
});

// ============================================================================
// 2. PLANO DE ESTUDOS, DISCIPLINAS, CICLOS PARALELOS E EDITAL
// ============================================================================

export const studyPlans = sqliteTable(
	'study_plans',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		name: text('name').notNull(), // Ex: "Delegado PCPE — 84 Dias"
		examName: text('exam_name').notNull(), // Ex: "Delegado de Polícia Civil — PCPE"
		examBoard: text('exam_board').notNull().default('CEBRASPE'),
		startDate: text('start_date').notNull(), // "2026-12-20"
		endDate: text('end_date').notNull(), // "2027-03-13"
		timezone: text('timezone').notNull().default('America/Recife'),

		// Regime Pomodoro (45/15 -> fator 0.75)
		pomodoroStudyMin: integer('pomodoro_study_min').notNull().default(45),
		pomodoroBreakMin: integer('pomodoro_break_min').notNull().default(15),

		// Metas brutas padrão em minutos (7h=420, 12h=720, 10h=600)
		weekdayGrossMin: integer('weekday_gross_min').notNull().default(420),
		saturdayHolidayGrossMin: integer('saturday_holiday_gross_min').notNull().default(720),
		sundayGrossMin: integer('sunday_gross_min').notNull().default(600),

		// Limiares pedagógicos da planilha
		reviewThreshold: real('review_threshold').notNull().default(0.75), // < 75% sugere revisão
		goodAccuracyBand: real('good_accuracy_band').notNull().default(0.8), // >= 80% verde
		warnAccuracyBand: real('warn_accuracy_band').notNull().default(0.65), // 65%..79.99% amarelo

		isPublicTemplate: integer('is_public_template', { mode: 'boolean' }).notNull().default(false),
		archivedAt: integer('archived_at', { mode: 'timestamp_ms' }),
		...timestamps
	},
	(t) => [index('idx_plans_user').on(t.userId)]
);

export type DisciplineGroup = 'nucleo_duro' | 'complementares';

export const planDisciplines = sqliteTable(
	'plan_disciplines',
	{
		id: text('id').primaryKey(),
		planId: text('plan_id')
			.notNull()
			.references(() => studyPlans.id, { onDelete: 'cascade' }),
		slug: text('slug').notNull(), // Ex: "direito-penal"
		name: text('name').notNull(), // Ex: "Direito Penal"
		shortName: text('short_name').notNull(), // Ex: "Penal"
		group: text('group').$type<DisciplineGroup>().notNull(),
		examQuestions: integer('exam_questions').notNull(), // Ex: 15
		hoursPerCycle: real('hours_per_cycle').notNull(), // Ex: 3.0, 2.5, 1.0
		colorHex: text('color_hex').notNull().default('#1B365D'),
		sortOrder: integer('sort_order').notNull(),
		...timestamps
	},
	(t) => [
		uniqueIndex('uq_plan_discipline_slug').on(t.planId, t.slug),
		index('idx_plan_disciplines_order').on(t.planId, t.sortOrder)
	]
);

export const planCycles = sqliteTable(
	'plan_cycles',
	{
		id: text('id').primaryKey(),
		planId: text('plan_id')
			.notNull()
			.references(() => studyPlans.id, { onDelete: 'cascade' }),
		code: text('code').$type<'A' | 'B'>().notNull(), // Ciclo A (Núcleo Duro) / Ciclo B (Complementares)
		title: text('title').notNull(),
		group: text('group').$type<DisciplineGroup>().notNull(),
		currentSlotOrder: integer('current_slot_order').notNull().default(1), // Cursor de recomendação automática
		completedLoops: integer('completed_loops').notNull().default(0),
		...timestamps
	},
	(t) => [uniqueIndex('uq_plan_cycle_code').on(t.planId, t.code)]
);

export const planCycleSlots = sqliteTable(
	'plan_cycle_slots',
	{
		id: text('id').primaryKey(),
		cycleId: text('cycle_id')
			.notNull()
			.references(() => planCycles.id, { onDelete: 'cascade' }),
		disciplineId: text('discipline_id')
			.notNull()
			.references(() => planDisciplines.id, { onDelete: 'cascade' }),
		slotOrder: integer('slot_order').notNull(), // 1..10 no Ciclo A; 1..7 no Ciclo B
		durationMinutes: integer('duration_minutes').notNull(), // 1.5h = 90 min; 1.0h = 60 min
		suggestedFocus: text('suggested_focus').notNull() // Ex: "Jurisprudência + Questões Cebraspe"
	},
	(t) => [uniqueIndex('uq_cycle_slot_order').on(t.cycleId, t.slotOrder)]
);

export const editalTopics = sqliteTable(
	'edital_topics',
	{
		id: text('id').primaryKey(),
		planId: text('plan_id')
			.notNull()
			.references(() => studyPlans.id, { onDelete: 'cascade' }),
		disciplineId: text('discipline_id')
			.notNull()
			.references(() => planDisciplines.id, { onDelete: 'cascade' }),
		sortOrder: integer('sort_order').notNull(),
		code: text('code'), // Ex: "6.1-6.7"
		title: text('title').notNull(), // Ex: "Teoria geral do crime..."
		label: text('label').notNull(), // Texto completo igual à Aba 18 da planilha

		// Checkboxes extras do Edital Verticalizado (melhoria sobre a planilha)
		theoryCompleted: integer('theory_completed', { mode: 'boolean' }).notNull().default(false),
		leiSecaCompleted: integer('lei_seca_completed', { mode: 'boolean' }).notNull().default(false),
		jurisCompleted: integer('juris_completed', { mode: 'boolean' }).notNull().default(false),
		questionsCompleted: integer('questions_completed', { mode: 'boolean' }).notNull().default(false),
		...timestamps
	},
	(t) => [index('idx_topics_discipline_order').on(t.disciplineId, t.sortOrder)]
);

export const planHolidays = sqliteTable(
	'plan_holidays',
	{
		id: text('id').primaryKey(),
		planId: text('plan_id')
			.notNull()
			.references(() => studyPlans.id, { onDelete: 'cascade' }),
		date: text('date').notNull(), // "2026-12-25"
		name: text('name').notNull() // "Natal"
	},
	(t) => [uniqueIndex('uq_plan_holiday_date').on(t.planId, t.date)]
);

export type TemplateDayCategory = 'weekday' | 'saturday_holiday' | 'sunday';

export const planBlockTemplates = sqliteTable(
	'plan_block_templates',
	{
		id: text('id').primaryKey(),
		planId: text('plan_id')
			.notNull()
			.references(() => studyPlans.id, { onDelete: 'cascade' }),
		dayCategory: text('day_category').$type<TemplateDayCategory>().notNull(),
		slotOrder: integer('slot_order').notNull(),
		label: text('label').notNull(), // Ex: "Bloco 2A"
		plannedMinutes: integer('planned_minutes').notNull(), // 90 ou 45
		startTime: text('start_time').notNull(), // "06:00"
		endTime: text('end_time').notNull() // "07:00"
	},
	(t) => [uniqueIndex('uq_plan_tpl_slot').on(t.planId, t.dayCategory, t.slotOrder)]
);

// ============================================================================
// 3. CRONOGRAMA DIÁRIO (84 DIAS) E REGISTRO DE SESSÕES / AGENDA (496 BLOCOS)
// ============================================================================

export type DayKind = 'weekday' | 'saturday' | 'sunday' | 'holiday';

export const studyDays = sqliteTable(
	'study_days',
	{
		id: text('id').primaryKey(),
		planId: text('plan_id')
			.notNull()
			.references(() => studyPlans.id, { onDelete: 'cascade' }),
		dayNumber: integer('day_number').notNull(), // 1..84
		date: text('date').notNull(), // "2026-12-20"
		weekdayName: text('weekday_name').notNull(), // "Domingo", "Segunda"...
		kind: text('kind').$type<DayKind>().notNull(),
		label: text('label').notNull(), // "Dia Útil", "Sábado", "Natal"...
		grossTargetMinutes: integer('gross_target_minutes').notNull(), // 420 (7h), 600 (10h), 720 (12h)
		netTargetMinutes: integer('net_target_minutes').notNull(), // 315 (5.25h), 450 (7.5h), 540 (9h)
		dailyNotes: text('daily_notes'),
		...timestamps
	},
	(t) => [
		uniqueIndex('uq_study_day_date').on(t.planId, t.date),
		uniqueIndex('uq_study_day_num').on(t.planId, t.dayNumber)
	]
);

export type CycleSelection = 'nucleo_duro' | 'complementares' | 'simulado';
export type StudyTypeCode =
	| 'teoria'
	| 'lei_seca'
	| 'jurisprudencia'
	| 'questoes'
	| 'teoria_questoes'
	| 'lei_seca_questoes'
	| 'revisao'
	| 'simulado';

export const studyBlocks = sqliteTable(
	'study_blocks',
	{
		id: text('id').primaryKey(),
		planId: text('plan_id')
			.notNull()
			.references(() => studyPlans.id, { onDelete: 'cascade' }),
		studyDayId: text('study_day_id')
			.notNull()
			.references(() => studyDays.id, { onDelete: 'cascade' }),
		date: text('date').notNull(), // Desnormalizado para filtros de intervalo ultrarrápidos
		sortOrder: integer('sort_order').notNull(),
		title: text('title').notNull(), // Ex: "Bloco 1 (90 min)"
		plannedMinutes: integer('planned_minutes').notNull(), // 90 ou 45
		startTime: text('start_time').notNull(), // "04:00"
		endTime: text('end_time').notNull(), // "06:00"

		// Campos preenchidos pelo aluno (Aba "Registro de Sessões")
		cycleKind: text('cycle_kind').$type<CycleSelection>(),
		disciplineId: text('discipline_id').references(() => planDisciplines.id, {
			onDelete: 'set null'
		}),
		studyType: text('study_type').$type<StudyTypeCode>(),
		minutesStudied: integer('minutes_studied'), // Coluna H (Tempo Líquido em minutos)
		pomodorosCompleted: integer('pomodoros_completed').notNull().default(0),
		questionsResolved: integer('questions_resolved'), // Coluna I
		questionsCorrect: integer('questions_correct'), // Coluna J
		editalTopicId: text('edital_topic_id').references(() => editalTopics.id, {
			onDelete: 'set null'
		}),
		topicFreeText: text('topic_free_text'), // Quando digita tópico customizado livremente (Coluna L)
		manualObservation: text('manual_observation'), // Observação complementar além da automática
		isExtraBlock: integer('is_extra_block', { mode: 'boolean' }).notNull().default(false),
		completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
		...timestamps
	},
	(t) => [
		index('idx_blocks_plan_date_order').on(t.planId, t.date, t.sortOrder),
		index('idx_blocks_plan_discipline').on(t.planId, t.disciplineId),
		check(
			'chk_questions_non_negative',
			sql`${t.questionsResolved} IS NULL OR (${t.questionsResolved} >= 0 AND COALESCE(${t.questionsCorrect}, 0) <= ${t.questionsResolved})`
		),
		check('chk_minutes_non_negative', sql`${t.minutesStudied} IS NULL OR ${t.minutesStudied} >= 0`)
	]
);

// ============================================================================
// 4. CADERNOS POR DISCIPLINA (Abas 6–17), ANEXOS R2 E FILA DE REVISÃO
// ============================================================================

export type NotebookReviewStatus = 'sim' | 'nao' | 'em_revisao';

export const notebookEntries = sqliteTable(
	'notebook_entries',
	{
		id: text('id').primaryKey(),
		planId: text('plan_id')
			.notNull()
			.references(() => studyPlans.id, { onDelete: 'cascade' }),
		disciplineId: text('discipline_id')
			.notNull()
			.references(() => planDisciplines.id, { onDelete: 'cascade' }),
		// FK direta elimina a fragilidade posicional da coluna oculta Chave_Sync!
		studyBlockId: text('study_block_id')
			.unique()
			.references(() => studyBlocks.id, { onDelete: 'set null' }),
		editalTopicId: text('edital_topic_id').references(() => editalTopics.id, {
			onDelete: 'set null'
		}),

		// Espelho sincronizado (Colunas A, B, C do Caderno)
		studyDate: text('study_date').notNull(),
		topicText: text('topic_text').notNull(),
		studyType: text('study_type').$type<StudyTypeCode>(),

		// Conteúdo autoral do aluno (Colunas D, E, F, G, H do Caderno)
		leiSecaArticles: text('lei_seca_articles').notNull().default(''), // Col D
		jurisprudencia: text('jurisprudencia').notNull().default(''), // Col E (STF / STJ)
		summaryNotes: text('summary_notes').notNull().default(''), // Col F (Markdown / Rich Text)
		doubtsAttention: text('doubts_attention').notNull().default(''), // Col G
		reviewStatus: text('review_status').$type<NotebookReviewStatus>().notNull().default('nao'), // Col H

		// Controle de indexação semântica no Cloudflare Vectorize via Queue
		contentHash: text('content_hash'),
		vectorIndexedAt: integer('vector_indexed_at', { mode: 'timestamp_ms' }),
		sourceChannel: text('source_channel').$type<'web' | 'xlsx_import' | 'inbound_email' | 'voice'>().notNull().default('web'),
		...timestamps
	},
	(t) => [
		index('idx_notebook_plan_disc_date').on(t.planId, t.disciplineId, t.studyDate),
		index('idx_notebook_review_status').on(t.planId, t.reviewStatus)
	]
);

export const notebookAttachments = sqliteTable(
	'notebook_attachments',
	{
		id: text('id').primaryKey(),
		notebookEntryId: text('notebook_entry_id')
			.notNull()
			.references(() => notebookEntries.id, { onDelete: 'cascade' }),
		r2Key: text('r2_key').notNull().unique(),
		fileName: text('file_name').notNull(),
		mimeType: text('mime_type').notNull(),
		sizeBytes: integer('size_bytes').notNull(),
		...timestamps
	},
	(t) => [index('idx_attachments_entry').on(t.notebookEntryId)]
);

export const revisionItems = sqliteTable(
	'revision_items',
	{
		id: text('id').primaryKey(),
		planId: text('plan_id')
			.notNull()
			.references(() => studyPlans.id, { onDelete: 'cascade' }),
		disciplineId: text('discipline_id')
			.notNull()
			.references(() => planDisciplines.id, { onDelete: 'cascade' }),
		sourceBlockId: text('source_block_id').references(() => studyBlocks.id, {
			onDelete: 'set null'
		}),
		notebookEntryId: text('notebook_entry_id').references(() => notebookEntries.id, {
			onDelete: 'set null'
		}),
		editalTopicId: text('edital_topic_id').references(() => editalTopics.id, {
			onDelete: 'set null'
		}),
		topicLabel: text('topic_label').notNull(),
		reason: text('reason')
			.$type<'low_accuracy' | 'manual_flag' | 'spaced_repetition'>()
			.notNull(),
		triggerAccuracy: real('trigger_accuracy'), // Ex: 0.72 (< 0.75)
		dueDate: text('due_date').notNull(), // "YYYY-MM-DD"
		stage: integer('stage').notNull().default(1), // 1 (+24h), 2 (+7d), 3 (+21d)
		status: text('status').$type<'pending' | 'completed' | 'dismissed'>().notNull().default('pending'),
		completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
		...timestamps
	},
	(t) => [index('idx_revisions_plan_due').on(t.planId, t.status, t.dueDate)]
);

export const importExportJobs = sqliteTable(
	'import_export_jobs',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		planId: text('plan_id').references(() => studyPlans.id, { onDelete: 'set null' }),
		kind: text('kind').$type<'xlsx_import' | 'xlsx_export' | 'pdf_schedule' | 'pdf_notebooks'>().notNull(),
		status: text('status').$type<'queued' | 'running' | 'completed' | 'failed'>().notNull().default('queued'),
		r2InputKey: text('r2_input_key'),
		r2OutputKey: text('r2_output_key'),
		workflowInstanceId: text('workflow_instance_id'),
		errorMessage: text('error_message'),
		...timestamps
	},
	(t) => [index('idx_jobs_user_created').on(t.userId, t.createdAt)]
);
```

---

## 4. Pipeline de Migrations com Drizzle Kit e `cf` CLI

### 4.1 `packages/shared/drizzle.config.ts`
```ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
	schema: './src/db/schema.ts',
	out: './drizzle',
	dialect: 'sqlite'
});
```

### 4.2 Fluxo de Comandos de Banco de Dados
1. **Gerar SQL de migration após editar `schema.ts`:**
   ```bash
   pnpm --filter @planilhaestudos/shared drizzle-kit generate
   ```
2. **Aplicar migrations no D1 local (compartilhado em `.cloudflare/state`):**
   ```bash
   pnpm --filter @planilhaestudos/web exec cf d1 migrations apply --local --dir ../../packages/shared/drizzle
   ```
3. **Aplicar migrations em Staging / Produção (usando o `<DATABASE_ID>` retornado por `cf d1 list`):**
   ```bash
   npx cf d1 migrations apply <DATABASE_ID> --dir packages/shared/drizzle
   ```

---

## 5. Algoritmo de Seed / Clonagem do Plano Oficial (`plano-pcpe-84d.json`)

Quando um usuário cria sua conta (ou clica em **"Novo Plano → Template Delegado PCPE 84 Dias"**), o serviço `clonePcpeSeedPlan(db, userId, options)` executa:

1. Lê o JSON estático [`data/seed/plano-pcpe-84d.json`](../data/seed/plano-pcpe-84d.json) empacotado no build TypeScript (sem acesso a `fs`).
2. Permite opcionalmente deslocar `startDate` (recalculando os 84 dias e modelos de dia útil/sábado/domingo/feriado) ou manter `2026-12-20` a `2027-03-13`.
3. Insere em lotes seguros para o limite de 100 variáveis do D1 via `db.batch()`:
   - `1` registro em `study_plans`
   - `12` registros em `plan_disciplines` (chunks de 8)
   - `2` registros em `plan_cycles` (`A` e `B`) + `17` registros em `plan_cycle_slots`
   - `205` registros em `edital_topics` (chunks de 8)
   - `4` registros em `plan_holidays` + `20` registros em `plan_block_templates` (`5 + 6 + 9`)
   - `84` registros em `study_days` (chunks de 8)
   - `496` registros em `study_blocks` (chunks de 6)
4. Se `options.includeExampleSessions === true` (modo demonstração e testes de paridade), popula também as 3 sessões do dia `2026-12-20`, os 3 registros correspondentes em `notebook_entries` e o item automático de revisão de Criminologia (`72% < 75%`).
