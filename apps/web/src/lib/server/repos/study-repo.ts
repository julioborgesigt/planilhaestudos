import { env } from 'cloudflare:workers';
import { and, asc, desc, eq, inArray, like, or } from 'drizzle-orm';
import { ulid } from 'ulidx';
import * as schema from '@planilhaestudos/shared/db/schema';
import { clonePcpeSeedPlan } from '@planilhaestudos/shared/db/seed';
import {
	type CycleSlotCandidate,
	type DashboardSummary,
	addDaysIso,
	computeBlockAccuracy,
	computeBlockAgendaStatus,
	computeBlockAutoObservation,
	computeCountedStudiedMinutes,
	computeFullPlanAnalytics,
	computeNetTargetMinutes,
	computeTimeCellSemaphore,
	getLocalClock,
	recommendNextCycleSlot
} from '@planilhaestudos/shared/domain';
import type {
	AppendDrillMistakesSchema,
	CompleteRevisionItemSchema,
	CreateExtraBlockSchema,
	CreatePlanFromTemplateSchema,
	ResetCycleCursorSchema,
	ToggleEditalTopicSchema,
	UpdateCycleSlotSchema,
	UpdateDisciplineWeightSchema,
	UpdatePlanSettingsSchema,
	UpdateStudyBlockInput,
	UpdateStudyDaySchema,
	UpsertNotebookEntryInput
} from '@planilhaestudos/shared/validators';
import type * as v from 'valibot';
import type { AppDatabase } from '$lib/server/db';

