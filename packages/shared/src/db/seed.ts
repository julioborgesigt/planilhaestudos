import { eq } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import { ulid } from 'ulidx';
import { computeBlockAccuracy, computeBlockAutoObservation } from '../domain/pomodoro.ts';
import { addDaysIso, getUtcDayOfWeek, getWeekdayPtBr } from '../domain/time.ts';
import { pcpeSeedData } from '../seed-data.ts';
import type {
	CycleSelection,
	DayKind,
	StudyTypeCode,
	TemplateDayCategory
} from '../types/index.ts';
import { batchInsertD1 } from './batch.ts';
import * as schema from './schema.ts';

const DISCIPLINE_PALETTE: Record<string, string> = {
	'direito-penal': '#1B365D',
	'direito-processual-penal': '#25487A',
	'direito-constitucional': '#1D4ED8',
	'direito-administrativo': '#0369A1',
	'legislacao-extravagante': '#0F766E',
	'direito-civil-empresarial': '#D97706',
	'legislacao-estadual': '#B45309',
	'medicina-legal': '#7C3AED',
	criminologia: '#9333EA',
	'direitos-humanos': '#059669',
	'direito-tributario': '#4F46E5',
	'direito-ambiental': '#15803D'
};

const EXCEL_CYCLE_TO_CODE: Record<string, CycleSelection> = {
	'Núcleo Duro': 'nucleo_duro',
	Complementares: 'complementares',
	Simulado: 'simulado'
};

const EXCEL_STUDY_TYPE_TO_CODE: Record<string, StudyTypeCode> = {
	Teoria: 'teoria',
	'Lei Seca': 'lei_seca',
	Jurisprudência: 'jurisprudencia',
	Questões: 'questoes',
	'Teoria + Questões': 'teoria_questoes',
	'Lei Seca + Questões': 'lei_seca_questoes',
	Revisão: 'revisao',
	Simulado: 'simulado'
};

export interface ClonePcpePlanOptions {
	userId: string;
	planName?: string;
	startDate?: string; // Padrão "2026-12-20"
	timezone?: string; // Padrão "America/Recife"
	includeExampleSessions?: boolean;
	setAsActiveForUser?: boolean;
}

export interface ClonePcpePlanResult {
	planId: string;
	disciplinesCount: number;
	topicsCount: number;
	daysCount: number;
	blocksCount: number;
}

/**
 * Clona o plano completo de 84 dias da planilha oficial para um usuário no Cloudflare D1,
 * respeitando estritamente o limite de 100 variáveis SQL por statement via `batchInsertD1`.
 */
