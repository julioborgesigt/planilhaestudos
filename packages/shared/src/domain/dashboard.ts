import type { AccuracyBand, AgendaBlockStatus, StudyDayStatus } from '../types/index.ts';
import {
	type ComputedDisciplineRow,
	type DisciplineAccumulatedStats,
	type DisciplineDefinitionInput,
	computeDisciplineRows
} from './cycles.ts';
import {
	computeBlockAccuracy,
	computeBlockAutoObservation,
	computeCountedStudiedMinutes
} from './pomodoro.ts';
import {
	classifyAccuracyBand,
	computeBlockAgendaStatus,
	computeStudyDayStatus
} from './status.ts';
import type { LocalClock } from './time.ts';

export interface DayScheduleInput {
	id?: string;
	dayNumber: number;
	date: string;
	weekdayName: string;
	kind: 'weekday' | 'saturday' | 'sunday' | 'holiday';
	label: string;
	grossTargetMinutes: number;
	netTargetMinutes: number;
}

export interface StudyBlockCalcInput {
	id?: string;
	date: string;
	startTime: string;
	endTime: string;
	plannedMinutes: number;
	disciplineId?: string | null;
	disciplineSlug?: string | null;
	minutesStudied?: number | null;
	questionsResolved?: number | null;
	questionsCorrect?: number | null;
}

export interface ComputedDayScheduleRow extends DayScheduleInput {
	grossTargetHours: number;
	netTargetHours: number;
	realizedNetHours: number; // Coluna G
	balanceNetHours: number; // Coluna H = G - F
	questionsResolved: number; // Coluna I
	questionsCorrect: number; // Coluna J
	accuracy: number | null;
	status: StudyDayStatus; // Coluna K
	unassignedMinutesCount: number;
}

export interface AgendaSummaryKpis {
	totalBlocks: number; // Agenda!A6
	completedBlocks: number; // Agenda!C6
	partialBlocks: number; // Agenda!E6
	runningBlocks: number; // Agenda!F6
	overdueBlocks: number;
	scheduledBlocks: number;
	complianceRatio: number; // Agenda!G6 = Concluídos / Total
}

export interface DashboardSummary {
	preparationDays: number; // Dashboard!B6 (84)
	plannedGrossHours: number; // Cronograma!E89 (704)
	plannedNetHours: number; // Dashboard!D6 (528)
	studiedNetHours: number; // Dashboard!F6
	completionRatio: number; // Dashboard!H6
	questionsResolved: number; // Dashboard!J6
	questionsCorrect: number; // Dashboard!I23
	overallAccuracy: number; // Dashboard!L6 (IFERROR(..., 0))
	overallAccuracyBand: AccuracyBand;
	totalExamQuestions: number; // Dashboard!C23 (100)
	totalCycleHours: number; // Dashboard!E23 (20)
	unassignedMinutesTotal: number;
	lowAccuracyBlocksCount: number;
	disciplineRows: ComputedDisciplineRow[];
	dailyRows: ComputedDayScheduleRow[];
	agendaKpis: AgendaSummaryKpis;
}