async function sha256Hex(input: string): Promise<string> {
	const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
	return Array.from(new Uint8Array(buf))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

export async function invalidatePlanCaches(planId: string): Promise<void> {
	await Promise.allSettled([
		env.CACHE_KV.delete(`plan_snapshot:${planId}`),
		env.CACHE_KV.delete(`dash:${planId}`)
	]);
}

export async function assertPlanOwnership(db: AppDatabase, userId: string, planId: string) {
	const [plan] = await db
		.select()
		.from(schema.studyPlans)
		.where(and(eq(schema.studyPlans.id, planId), eq(schema.studyPlans.userId, userId)))
		.limit(1);

	if (!plan) {
		throw new Error('Plano de estudos não encontrado ou acesso negado.');
	}
	return plan;
}

export async function listUserPlans(db: AppDatabase, userId: string) {
	return await db
		.select()
		.from(schema.studyPlans)
		.where(eq(schema.studyPlans.userId, userId))
		.orderBy(desc(schema.studyPlans.createdAt));
}

interface CachedPlanRawSnapshot {
	plan: typeof schema.studyPlans.$inferSelect;
	disciplines: (typeof schema.planDisciplines.$inferSelect)[];
	days: (typeof schema.studyDays.$inferSelect)[];
	blocks: (typeof schema.studyBlocks.$inferSelect)[];
}

async function getPlanRawSnapshot(
	db: AppDatabase,
	userId: string,
	planId: string
): Promise<CachedPlanRawSnapshot> {
	const cacheKey = `plan_snapshot:${planId}`;
	try {
		const cached = await env.CACHE_KV.get<CachedPlanRawSnapshot>(cacheKey, 'json');
		if (cached && cached.plan.userId === userId) {
			return cached;
		}
	} catch {
		// Continua para D1
	}

	const plan = await assertPlanOwnership(db, userId, planId);
	const [disciplines, days, blocks] = await Promise.all([
		db
			.select()
			.from(schema.planDisciplines)
			.where(eq(schema.planDisciplines.planId, planId))
			.orderBy(asc(schema.planDisciplines.sortOrder)),
		db
			.select()
			.from(schema.studyDays)
			.where(eq(schema.studyDays.planId, planId))
			.orderBy(asc(schema.studyDays.dayNumber)),
		db
			.select()
			.from(schema.studyBlocks)
			.where(eq(schema.studyBlocks.planId, planId))
			.orderBy(asc(schema.studyBlocks.date), asc(schema.studyBlocks.sortOrder))
	]);

	const snapshot: CachedPlanRawSnapshot = { plan, disciplines, days, blocks };
	try {
		await env.CACHE_KV.put(cacheKey, JSON.stringify(snapshot), { expirationTtl: 120 });
	} catch {
		// Ignora falha de escrita de cache
	}

	return snapshot;
}

export async function getDashboardData(
	db: AppDatabase,
	userId: string,
	planId: string
): Promise<{
	plan: typeof schema.studyPlans.$inferSelect;
	analytics: DashboardSummary;
	pendingRevisionsCount: number;
	editalCoverage: {
		total: number;
		theory: number;
		leiSeca: number;
		juris: number;
		questions: number;
		anyCompleted: number;
		overallRatio: number;
	};
	paceStats: {
		daysRemaining: number;
		currentStreakDays: number;
		activeDaysCount: number;
		avgDailyNetHoursLast7: number;
		projectedFinalNetHours: number;
	};
	clock: ReturnType<typeof getLocalClock>;
}> {
	const snapshot = await getPlanRawSnapshot(db, userId, planId);
	const clock = getLocalClock(new Date(), snapshot.plan.timezone);

	const analytics = computeFullPlanAnalytics({
		disciplines: snapshot.disciplines,
		days: snapshot.days,
		blocks: snapshot.blocks,
		clock,
		reviewThreshold: snapshot.plan.reviewThreshold,
		goodBand: snapshot.plan.goodAccuracyBand,
		warningBand: snapshot.plan.warnAccuracyBand
	});

	const [pendingRevisions, allTopics] = await Promise.all([
		db
			.select({ id: schema.revisionItems.id })
			.from(schema.revisionItems)
			.where(
				and(
					eq(schema.revisionItems.planId, planId),
					eq(schema.revisionItems.status, 'pending')
				)
			),
		db
			.select({
				theoryCompleted: schema.editalTopics.theoryCompleted,
				leiSecaCompleted: schema.editalTopics.leiSecaCompleted,
				jurisCompleted: schema.editalTopics.jurisCompleted,
				questionsCompleted: schema.editalTopics.questionsCompleted
			})
			.from(schema.editalTopics)
			.where(eq(schema.editalTopics.planId, planId))
	]);

	let theory = 0;
	let leiSeca = 0;
	let juris = 0;
	let questions = 0;
	let anyCompleted = 0;
	for (const t of allTopics) {
		if (t.theoryCompleted) theory += 1;
		if (t.leiSecaCompleted) leiSeca += 1;
		if (t.jurisCompleted) juris += 1;
		if (t.questionsCompleted) questions += 1;
		if (t.theoryCompleted || t.leiSecaCompleted || t.jurisCompleted || t.questionsCompleted) {
			anyCompleted += 1;
		}
	}
	const totalTopics = allTopics.length;
	const overallRatio =
		totalTopics > 0 ? (theory + leiSeca + juris + questions) / (totalTopics * 4) : 0;

	// Contagem regressiva, ofensiva (streak) e projeção de ritmo até o fim do plano
	const remainingDays = analytics.dailyRows.filter((d) => d.date >= clock.todayIso);
	const daysRemaining = remainingDays.length;
	const activeDays = analytics.dailyRows.filter((d) => d.realizedNetHours > 0);
	const activeDaysCount = activeDays.length;

	// Ofensiva: sequência de dias com estudo terminado hoje (ou ontem)
	const pastOrToday = analytics.dailyRows.filter((d) => d.date <= clock.todayIso).reverse();
	let currentStreakDays = 0;
	for (let i = 0; i < pastOrToday.length; i++) {
		const row = pastOrToday[i];
		if (row.realizedNetHours > 0) {
			currentStreakDays += 1;
		} else if (i === 0 && row.date === clock.todayIso) {
			// Hoje ainda está em andamento, continua contando a partir de ontem
			continue;
		} else {
			break;
		}
	}

	const last7Active = activeDays.slice(-7);
	const avgDailyNetHoursLast7 =
		last7Active.length > 0
			? last7Active.reduce((s, d) => s + d.realizedNetHours, 0) / last7Active.length
			: 0;
	const projectedFinalNetHours =
		analytics.studiedNetHours + avgDailyNetHoursLast7 * daysRemaining;

	return {
		plan: snapshot.plan,
		analytics,
		pendingRevisionsCount: pendingRevisions.length,
		editalCoverage: {
			total: totalTopics,
			theory,
			leiSeca,
			juris,
			questions,
			anyCompleted,
			overallRatio
		},
		paceStats: {
			daysRemaining,
			currentStreakDays,
			activeDaysCount,
			avgDailyNetHoursLast7,
			projectedFinalNetHours
		},
		clock
	};
}

/**
 * Estação Diária (/hoje): se a data atual estiver fora do intervalo de 84 dias do plano
 * (ex: antes do início ou após o término), seleciona o dia correspondente mais próximo ou a data solicitada.
 */
export async function getTodayStationData(
	db: AppDatabase,
	userId: string,
	planId: string,
	requestedDate?: string
) {
	const plan = await assertPlanOwnership(db, userId, planId);
	const clock = getLocalClock(new Date(), plan.timezone);

	const days = await db
		.select()
		.from(schema.studyDays)
		.where(eq(schema.studyDays.planId, planId))
		.orderBy(asc(schema.studyDays.dayNumber));

	if (days.length === 0) {
		throw new Error('O plano não possui dias cadastrados.');
	}

	let targetDate = requestedDate ?? clock.todayIso;
	let activeDay = days.find((d) => d.date === targetDate);
	if (!activeDay) {
		if (targetDate < days[0].date) {
			activeDay = days[0];
		} else if (targetDate > days[days.length - 1].date) {
			activeDay = days[days.length - 1];
		} else {
			activeDay = days[0];
		}
		targetDate = activeDay.date;
	}

	const [disciplines, topics, dayBlocks, notebooksForDay, cycles, pendingRevisions] =
		await Promise.all([
			db
				.select()
				.from(schema.planDisciplines)
				.where(eq(schema.planDisciplines.planId, planId))
				.orderBy(asc(schema.planDisciplines.sortOrder)),
			db
				.select()
				.from(schema.editalTopics)
				.where(eq(schema.editalTopics.planId, planId))
				.orderBy(asc(schema.editalTopics.sortOrder)),
			db
				.select()
				.from(schema.studyBlocks)
				.where(
					and(eq(schema.studyBlocks.planId, planId), eq(schema.studyBlocks.date, targetDate))
				)
				.orderBy(asc(schema.studyBlocks.sortOrder)),
			db
				.select()
				.from(schema.notebookEntries)
				.where(
					and(
						eq(schema.notebookEntries.planId, planId),
						eq(schema.notebookEntries.studyDate, targetDate)
					)
				),
			db.select().from(schema.planCycles).where(eq(schema.planCycles.planId, planId)),
			db
				.select()
				.from(schema.revisionItems)
				.where(
					and(
						eq(schema.revisionItems.planId, planId),
						eq(schema.revisionItems.status, 'pending')
					)
				)
				.orderBy(asc(schema.revisionItems.dueDate))
				.limit(10)
		]);

	const cycleIds = cycles.map((c) => c.id);
	const slots =
		cycleIds.length > 0
			? await db
					.select()
					.from(schema.planCycleSlots)
					.where(inArray(schema.planCycleSlots.cycleId, cycleIds))
					.orderBy(asc(schema.planCycleSlots.slotOrder))
			: [];

	const discMap = new Map(disciplines.map((d) => [d.id, d]));
	const topicMap = new Map(topics.map((t) => [t.id, t]));
	const notebookByBlockId = new Map(
		notebooksForDay.filter((n) => n.studyBlockId).map((n) => [n.studyBlockId!, n])
	);

	const enrichedBlocks = dayBlocks.map((b) => {
		const disc = b.disciplineId ? (discMap.get(b.disciplineId) ?? null) : null;
		const topic = b.editalTopicId ? (topicMap.get(b.editalTopicId) ?? null) : null;
		const acc = computeBlockAccuracy(b.questionsResolved, b.questionsCorrect);
		const obs = computeBlockAutoObservation(acc, plan.reviewThreshold);
		const status = computeBlockAgendaStatus(b, clock);
		const semaphore = computeTimeCellSemaphore(b, clock);
		const { countedMinutes, unassignedMinutesWarning } = computeCountedStudiedMinutes(b);

		return {
			...b,
			discipline: disc,
			topic,
			resolvedTopicLabel: topic?.label ?? b.topicFreeText ?? '',
			accuracy: acc,
			autoObservation: obs.message,
			needsRevision: obs.needsRevision,
			agendaStatus: status,
			timeSemaphore: semaphore,
			countedMinutes,
			unassignedMinutesWarning,
			notebookEntry: notebookByBlockId.get(b.id) ?? null
		};
	});

	const dayCountedMinutes = enrichedBlocks.reduce((s, b) => s + b.countedMinutes, 0);

	return {
		plan,
		clock,
		activeDay,
		totalDays: days.length,
		prevDate: activeDay.dayNumber > 1 ? days[activeDay.dayNumber - 2].date : null,
		nextDate: activeDay.dayNumber < days.length ? days[activeDay.dayNumber].date : null,
		dayRealizedNetHours: dayCountedMinutes / 60,
		dayTargetNetHours: activeDay.netTargetMinutes / 60,
		blocks: enrichedBlocks,
		disciplines,
		topics,
		cycles: cycles.map((c) => ({
			...c,
			slots: slots
				.filter((s) => s.cycleId === c.id)
				.map((s) => ({
					...s,
					disciplineName: discMap.get(s.disciplineId)?.name ?? 'Disciplina'
				}))
		})),
		pendingRevisions
	};
}

export async function getSessionsAndAgendaView(
	db: AppDatabase,
	userId: string,
	planId: string,
	opts?: { weekNumber?: number; disciplineId?: string; statusFilter?: string }
) {
	const snapshot = await getPlanRawSnapshot(db, userId, planId);
	const clock = getLocalClock(new Date(), snapshot.plan.timezone);

	const topics = await db
		.select()
		.from(schema.editalTopics)
		.where(eq(schema.editalTopics.planId, planId))
		.orderBy(asc(schema.editalTopics.sortOrder));

	const discMap = new Map(snapshot.disciplines.map((d) => [d.id, d]));
	const topicMap = new Map(topics.map((t) => [t.id, t]));
	const dayByDate = new Map(snapshot.days.map((d) => [d.date, d]));

	const allEnriched = snapshot.blocks.map((b) => {
		const day = dayByDate.get(b.date);
		const weekNumber = day ? Math.ceil(day.dayNumber / 7) : 1;
		const disc = b.disciplineId ? (discMap.get(b.disciplineId) ?? null) : null;
		const topic = b.editalTopicId ? (topicMap.get(b.editalTopicId) ?? null) : null;
		const accuracy = computeBlockAccuracy(b.questionsResolved, b.questionsCorrect);
		const obs = computeBlockAutoObservation(accuracy, snapshot.plan.reviewThreshold);
		const agendaStatus = computeBlockAgendaStatus(b, clock);
		const timeSemaphore = computeTimeCellSemaphore(b, clock);
		const { unassignedMinutesWarning } = computeCountedStudiedMinutes(b);

		return {
			...b,
			dayNumber: day?.dayNumber ?? 1,
			weekdayName: day?.weekdayName ?? '',
			dayLabel: day?.label ?? '',
			weekNumber,
			discipline: disc,
			topic,
			resolvedTopicLabel: topic?.label ?? b.topicFreeText ?? '',
			accuracy,
			autoObservation: obs.message,
			needsRevision: obs.needsRevision,
			agendaStatus,
			timeSemaphore,
			unassignedMinutesWarning
		};
	});

	const filtered = allEnriched.filter((b) => {
		if (opts?.weekNumber && b.weekNumber !== opts.weekNumber) return false;
		if (opts?.disciplineId && b.disciplineId !== opts.disciplineId) return false;
		if (opts?.statusFilter && b.agendaStatus !== opts.statusFilter) return false;
		return true;
	});

	const analytics = computeFullPlanAnalytics({
		disciplines: snapshot.disciplines,
		days: snapshot.days,
		blocks: snapshot.blocks,
		clock,
		reviewThreshold: snapshot.plan.reviewThreshold,
		goodBand: snapshot.plan.goodAccuracyBand,
		warningBand: snapshot.plan.warnAccuracyBand
	});

	return {
		plan: snapshot.plan,
		clock,
		disciplines: snapshot.disciplines,
		topics,
		blocks: filtered,
		totalBlocksUnfiltered: allEnriched.length,
		agendaKpis: analytics.agendaKpis,
		dailyRows: analytics.dailyRows
	};
}

/**
 * Atualiza um bloco de estudo e executa os efeitos colaterais transacionais da planilha:
 * 1) Sincroniza automaticamente `notebook_entries` (substituindo Chave_Sync) quando há disciplina + tópico.
 * 2) Dispara `revision_items` automático quando acerto < 75%.
 * 3) Invalida cache KV.
 */
export async function updateStudyBlockAndSync(
	db: AppDatabase,
	userId: string,
	input: UpdateStudyBlockInput
) {
	const [existingBlock] = await db
		.select()
		.from(schema.studyBlocks)
		.where(eq(schema.studyBlocks.id, input.blockId))
		.limit(1);

	if (!existingBlock) {
		throw new Error('Bloco de estudo não encontrado.');
	}

	const plan = await assertPlanOwnership(db, userId, existingBlock.planId);
	const now = new Date();

	const nextCycleKind =
		input.cycleKind !== undefined ? input.cycleKind : existingBlock.cycleKind;
	const nextDisciplineId =
		!nextCycleKind
			? null
			: input.disciplineId !== undefined
				? input.disciplineId
				: existingBlock.disciplineId;
	const nextStudyType =
		!nextCycleKind
			? null
			: input.studyType !== undefined
				? input.studyType
				: existingBlock.studyType;
	const nextMinutes =
		input.minutesStudied !== undefined ? input.minutesStudied : existingBlock.minutesStudied;
	const nextQuestions =
		input.questionsResolved !== undefined
			? input.questionsResolved
			: existingBlock.questionsResolved;
	const nextCorrect =
		input.questionsCorrect !== undefined
			? input.questionsCorrect
			: existingBlock.questionsCorrect;
	const nextTopicId =
		!nextDisciplineId
			? null
			: input.editalTopicId !== undefined
				? input.editalTopicId
				: existingBlock.editalTopicId;
	const nextTopicFreeText =
		input.topicFreeText !== undefined
			? input.topicFreeText?.trim() || null
			: existingBlock.topicFreeText;
	const nextManualObs =
		input.manualObservation !== undefined
			? input.manualObservation?.trim() || null
			: existingBlock.manualObservation;

	const isCompleted = (nextMinutes ?? 0) >= existingBlock.plannedMinutes;

	await db
		.update(schema.studyBlocks)
		.set({
			cycleKind: nextCycleKind,
			disciplineId: nextDisciplineId,
			studyType: nextStudyType,
			minutesStudied: nextMinutes,
			pomodorosCompleted: nextMinutes ? Math.floor(nextMinutes / plan.pomodoroStudyMin) : 0,
			questionsResolved: nextQuestions,
			questionsCorrect: nextCorrect,
			editalTopicId: nextTopicId,
			topicFreeText: nextTopicFreeText,
			manualObservation: nextManualObs,
			completedAt: isCompleted ? (existingBlock.completedAt ?? now) : null,
			updatedAt: now
		})
		.where(eq(schema.studyBlocks.id, existingBlock.id));

	// Resolve texto do tópico para sincronizar Caderno
	let resolvedTopicText = nextTopicFreeText ?? '';
	if (nextTopicId) {
		const [topicRow] = await db
			.select({ label: schema.editalTopics.label })
			.from(schema.editalTopics)
			.where(eq(schema.editalTopics.id, nextTopicId))
			.limit(1);
		if (topicRow) resolvedTopicText = topicRow.label;
	}

	let syncedNotebookId: string | null = null;
	let notebookChanged = false;

	if (nextDisciplineId && resolvedTopicText) {
		const [existingEntry] = await db
			.select()
			.from(schema.notebookEntries)
			.where(eq(schema.notebookEntries.studyBlockId, existingBlock.id))
			.limit(1);

		if (existingEntry) {
			syncedNotebookId = existingEntry.id;
			if (
				existingEntry.disciplineId !== nextDisciplineId ||
				existingEntry.topicText !== resolvedTopicText ||
				existingEntry.studyType !== nextStudyType
			) {
				await db
					.update(schema.notebookEntries)
					.set({
						disciplineId: nextDisciplineId,
						editalTopicId: nextTopicId,
						topicText: resolvedTopicText,
						studyType: nextStudyType,
						updatedAt: now
					})
					.where(eq(schema.notebookEntries.id, existingEntry.id));
				notebookChanged = true;
			}
		} else {
			syncedNotebookId = ulid();
			await db.insert(schema.notebookEntries).values({
				id: syncedNotebookId,
				planId: plan.id,
				disciplineId: nextDisciplineId,
				studyBlockId: existingBlock.id,
				editalTopicId: nextTopicId,
				studyDate: existingBlock.date,
				topicText: resolvedTopicText,
				studyType: nextStudyType,
				leiSecaArticles: '',
				jurisprudencia: '',
				summaryNotes: '',
				doubtsAttention: '',
				reviewStatus: 'nao',
				sourceChannel: 'web',
				createdAt: now,
				updatedAt: now
			});
			notebookChanged = true;
		}
	}

	// Verifica gatilho automático < 75% de acerto -> Fila de Revisão
	const accuracy = computeBlockAccuracy(nextQuestions, nextCorrect);
	const autoObs = computeBlockAutoObservation(accuracy, plan.reviewThreshold);
	let revisionCreated = false;

	if (autoObs.needsRevision && nextDisciplineId) {
		const [existingRev] = await db
			.select({ id: schema.revisionItems.id })
			.from(schema.revisionItems)
			.where(eq(schema.revisionItems.sourceBlockId, existingBlock.id))
			.limit(1);

		if (!existingRev) {
			await db.insert(schema.revisionItems).values({
				id: ulid(),
				planId: plan.id,
				disciplineId: nextDisciplineId,
				sourceBlockId: existingBlock.id,
				notebookEntryId: syncedNotebookId,
				editalTopicId: nextTopicId,
				topicLabel: resolvedTopicText || 'Revisão de bateria < 75%',
				reason: 'low_accuracy',
				triggerAccuracy: accuracy,
				dueDate: addDaysIso(existingBlock.date, 1),
				stage: 1,
				status: 'pending',
				createdAt: now,
				updatedAt: now
			});
			revisionCreated = true;
		}
	}

	let disciplineSlug: string | null = null;
	if (nextDisciplineId) {
		const [disc] = await db
			.select({ slug: schema.planDisciplines.slug })
			.from(schema.planDisciplines)
			.where(eq(schema.planDisciplines.id, nextDisciplineId))
			.limit(1);
		disciplineSlug = disc?.slug ?? null;
	}

	await invalidatePlanCaches(plan.id);

	return {
		planId: plan.id,
		blockId: existingBlock.id,
		disciplineSlug,
		notebookEntryId: syncedNotebookId,
		notebookChanged,
		revisionCreated,
		accuracy,
		autoObservation: autoObs.message
	};
}

/**
 * Aloca automaticamente os blocos de um dia usando os Dois Ciclos Paralelos (Ciclo A 13h + Ciclo B 7h).
 */
export async function autoAllocateDayWithCycles(
	db: AppDatabase,
	userId: string,
	planId: string,
	date: string,
	onlyEmptyBlocks = true
) {
	await assertPlanOwnership(db, userId, planId);

	const [disciplines, cycles, allBlocks, editalTopics] = await Promise.all([
		db.select().from(schema.planDisciplines).where(eq(schema.planDisciplines.planId, planId)),
		db.select().from(schema.planCycles).where(eq(schema.planCycles.planId, planId)),
		db
			.select()
			.from(schema.studyBlocks)
			.where(eq(schema.studyBlocks.planId, planId))
			.orderBy(asc(schema.studyBlocks.date), asc(schema.studyBlocks.sortOrder)),
		db
			.select()
			.from(schema.editalTopics)
			.where(eq(schema.editalTopics.planId, planId))
			.orderBy(asc(schema.editalTopics.sortOrder))
	]);

	const cycleA = cycles.find((c) => c.code === 'A');
	const cycleB = cycles.find((c) => c.code === 'B');
	if (!cycleA || !cycleB) {
		throw new Error('Ciclos A e B não encontrados para este plano.');
	}

	const rawSlots = await db
		.select()
		.from(schema.planCycleSlots)
		.where(inArray(schema.planCycleSlots.cycleId, [cycleA.id, cycleB.id]))
		.orderBy(asc(schema.planCycleSlots.slotOrder));

	const discMap = new Map(disciplines.map((d) => [d.id, d]));
	const studiedTopicIds = new Set(
		allBlocks.map((b) => b.editalTopicId).filter((id): id is string => Boolean(id))
	);
	const pickNextTopicId = (disciplineId: string): string | null => {
		const candidate = editalTopics.find(
			(t) =>
				t.disciplineId === disciplineId &&
				!studiedTopicIds.has(t.id) &&
				!t.theoryCompleted &&
				!t.questionsCompleted
		);
		if (candidate) {
			studiedTopicIds.add(candidate.id);
			return candidate.id;
		}
		return null;
	};

	const toCandidate = (s: typeof schema.planCycleSlots.$inferSelect): CycleSlotCandidate => ({
		id: s.id,
		slotOrder: s.slotOrder,
		disciplineId: s.disciplineId,
		disciplineName: discMap.get(s.disciplineId)?.name ?? '',
		durationMinutes: s.durationMinutes,
		suggestedFocus: s.suggestedFocus
	});

	const slotsA = rawSlots.filter((s) => s.cycleId === cycleA.id).map(toCandidate);
	const slotsB = rawSlots.filter((s) => s.cycleId === cycleB.id).map(toCandidate);

	let ndMinutes = 0;
	let compMinutes = 0;
	for (const b of allBlocks) {
		if (!b.disciplineId) continue;
		const grp = discMap.get(b.disciplineId)?.group;
		const mins = b.minutesStudied ?? b.plannedMinutes;
		if (grp === 'nucleo_duro') ndMinutes += mins;
		if (grp === 'complementares') compMinutes += mins;
	}

	let cursorA = cycleA.currentSlotOrder;
	let loopsA = cycleA.completedLoops;
	let cursorB = cycleB.currentSlotOrder;
	let loopsB = cycleB.completedLoops;

	const dayBlocks = allBlocks.filter((b) => b.date === date);
	let allocatedCount = 0;
	const now = new Date();

	for (const block of dayBlocks) {
		if (onlyEmptyBlocks && block.disciplineId) continue;

		const rec = recommendNextCycleSlot({
			plannedBlockMinutes: block.plannedMinutes,
			nucleoDuroStudiedMinutes: ndMinutes,
			complementaresStudiedMinutes: compMinutes,
			cycleA: { currentSlotOrder: cursorA, slots: slotsA },
			cycleB: { currentSlotOrder: cursorB, slots: slotsB }
		});
		if (!rec) continue;

		const suggestedTopicId =
			!block.editalTopicId && !block.topicFreeText ? pickNextTopicId(rec.disciplineId) : block.editalTopicId;

		await db
			.update(schema.studyBlocks)
			.set({
				cycleKind: rec.cycleKind,
				disciplineId: rec.disciplineId,
				studyType: rec.studyType,
				editalTopicId: suggestedTopicId,
				updatedAt: now
			})
			.where(eq(schema.studyBlocks.id, block.id));

		if (rec.cycleCode === 'A') {
			ndMinutes += block.plannedMinutes;
			cursorA = rec.nextSlotOrderAfterCompletion;
			if (rec.completedLoopOnFinish) loopsA += 1;
		} else {
			compMinutes += block.plannedMinutes;
			cursorB = rec.nextSlotOrderAfterCompletion;
			if (rec.completedLoopOnFinish) loopsB += 1;
		}
		allocatedCount += 1;
	}

	await Promise.all([
		db
			.update(schema.planCycles)
			.set({ currentSlotOrder: cursorA, completedLoops: loopsA, updatedAt: now })
			.where(eq(schema.planCycles.id, cycleA.id)),
		db
			.update(schema.planCycles)
			.set({ currentSlotOrder: cursorB, completedLoops: loopsB, updatedAt: now })
			.where(eq(schema.planCycles.id, cycleB.id)),
		invalidatePlanCaches(planId)
	]);

	return { allocatedCount, cursorA, cursorB };
}

export async function createExtraStudyBlock(
	db: AppDatabase,
	userId: string,
	input: v.InferOutput<typeof CreateExtraBlockSchema>
) {
	await assertPlanOwnership(db, userId, input.planId);

	const [day] = await db
		.select()
		.from(schema.studyDays)
		.where(and(eq(schema.studyDays.planId, input.planId), eq(schema.studyDays.date, input.date)))
		.limit(1);

	if (!day) {
		throw new Error('Data fora do cronograma deste plano.');
	}

	const existingBlocks = await db
		.select({ sortOrder: schema.studyBlocks.sortOrder })
		.from(schema.studyBlocks)
		.where(and(eq(schema.studyBlocks.planId, input.planId), eq(schema.studyBlocks.date, input.date)));

	const maxOrder = existingBlocks.reduce((m, b) => Math.max(m, b.sortOrder), 0);
	const id = ulid();

	await db.insert(schema.studyBlocks).values({
		id,
		planId: input.planId,
		studyDayId: day.id,
		date: input.date,
		sortOrder: maxOrder + 1,
		title: `${input.title} (${input.plannedMinutes} min)`,
		plannedMinutes: input.plannedMinutes,
		startTime: input.startTime,
		endTime: input.endTime,
		isExtraBlock: true
	});

	await invalidatePlanCaches(input.planId);
	return { id };
}

export async function updateStudyDayConfig(
	db: AppDatabase,
	userId: string,
	input: v.InferOutput<typeof UpdateStudyDaySchema>
) {
	const [day] = await db
		.select()
		.from(schema.studyDays)
		.where(eq(schema.studyDays.id, input.dayId))
		.limit(1);

	if (!day) throw new Error('Dia do cronograma não encontrado.');
	const plan = await assertPlanOwnership(db, userId, day.planId);

	const netTargetMinutes = computeNetTargetMinutes(
		input.grossTargetMinutes,
		plan.pomodoroStudyMin,
		plan.pomodoroBreakMin
	);

	await db
		.update(schema.studyDays)
		.set({
			kind: input.kind,
			label: input.label,
			grossTargetMinutes: input.grossTargetMinutes,
			netTargetMinutes,
			dailyNotes: input.dailyNotes ?? null,
			updatedAt: new Date()
		})
		.where(eq(schema.studyDays.id, day.id));

	await invalidatePlanCaches(plan.id);
	return { dayId: day.id, netTargetMinutes };
}

export async function getNotebooksWorkspace(
	db: AppDatabase,
	userId: string,
	planId: string,
	disciplineSlug?: string
) {
	const plan = await assertPlanOwnership(db, userId, planId);
	const disciplines = await db
		.select()
		.from(schema.planDisciplines)
		.where(eq(schema.planDisciplines.planId, planId))
		.orderBy(asc(schema.planDisciplines.sortOrder));

	const activeDiscipline =
		(disciplineSlug ? disciplines.find((d) => d.slug === disciplineSlug) : undefined) ??
		disciplines[0];

	const [allEntries, topics] = await Promise.all([
		db
			.select()
			.from(schema.notebookEntries)
			.where(eq(schema.notebookEntries.planId, planId))
			.orderBy(desc(schema.notebookEntries.studyDate), desc(schema.notebookEntries.updatedAt)),
		activeDiscipline
			? db
					.select()
					.from(schema.editalTopics)
					.where(eq(schema.editalTopics.disciplineId, activeDiscipline.id))
					.orderBy(asc(schema.editalTopics.sortOrder))
			: Promise.resolve([])
	]);

	const entryIds = allEntries
		.filter((e) => !activeDiscipline || e.disciplineId === activeDiscipline.id)
		.map((e) => e.id);

	const attachments =
		entryIds.length > 0
			? await db
					.select()
					.from(schema.notebookAttachments)
					.where(inArray(schema.notebookAttachments.notebookEntryId, entryIds))
			: [];

	const attByEntry = new Map<string, (typeof schema.notebookAttachments.$inferSelect)[]>();
	for (const att of attachments) {
		const arr = attByEntry.get(att.notebookEntryId) ?? [];
		arr.push(att);
		attByEntry.set(att.notebookEntryId, arr);
	}

	const countByDisc = new Map<string, { total: number; inReview: number }>();
	for (const e of allEntries) {
		const c = countByDisc.get(e.disciplineId) ?? { total: 0, inReview: 0 };
		c.total += 1;
		if (e.reviewStatus === 'em_revisao') c.inReview += 1;
		countByDisc.set(e.disciplineId, c);
	}

	return {
		plan,
		disciplines: disciplines.map((d) => ({
			...d,
			notesCount: countByDisc.get(d.id)?.total ?? 0,
			inReviewCount: countByDisc.get(d.id)?.inReview ?? 0
		})),
		activeDiscipline,
		topics,
		entries: allEntries
			.filter((e) => !activeDiscipline || e.disciplineId === activeDiscipline.id)
			.map((e) => ({
				...e,
				attachments: attByEntry.get(e.id) ?? []
			}))
	};
}

export async function upsertNotebookEntry(
	db: AppDatabase,
	userId: string,
	input: UpsertNotebookEntryInput
) {
	const plan = await assertPlanOwnership(db, userId, input.planId);
	const now = new Date();

	const combinedContent = [
		input.topicText,
		input.leiSecaArticles,
		input.jurisprudencia,
		input.summaryNotes,
		input.doubtsAttention
	].join('\n');
	const contentHash = await sha256Hex(combinedContent);

	let entryId = input.entryId;
	let shouldReindex = true;

	if (entryId) {
		const [existing] = await db
			.select()
			.from(schema.notebookEntries)
			.where(
				and(
					eq(schema.notebookEntries.id, entryId),
					eq(schema.notebookEntries.planId, plan.id)
				)
			)
			.limit(1);

		if (!existing) throw new Error('Anotação do caderno não encontrada.');
		shouldReindex = existing.contentHash !== contentHash;

		await db
			.update(schema.notebookEntries)
			.set({
				disciplineId: input.disciplineId,
				editalTopicId: input.editalTopicId ?? null,
				studyDate: input.studyDate,
				topicText: input.topicText,
				studyType: input.studyType ?? null,
				leiSecaArticles: input.leiSecaArticles ?? '',
				jurisprudencia: input.jurisprudencia ?? '',
				summaryNotes: input.summaryNotes ?? '',
				doubtsAttention: input.doubtsAttention ?? '',
				reviewStatus: input.reviewStatus ?? 'nao',
				contentHash,
				updatedAt: now
			})
			.where(eq(schema.notebookEntries.id, entryId));
	} else {
		entryId = ulid();
		await db.insert(schema.notebookEntries).values({
			id: entryId,
			planId: plan.id,
			disciplineId: input.disciplineId,
			studyBlockId: input.studyBlockId ?? null,
			editalTopicId: input.editalTopicId ?? null,
			studyDate: input.studyDate,
			topicText: input.topicText,
			studyType: input.studyType ?? null,
			leiSecaArticles: input.leiSecaArticles ?? '',
			jurisprudencia: input.jurisprudencia ?? '',
			summaryNotes: input.summaryNotes ?? '',
			doubtsAttention: input.doubtsAttention ?? '',
			reviewStatus: input.reviewStatus ?? 'nao',
			contentHash,
			sourceChannel: 'web',
			createdAt: now,
			updatedAt: now
		});
	}

	// Se o aluno marcou "Em revisão", garante item ativo na fila de revisões!
	if (input.reviewStatus === 'em_revisao') {
		const [existingRev] = await db
			.select({ id: schema.revisionItems.id })
			.from(schema.revisionItems)
			.where(
				and(
					eq(schema.revisionItems.notebookEntryId, entryId),
					eq(schema.revisionItems.status, 'pending')
				)
			)
			.limit(1);

		if (!existingRev) {
			const clock = getLocalClock(now, plan.timezone);
			await db.insert(schema.revisionItems).values({
				id: ulid(),
				planId: plan.id,
				disciplineId: input.disciplineId,
				notebookEntryId: entryId,
				editalTopicId: input.editalTopicId ?? null,
				topicLabel: input.topicText,
				reason: 'manual_flag',
				dueDate: clock.todayIso,
				stage: 1,
				status: 'pending',
				createdAt: now,
				updatedAt: now
			});
		}
	}

	return { entryId, planId: plan.id, shouldReindex };
}

/**
 * Busca híbrida nos 12 cadernos: combina busca semântica Cloudflare Vectorize (@cf/baai/bge-m3)
 * com busca textual SQL no D1 para funcionar tanto na Edge quanto em dev offline.
 */
export async function searchNotebooksHybrid(
	db: AppDatabase,
	userId: string,
	params: { planId: string; query: string; disciplineSlug?: string; topK?: number }
) {
	await assertPlanOwnership(db, userId, params.planId);
	const topK = params.topK ?? 8;

	const disciplines = await db
		.select()
		.from(schema.planDisciplines)
		.where(eq(schema.planDisciplines.planId, params.planId));
	const discMap = new Map(disciplines.map((d) => [d.id, d]));
	const filterDisc = params.disciplineSlug
		? disciplines.find((d) => d.slug === params.disciplineSlug)
		: undefined;

	const vectorScores = new Map<string, number>();
	let usedVectorize = false;

	try {
		const embRes = (await env.AI.run('@cf/baai/bge-m3', {
			text: [params.query]
		})) as { data?: number[][] };

		const vec = embRes?.data?.[0];
		if (vec && vec.length > 0) {
			const matches = await env.NOTES_VECTORIZE.query(vec, {
				topK,
				filter: { planId: params.planId }
			});
			for (const m of matches.matches ?? []) {
				vectorScores.set(m.id, m.score);
			}
			usedVectorize = vectorScores.size > 0;
		}
	} catch {
		// Modo local offline: utiliza fallback lexical SQL no D1
	}

	const pattern = `%${params.query.trim()}%`;
	const lexicalRows = await db
		.select()
		.from(schema.notebookEntries)
		.where(
			and(
				eq(schema.notebookEntries.planId, params.planId),
				filterDisc ? eq(schema.notebookEntries.disciplineId, filterDisc.id) : undefined,
				or(
					like(schema.notebookEntries.topicText, pattern),
					like(schema.notebookEntries.leiSecaArticles, pattern),
					like(schema.notebookEntries.jurisprudencia, pattern),
					like(schema.notebookEntries.summaryNotes, pattern),
					like(schema.notebookEntries.doubtsAttention, pattern)
				)
			)
		)
		.limit(topK);

	const mergedMap = new Map<string, typeof schema.notebookEntries.$inferSelect>();
	for (const r of lexicalRows) mergedMap.set(r.id, r);

	const missingVectorIds = [...vectorScores.keys()].filter((id) => !mergedMap.has(id));
	if (missingVectorIds.length > 0) {
		const vecRows = await db
			.select()
			.from(schema.notebookEntries)
			.where(
				and(
					eq(schema.notebookEntries.planId, params.planId),
					inArray(schema.notebookEntries.id, missingVectorIds)
				)
			);
		for (const r of vecRows) {
			if (!filterDisc || r.disciplineId === filterDisc.id) {
				mergedMap.set(r.id, r);
			}
		}
	}

	const results = [...mergedMap.values()]
		.map((entry) => ({
			...entry,
			discipline: discMap.get(entry.disciplineId) ?? null,
			score: vectorScores.get(entry.id) ?? 0.75
		}))
		.sort((a, b) => b.score - a.score)
		.slice(0, topK);

	return { results, mode: usedVectorize ? 'hybrid_vectorize' : 'd1_lexical' };
}

export async function getRevisionsWorkspace(db: AppDatabase, userId: string, planId: string) {
	const plan = await assertPlanOwnership(db, userId, planId);
	const clock = getLocalClock(new Date(), plan.timezone);

	const [disciplines, items] = await Promise.all([
		db
			.select()
			.from(schema.planDisciplines)
			.where(eq(schema.planDisciplines.planId, planId))
			.orderBy(asc(schema.planDisciplines.sortOrder)),
		db
			.select()
			.from(schema.revisionItems)
			.where(eq(schema.revisionItems.planId, planId))
			.orderBy(asc(schema.revisionItems.dueDate), desc(schema.revisionItems.createdAt))
	]);

	const discMap = new Map(disciplines.map((d) => [d.id, d]));

	return {
		plan,
		clock,
		disciplines,
		pendingItems: items
			.filter((i) => i.status === 'pending')
			.map((i) => ({
				...i,
				discipline: discMap.get(i.disciplineId) ?? null,
				isOverdueOrToday: i.dueDate <= clock.todayIso
			})),
		completedItems: items
			.filter((i) => i.status !== 'pending')
			.slice(0, 20)
			.map((i) => ({
				...i,
				discipline: discMap.get(i.disciplineId) ?? null
			}))
	};
}

export async function completeOrAdvanceRevision(
	db: AppDatabase,
	userId: string,
	input: v.InferOutput<typeof CompleteRevisionItemSchema>
) {
	const [rev] = await db
		.select()
		.from(schema.revisionItems)
		.where(eq(schema.revisionItems.id, input.revisionId))
		.limit(1);

	if (!rev) throw new Error('Item de revisão não encontrado.');
	const plan = await assertPlanOwnership(db, userId, rev.planId);
	const now = new Date();
	const clock = getLocalClock(now, plan.timezone);

	if (input.action === 'dismiss') {
		await db
			.update(schema.revisionItems)
			.set({ status: 'dismissed', updatedAt: now })
			.where(eq(schema.revisionItems.id, rev.id));
		return { status: 'dismissed' as const };
	}

	// Marca estágio atual como concluído e agenda próximo estágio espaçado (1 -> +7d -> +21d)
	await db
		.update(schema.revisionItems)
		.set({ status: 'completed', completedAt: now, updatedAt: now })
		.where(eq(schema.revisionItems.id, rev.id));

	if (rev.notebookEntryId && rev.stage >= 3) {
		await db
			.update(schema.notebookEntries)
			.set({ reviewStatus: 'sim', updatedAt: now })
			.where(eq(schema.notebookEntries.id, rev.notebookEntryId));
	}

	if (rev.stage < 3) {
		const nextIntervalDays = rev.stage === 1 ? 7 : 21;
		await db.insert(schema.revisionItems).values({
			id: ulid(),
			planId: rev.planId,
			disciplineId: rev.disciplineId,
			sourceBlockId: rev.sourceBlockId,
			notebookEntryId: rev.notebookEntryId,
			editalTopicId: rev.editalTopicId,
			topicLabel: rev.topicLabel,
			reason: 'spaced_repetition',
			triggerAccuracy: rev.triggerAccuracy,
			dueDate: addDaysIso(clock.todayIso, nextIntervalDays),
			stage: rev.stage + 1,
			status: 'pending',
			createdAt: now,
			updatedAt: now
		});
	}

	return { status: 'completed' as const, nextStage: rev.stage < 3 ? rev.stage + 1 : null };
}

export async function getPlanSettingsAndEditalData(
	db: AppDatabase,
	userId: string,
	planId: string
) {
	const [userRow] = await db
		.select()
		.from(schema.user)
		.where(eq(schema.user.id, userId))
		.limit(1);

	const snapshot = await getPlanRawSnapshot(db, userId, planId);
	const clock = getLocalClock(new Date(), snapshot.plan.timezone);

	const [topics, cycles, holidays, jobs] = await Promise.all([
		db
			.select()
			.from(schema.editalTopics)
			.where(eq(schema.editalTopics.planId, planId))
			.orderBy(asc(schema.editalTopics.sortOrder)),
		db.select().from(schema.planCycles).where(eq(schema.planCycles.planId, planId)),
		db
			.select()
			.from(schema.planHolidays)
			.where(eq(schema.planHolidays.planId, planId))
			.orderBy(asc(schema.planHolidays.date)),
		db
			.select()
			.from(schema.importExportJobs)
			.where(eq(schema.importExportJobs.userId, userId))
			.orderBy(desc(schema.importExportJobs.createdAt))
			.limit(15)
	]);

	const cycleIds = cycles.map((c) => c.id);
	const slots =
		cycleIds.length > 0
			? await db
					.select()
					.from(schema.planCycleSlots)
					.where(inArray(schema.planCycleSlots.cycleId, cycleIds))
					.orderBy(asc(schema.planCycleSlots.slotOrder))
			: [];

	const analytics = computeFullPlanAnalytics({
		disciplines: snapshot.disciplines,
		days: snapshot.days,
		blocks: snapshot.blocks,
		clock,
		reviewThreshold: snapshot.plan.reviewThreshold,
		goodBand: snapshot.plan.goodAccuracyBand,
		warningBand: snapshot.plan.warnAccuracyBand
	});

	// Estatísticas de questões por tópico do edital
	const topicPerf = new Map<string, { blocks: number; questions: number; correct: number }>();
	for (const b of snapshot.blocks) {
		if (!b.editalTopicId) continue;
		const p = topicPerf.get(b.editalTopicId) ?? { blocks: 0, questions: 0, correct: 0 };
		p.blocks += 1;
		p.questions += b.questionsResolved ?? 0;
		p.correct += b.questionsCorrect ?? 0;
		topicPerf.set(b.editalTopicId, p);
	}

	const discMap = new Map(snapshot.disciplines.map((d) => [d.id, d]));

	return {
		plan: snapshot.plan,
		userTokens: {
			calendarFeedToken: userRow?.calendarFeedToken ?? null,
			inboundNotebookToken: userRow?.inboundNotebookToken ?? null
		},
		disciplineRows: analytics.disciplineRows,
		plannedNetHours: analytics.plannedNetHours,
		topics: topics.map((t) => {
			const perf = topicPerf.get(t.id) ?? { blocks: 0, questions: 0, correct: 0 };
			return {
				...t,
				blocksStudied: perf.blocks,
				questionsResolved: perf.questions,
				questionsCorrect: perf.correct,
				accuracy: perf.questions > 0 ? perf.correct / perf.questions : null
			};
		}),
		cycles: cycles.map((c) => ({
			...c,
			slots: slots
				.filter((s) => s.cycleId === c.id)
				.map((s) => ({
					...s,
					discipline: discMap.get(s.disciplineId) ?? null
				}))
		})),
		holidays,
		jobs
	};
}

export async function toggleEditalTopicField(
	db: AppDatabase,
	userId: string,
	input: v.InferOutput<typeof ToggleEditalTopicSchema>
) {
	const [topic] = await db
		.select()
		.from(schema.editalTopics)
		.where(eq(schema.editalTopics.id, input.topicId))
		.limit(1);

	if (!topic) throw new Error('Tópico do edital não encontrado.');
	await assertPlanOwnership(db, userId, topic.planId);

	await db
		.update(schema.editalTopics)
		.set({
			[input.field]: input.value,
			updatedAt: new Date()
		})
		.where(eq(schema.editalTopics.id, topic.id));

	return { topicId: topic.id, field: input.field, value: input.value };
}

export async function updateDisciplineWeightAndCycleHours(
	db: AppDatabase,
	userId: string,
	input: v.InferOutput<typeof UpdateDisciplineWeightSchema>
) {
	const [disc] = await db
		.select()
		.from(schema.planDisciplines)
		.where(eq(schema.planDisciplines.id, input.disciplineId))
		.limit(1);

	if (!disc) throw new Error('Disciplina não encontrada.');
	await assertPlanOwnership(db, userId, disc.planId);

	await db
		.update(schema.planDisciplines)
		.set({
			examQuestions: input.examQuestions,
			hoursPerCycle: input.hoursPerCycle,
			updatedAt: new Date()
		})
		.where(eq(schema.planDisciplines.id, disc.id));

	await invalidatePlanCaches(disc.planId);
	return { disciplineId: disc.id };
}

export async function createNewPlanFromPcpeTemplate(
	db: AppDatabase,
	userId: string,
	input: v.InferOutput<typeof CreatePlanFromTemplateSchema>
) {
	return await clonePcpeSeedPlan(db as unknown as Parameters<typeof clonePcpeSeedPlan>[0], {
		userId,
		planName: input.name,
		startDate: input.startDate,
		timezone: input.timezone,
		includeExampleSessions: input.includeExampleSessions,
		setAsActiveForUser: true
	});
}

export async function deleteExtraStudyBlock(
	db: AppDatabase,
	userId: string,
	blockId: string
) {
	const [block] = await db
		.select()
		.from(schema.studyBlocks)
		.where(eq(schema.studyBlocks.id, blockId))
		.limit(1);

	if (!block) throw new Error('Bloco não encontrado.');
	await assertPlanOwnership(db, userId, block.planId);
	if (!block.isExtraBlock) {
		throw new Error('Apenas blocos extras podem ser excluídos. Limpe os campos de um bloco padrão.');
	}

	await db.delete(schema.studyBlocks).where(eq(schema.studyBlocks.id, blockId));
	await invalidatePlanCaches(block.planId);
	return { deleted: true, planId: block.planId };
}

export async function deleteNotebookEntry(
	db: AppDatabase,
	userId: string,
	entryId: string
) {
	const [entry] = await db
		.select()
		.from(schema.notebookEntries)
		.where(eq(schema.notebookEntries.id, entryId))
		.limit(1);

	if (!entry) throw new Error('Anotação não encontrada.');
	await assertPlanOwnership(db, userId, entry.planId);

	const attachments = await db
		.select({ id: schema.notebookAttachments.id, r2Key: schema.notebookAttachments.r2Key })
		.from(schema.notebookAttachments)
		.where(eq(schema.notebookAttachments.notebookEntryId, entryId));

	await db.delete(schema.notebookAttachments).where(eq(schema.notebookAttachments.notebookEntryId, entryId));
	await db.delete(schema.notebookEntries).where(eq(schema.notebookEntries.id, entryId));

	return {
		deleted: true,
		entryId,
		planId: entry.planId,
		r2Keys: attachments.map((a) => a.r2Key)
	};
}

export async function deleteNotebookAttachment(
	db: AppDatabase,
	userId: string,
	attachmentId: string
) {
	const [att] = await db
		.select()
		.from(schema.notebookAttachments)
		.where(eq(schema.notebookAttachments.id, attachmentId))
		.limit(1);

	if (!att) throw new Error('Anexo não encontrado.');

	const [entry] = await db
		.select({ planId: schema.notebookEntries.planId })
		.from(schema.notebookEntries)
		.where(eq(schema.notebookEntries.id, att.notebookEntryId))
		.limit(1);

	if (!entry) throw new Error('Caderno do anexo não encontrado.');
	await assertPlanOwnership(db, userId, entry.planId);

	await db.delete(schema.notebookAttachments).where(eq(schema.notebookAttachments.id, attachmentId));
	return { deleted: true, r2Key: att.r2Key };
}

export async function updatePlanSettings(
	db: AppDatabase,
	userId: string,
	input: v.InferOutput<typeof UpdatePlanSettingsSchema>
) {
	await assertPlanOwnership(db, userId, input.planId);
	const now = new Date();

	await db
		.update(schema.studyPlans)
		.set({
			pomodoroStudyMin: input.pomodoroStudyMin,
			pomodoroBreakMin: input.pomodoroBreakMin,
			reviewThreshold: input.reviewThreshold,
			timezone: input.timezone,
			updatedAt: now
		})
		.where(eq(schema.studyPlans.id, input.planId));

	// Recalcula netTargetMinutes de todos os dias do plano para manter 100% de consistência matemática
	const days = await db
		.select()
		.from(schema.studyDays)
		.where(eq(schema.studyDays.planId, input.planId));

	const statements = days.map((d) =>
		db
			.update(schema.studyDays)
			.set({
				netTargetMinutes: computeNetTargetMinutes(
					d.grossTargetMinutes,
					input.pomodoroStudyMin,
					input.pomodoroBreakMin
				),
				updatedAt: now
			})
			.where(eq(schema.studyDays.id, d.id))
	);

	// Executa em lotes para respeitar limites do D1
	for (let i = 0; i < statements.length; i += 25) {
		const slice = statements.slice(i, i + 25);
		if (slice.length > 0) {
			await db.batch(slice as [typeof slice[0], ...typeof slice]);
		}
	}

	await invalidatePlanCaches(input.planId);
	return { ok: true };
}

export async function updateCycleSlot(
	db: AppDatabase,
	userId: string,
	input: v.InferOutput<typeof UpdateCycleSlotSchema>
) {
	const [slot] = await db
		.select()
		.from(schema.planCycleSlots)
		.where(eq(schema.planCycleSlots.id, input.slotId))
		.limit(1);

	if (!slot) throw new Error('Slot do ciclo não encontrado.');

	const [cycle] = await db
		.select()
		.from(schema.planCycles)
		.where(eq(schema.planCycles.id, slot.cycleId))
		.limit(1);

	if (!cycle) throw new Error('Ciclo não encontrado.');
	await assertPlanOwnership(db, userId, cycle.planId);

	await db
		.update(schema.planCycleSlots)
		.set({
			durationMinutes: input.durationMinutes,
			suggestedFocus: input.suggestedFocus
		})
		.where(eq(schema.planCycleSlots.id, slot.id));

	await invalidatePlanCaches(cycle.planId);
	return { ok: true, slotId: slot.id };
}

export async function resetCycleCursor(
	db: AppDatabase,
	userId: string,
	input: v.InferOutput<typeof ResetCycleCursorSchema>
) {
	const [cycle] = await db
		.select()
		.from(schema.planCycles)
		.where(eq(schema.planCycles.id, input.cycleId))
		.limit(1);

	if (!cycle) throw new Error('Ciclo não encontrado.');
	await assertPlanOwnership(db, userId, cycle.planId);

	await db
		.update(schema.planCycles)
		.set({
			currentSlotOrder: input.currentSlotOrder,
			updatedAt: new Date()
		})
		.where(eq(schema.planCycles.id, cycle.id));

	await invalidatePlanCaches(cycle.planId);
	return { ok: true, cycleId: cycle.id, currentSlotOrder: input.currentSlotOrder };
}

export async function appendDrillMistakesToNotebook(
	db: AppDatabase,
	userId: string,
	input: v.InferOutput<typeof AppendDrillMistakesSchema>
) {
	const plan = await assertPlanOwnership(db, userId, input.planId);
	const clock = getLocalClock(new Date(), plan.timezone);

	const [disc] = await db
		.select()
		.from(schema.planDisciplines)
		.where(
			and(
				eq(schema.planDisciplines.planId, input.planId),
				eq(schema.planDisciplines.slug, input.disciplineSlug)
			)
		)
		.limit(1);

	if (!disc) throw new Error('Disciplina não encontrada.');

	const existing = await db
		.select()
		.from(schema.notebookEntries)
		.where(
			and(
				eq(schema.notebookEntries.planId, input.planId),
				eq(schema.notebookEntries.disciplineId, disc.id),
				eq(schema.notebookEntries.topicText, input.topicLabel)
			)
		)
		.limit(1);

	if (existing[0]) {
		const merged = existing[0].doubtsAttention
			? `${existing[0].doubtsAttention}\n\n${input.notesText}`
			: input.notesText;
		await db
			.update(schema.notebookEntries)
			.set({
				doubtsAttention: merged.slice(0, 10000),
				reviewStatus: 'em_revisao',
				updatedAt: new Date()
			})
			.where(eq(schema.notebookEntries.id, existing[0].id));
		return { entryId: existing[0].id, planId: input.planId, disciplineSlug: disc.slug, created: false };
	}

	const newId = ulid();
	await db.insert(schema.notebookEntries).values({
		id: newId,
		planId: input.planId,
		disciplineId: disc.id,
		studyDate: clock.todayIso,
		topicText: input.topicLabel,
		studyType: 'revisao',
		doubtsAttention: input.notesText.slice(0, 10000),
		reviewStatus: 'em_revisao',
		sourceChannel: 'web'
	});

	return { entryId: newId, planId: input.planId, disciplineSlug: disc.slug, created: true };
}