export async function clonePcpeSeedPlan(
	db: DrizzleD1Database<typeof schema>,
	options: ClonePcpePlanOptions
): Promise<ClonePcpePlanResult> {
	const now = new Date();
	const planId = ulid();
	const startDate = options.startDate ?? pcpeSeedData.plan.startDate;
	const isOriginalDates = startDate === pcpeSeedData.plan.startDate;
	const totalDays = pcpeSeedData.plan.totalDays;
	const endDate = isOriginalDates
		? pcpeSeedData.plan.endDate
		: addDaysIso(startDate, totalDays - 1);
	const timezone = options.timezone ?? pcpeSeedData.plan.timezone;

	// 1. Criar Plano
	await db.insert(schema.studyPlans).values({
		id: planId,
		userId: options.userId,
		name: options.planName ?? pcpeSeedData.plan.name,
		examName: pcpeSeedData.plan.exam,
		examBoard: pcpeSeedData.plan.board,
		startDate,
		endDate,
		timezone,
		pomodoroStudyMin: pcpeSeedData.plan.pomodoro.studyMinutes,
		pomodoroBreakMin: pcpeSeedData.plan.pomodoro.breakMinutes,
		weekdayGrossMin: pcpeSeedData.plan.dailyGrossHours.weekday * 60,
		saturdayHolidayGrossMin: pcpeSeedData.plan.dailyGrossHours.saturday_holiday * 60,
		sundayGrossMin: pcpeSeedData.plan.dailyGrossHours.sunday * 60,
		reviewThreshold: pcpeSeedData.plan.reviewAccuracyThreshold,
		goodAccuracyBand: pcpeSeedData.plan.accuracyBands.good,
		warnAccuracyBand: pcpeSeedData.plan.accuracyBands.warning,
		isPublicTemplate: false,
		createdAt: now,
		updatedAt: now
	});

	// 2. Inserir as 12 disciplinas
	const discIdBySlug = new Map<string, string>();
	const disciplineRows: (typeof schema.planDisciplines.$inferInsert)[] =
		pcpeSeedData.disciplines.map((d) => {
			const id = ulid();
			discIdBySlug.set(d.slug, id);
			return {
				id,
				planId,
				slug: d.slug,
				name: d.name,
				shortName: d.shortName,
				group: d.group,
				examQuestions: d.examQuestions,
				hoursPerCycle: d.hoursPerCycle,
				colorHex: DISCIPLINE_PALETTE[d.slug] ?? '#1B365D',
				sortOrder: d.sortOrder,
				createdAt: now,
				updatedAt: now
			};
		});
	await batchInsertD1(db, schema.planDisciplines, disciplineRows);

	// 3. Inserir Ciclos A e B + 17 Slots
	const cycleRows: (typeof schema.planCycles.$inferInsert)[] = [];
	const slotRows: (typeof schema.planCycleSlots.$inferInsert)[] = [];

	for (const cyc of pcpeSeedData.cycles) {
		const cycleId = ulid();
		cycleRows.push({
			id: cycleId,
			planId,
			code: cyc.kind,
			title: cyc.title,
			group: cyc.kind === 'A' ? 'nucleo_duro' : 'complementares',
			currentSlotOrder: 1,
			completedLoops: 0,
			createdAt: now,
			updatedAt: now
		});

		for (const s of cyc.slots) {
			const discId = discIdBySlug.get(s.discipline);
			if (!discId) continue;
			slotRows.push({
				id: ulid(),
				cycleId,
				disciplineId: discId,
				slotOrder: s.order,
				durationMinutes: Math.round(s.durationHours * 60),
				suggestedFocus: s.suggestedFocus
			});
		}
	}
	await batchInsertD1(db, schema.planCycles, cycleRows);
	await batchInsertD1(db, schema.planCycleSlots, slotRows);

	// 4. Inserir os 205 tópicos do edital
	const topicIdByDiscAndLabel = new Map<string, string>();
	const topicRows: (typeof schema.editalTopics.$inferInsert)[] = [];
	for (const t of pcpeSeedData.topics) {
		const discId = discIdBySlug.get(t.discipline);
		if (!discId) continue;
		const id = ulid();
		topicIdByDiscAndLabel.set(`${t.discipline}::${t.label}`, id);
		topicRows.push({
			id,
			planId,
			disciplineId: discId,
			sortOrder: t.order,
			code: t.code,
			title: t.title,
			label: t.label,
			theoryCompleted: false,
			leiSecaCompleted: false,
			jurisCompleted: false,
			questionsCompleted: false,
			createdAt: now,
			updatedAt: now
		});
	}
	await batchInsertD1(db, schema.editalTopics, topicRows);

	// 5. Feriados e Templates de Blocos
	const holidayMap = new Map<string, string>(
		pcpeSeedData.holidays.map((h) => [h.date, h.name])
	);
	const holidayRows: (typeof schema.planHolidays.$inferInsert)[] = pcpeSeedData.holidays.map(
		(h) => ({
			id: ulid(),
			planId,
			date: h.date,
			name: h.name
		})
	);
	await batchInsertD1(db, schema.planHolidays, holidayRows);

	const templateRows: (typeof schema.planBlockTemplates.$inferInsert)[] = [];
	for (const cat of ['weekday', 'saturday_holiday', 'sunday'] as TemplateDayCategory[]) {
		for (const tpl of pcpeSeedData.blockTemplates[cat]) {
			templateRows.push({
				id: ulid(),
				planId,
				dayCategory: cat,
				slotOrder: tpl.order,
				label: tpl.label,
				plannedMinutes: tpl.plannedMinutes,
				startTime: tpl.start,
				endTime: tpl.end
			});
		}
	}
	await batchInsertD1(db, schema.planBlockTemplates, templateRows);

	// 6. Gerar os 84 dias e os ~496 blocos
	const dayRows: (typeof schema.studyDays.$inferInsert)[] = [];
	const blockRows: (typeof schema.studyBlocks.$inferInsert)[] = [];

	const exampleMap = new Map<string, (typeof pcpeSeedData.exampleSessions)[number]>();
	if (options.includeExampleSessions) {
		for (const ex of pcpeSeedData.exampleSessions) {
			const shiftedDate = isOriginalDates ? ex.date : startDate;
			exampleMap.set(`${shiftedDate}::${ex.block}`, ex);
		}
	}

	const notebookRows: (typeof schema.notebookEntries.$inferInsert)[] = [];
	const revisionRows: (typeof schema.revisionItems.$inferInsert)[] = [];

	for (let i = 0; i < totalDays; i++) {
		const seedDay = pcpeSeedData.days[i];
		const date = isOriginalDates ? seedDay.date : addDaysIso(startDate, i);
		let kind: DayKind;
		let label: string;
		let grossHours: number;

		if (isOriginalDates) {
			kind = seedDay.kind;
			label = seedDay.label;
			grossHours = seedDay.grossHours;
		} else {
			const hol = holidayMap.get(date);
			const dow = getUtcDayOfWeek(date);
			if (hol) {
				kind = 'holiday';
				label = hol;
				grossHours = pcpeSeedData.plan.dailyGrossHours.saturday_holiday;
			} else if (dow === 0) {
				kind = 'sunday';
				label = 'Domingo';
				grossHours = pcpeSeedData.plan.dailyGrossHours.sunday;
			} else if (dow === 6) {
				kind = 'saturday';
				label = 'Sábado';
				grossHours = pcpeSeedData.plan.dailyGrossHours.saturday_holiday;
			} else {
				kind = 'weekday';
				label = 'Dia Útil';
				grossHours = pcpeSeedData.plan.dailyGrossHours.weekday;
			}
		}

		const grossTargetMinutes = Math.round(grossHours * 60);
		const netTargetMinutes = Math.round(
			grossTargetMinutes * pcpeSeedData.plan.pomodoro.netFactor
		);
		const dayId = ulid();

		dayRows.push({
			id: dayId,
			planId,
			dayNumber: i + 1,
			date,
			weekdayName: isOriginalDates ? seedDay.weekday : getWeekdayPtBr(date),
			kind,
			label,
			grossTargetMinutes,
			netTargetMinutes,
			dailyNotes: null,
			createdAt: now,
			updatedAt: now
		});

		const tplCat: TemplateDayCategory =
			kind === 'saturday' || kind === 'holiday' ? 'saturday_holiday' : kind;

		for (const tpl of pcpeSeedData.blockTemplates[tplCat]) {
			const blockId = ulid();
			const fullTitle = `${tpl.label} (${tpl.plannedMinutes} min)`;
			const ex = exampleMap.get(`${date}::${fullTitle}`);

			const cycleKind = ex?.cycle ? (EXCEL_CYCLE_TO_CODE[ex.cycle] ?? null) : null;
			const disciplineId = ex?.discipline ? (discIdBySlug.get(ex.discipline) ?? null) : null;
			const studyType = ex?.studyType ? (EXCEL_STUDY_TYPE_TO_CODE[ex.studyType] ?? null) : null;
			const matchedTopicId =
				ex?.discipline && ex?.topic
					? (topicIdByDiscAndLabel.get(`${ex.discipline}::${ex.topic}`) ?? null)
					: null;

			blockRows.push({
				id: blockId,
				planId,
				studyDayId: dayId,
				date,
				sortOrder: tpl.order,
				title: fullTitle,
				plannedMinutes: tpl.plannedMinutes,
				startTime: tpl.start,
				endTime: tpl.end,
				cycleKind,
				disciplineId,
				studyType,
				minutesStudied: ex?.minutesStudied ?? null,
				pomodorosCompleted:
					ex?.minutesStudied != null ? Math.floor(ex.minutesStudied / 45) : 0,
				questionsResolved: ex?.questions ?? null,
				questionsCorrect: ex?.correct ?? null,
				editalTopicId: matchedTopicId,
				topicFreeText: matchedTopicId ? null : (ex?.topic ?? null),
				manualObservation: null,
				isExtraBlock: false,
				completedAt:
					ex?.minutesStudied && ex.minutesStudied >= tpl.plannedMinutes ? now : null,
				createdAt: now,
				updatedAt: now
			});

			// Sincroniza Caderno (substituindo Chave_Sync) quando há disciplina + tópico
			if (disciplineId && ex?.topic) {
				const notebookId = ulid();
				notebookRows.push({
					id: notebookId,
					planId,
					disciplineId,
					studyBlockId: blockId,
					editalTopicId: matchedTopicId,
					studyDate: date,
					topicText: ex.topic,
					studyType,
					leiSecaArticles: '',
					jurisprudencia: '',
					summaryNotes: '',
					doubtsAttention: '',
					reviewStatus: 'nao',
					contentHash: null,
					vectorIndexedAt: null,
					sourceChannel: 'xlsx_import',
					createdAt: now,
					updatedAt: now
				});

				// Dispara item automático de revisão se % acerto < 75%
				const acc = computeBlockAccuracy(ex.questions, ex.correct);
				const obs = computeBlockAutoObservation(
					acc,
					pcpeSeedData.plan.reviewAccuracyThreshold
				);
				if (obs.needsRevision) {
					revisionRows.push({
						id: ulid(),
						planId,
						disciplineId,
						sourceBlockId: blockId,
						notebookEntryId: notebookId,
						editalTopicId: matchedTopicId,
						topicLabel: ex.topic,
						reason: 'low_accuracy',
						triggerAccuracy: acc,
						dueDate: addDaysIso(date, 1),
						stage: 1,
						status: 'pending',
						completedAt: null,
						createdAt: now,
						updatedAt: now
					});
				}
			}
		}
	}

	await batchInsertD1(db, schema.studyDays, dayRows);
	await batchInsertD1(db, schema.studyBlocks, blockRows);

	if (notebookRows.length > 0) {
		await batchInsertD1(db, schema.notebookEntries, notebookRows);
	}
	if (revisionRows.length > 0) {
		await batchInsertD1(db, schema.revisionItems, revisionRows);
	}

	if (options.setAsActiveForUser ?? true) {
		await db
			.update(schema.user)
			.set({ activePlanId: planId, updatedAt: now })
			.where(eq(schema.user.id, options.userId));
	}

	return {
		planId,
		disciplinesCount: disciplineRows.length,
		topicsCount: topicRows.length,
		daysCount: dayRows.length,
		blocksCount: blockRows.length
	};
}