export function computeFullPlanAnalytics(params: {
	disciplines: readonly DisciplineDefinitionInput[];
	days: readonly DayScheduleInput[];
	blocks: readonly StudyBlockCalcInput[];
	clock: LocalClock;
	reviewThreshold?: number;
	goodBand?: number;
	warningBand?: number;
}): DashboardSummary {
	const reviewThreshold = params.reviewThreshold ?? 0.75;
	const goodBand = params.goodBand ?? 0.8;
	const warningBand = params.warningBand ?? 0.65;

	// Agregadores por data e por disciplina
	const dayAgg = new Map<
		string,
		{
			countedMinutes: number;
			unassignedMinutes: number;
			questions: number;
			correct: number;
		}
	>();
	const discAgg = new Map<string, DisciplineAccumulatedStats>();

	const agendaCounts: Record<AgendaBlockStatus, number> = {
		concluido: 0,
		parcial: 0,
		em_execucao: 0,
		pendente_atrasado: 0,
		agendado: 0
	};

	let totalCountedMinutes = 0;
	let unassignedMinutesTotal = 0;
	let totalQuestions = 0;
	let totalCorrect = 0;
	let lowAccuracyBlocksCount = 0;

	for (const block of params.blocks) {
		const { countedMinutes, unassignedMinutesWarning } = computeCountedStudiedMinutes(block);
		const rawMinutes = block.minutesStudied ?? 0;
		const q = block.questionsResolved ?? 0;
		const c = block.questionsCorrect ?? 0;

		totalCountedMinutes += countedMinutes;
		if (unassignedMinutesWarning) {
			unassignedMinutesTotal += rawMinutes;
		}
		totalQuestions += q;
		totalCorrect += c;

		const acc = computeBlockAccuracy(q, c);
		const obs = computeBlockAutoObservation(acc, reviewThreshold);
		if (obs.needsRevision) {
			lowAccuracyBlocksCount += 1;
		}

		// Por dia
		const dPrev = dayAgg.get(block.date) ?? {
			countedMinutes: 0,
			unassignedMinutes: 0,
			questions: 0,
			correct: 0
		};
		dPrev.countedMinutes += countedMinutes;
		if (unassignedMinutesWarning) dPrev.unassignedMinutes += rawMinutes;
		dPrev.questions += q;
		dPrev.correct += c;
		dayAgg.set(block.date, dPrev);

		// Por disciplina (minutos e questões vinculados à disciplina)
		const discKey = block.disciplineId ?? block.disciplineSlug;
		if (discKey) {
			const prev = discAgg.get(discKey) ?? {
				studiedMinutesCounted: 0,
				questionsResolved: 0,
				questionsCorrect: 0
			};
			prev.studiedMinutesCounted += countedMinutes;
			prev.questionsResolved += q;
			prev.questionsCorrect += c;
			discAgg.set(discKey, prev);
		}

		// Status Agenda
		const st = computeBlockAgendaStatus(
			{
				date: block.date,
				startTime: block.startTime,
				endTime: block.endTime,
				plannedMinutes: block.plannedMinutes,
				minutesStudied: block.minutesStudied
			},
			params.clock
		);
		agendaCounts[st] += 1;
	}

	let plannedGrossMinutes = 0;
	let plannedNetMinutes = 0;

	const dailyRows: ComputedDayScheduleRow[] = [...params.days]
		.sort((a, b) => a.dayNumber - b.dayNumber)
		.map((day) => {
			plannedGrossMinutes += day.grossTargetMinutes;
			plannedNetMinutes += day.netTargetMinutes;

			const agg = dayAgg.get(day.date) ?? {
				countedMinutes: 0,
				unassignedMinutes: 0,
				questions: 0,
				correct: 0
			};
			const grossTargetHours = day.grossTargetMinutes / 60;
			const netTargetHours = day.netTargetMinutes / 60;
			const realizedNetHours = agg.countedMinutes / 60;
			const balanceNetHours = realizedNetHours - netTargetHours;
			const accuracy = agg.questions > 0 ? agg.correct / agg.questions : null;

			return {
				...day,
				grossTargetHours,
				netTargetHours,
				realizedNetHours,
				balanceNetHours,
				questionsResolved: agg.questions,
				questionsCorrect: agg.correct,
				accuracy,
				status: computeStudyDayStatus(realizedNetHours, netTargetHours),
				unassignedMinutesCount: agg.unassignedMinutes
			};
		});

	const plannedGrossHours = plannedGrossMinutes / 60;
	const plannedNetHours = plannedNetMinutes / 60;
	const studiedNetHours = totalCountedMinutes / 60;
	const completionRatio = plannedNetHours > 0 ? studiedNetHours / plannedNetHours : 0;
	const overallAccuracy = totalQuestions > 0 ? totalCorrect / totalQuestions : 0;

	const disciplineRows = computeDisciplineRows(params.disciplines, discAgg, plannedNetHours, {
		good: goodBand,
		warning: warningBand
	});

	const totalBlocks = params.blocks.length;
	const agendaKpis: AgendaSummaryKpis = {
		totalBlocks,
		completedBlocks: agendaCounts.concluido,
		partialBlocks: agendaCounts.parcial,
		runningBlocks: agendaCounts.em_execucao,
		overdueBlocks: agendaCounts.pendente_atrasado,
		scheduledBlocks: agendaCounts.agendado,
		complianceRatio: totalBlocks > 0 ? agendaCounts.concluido / totalBlocks : 0
	};

	return {
		preparationDays: params.days.length,
		plannedGrossHours,
		plannedNetHours,
		studiedNetHours,
		completionRatio,
		questionsResolved: totalQuestions,
		questionsCorrect: totalCorrect,
		overallAccuracy,
		overallAccuracyBand:
			totalQuestions > 0 ? classifyAccuracyBand(overallAccuracy, goodBand, warningBand) : 'neutral',
		totalExamQuestions: params.disciplines.reduce((s, d) => s + d.examQuestions, 0),
		totalCycleHours: params.disciplines.reduce((s, d) => s + d.hoursPerCycle, 0),
		unassignedMinutesTotal,
		lowAccuracyBlocksCount,
		disciplineRows,
		dailyRows,
		agendaKpis
	};
}
