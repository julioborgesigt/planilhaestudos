import type {
	AccuracyBand,
	CycleSelection,
	DisciplineGroup,
	StudyTypeCode
} from '../types/index.ts';
import { classifyAccuracyBand } from './status.ts';

export interface DisciplineDefinitionInput {
	id?: string;
	slug: string;
	name: string;
	shortName: string;
	group: DisciplineGroup;
	examQuestions: number;
	hoursPerCycle: number;
	sortOrder: number;
}

export interface DisciplineAccumulatedStats {
	studiedMinutesCounted: number;
	questionsResolved: number;
	questionsCorrect: number;
}

export interface ComputedDisciplineRow extends DisciplineDefinitionInput {
	examWeight: number; // Questões / Total Questões
	targetNetHours: number; // (Horas/Ciclo / Soma Horas/Ciclo) * Meta Líquida Total do Plano
	predictedCycles: number; // Meta Líquida / Horas/Ciclo (26.4 no plano PCPE)
	studiedNetHours: number; // Minutos contados / 60
	remainingNetHours: number;
	completionRatio: number; // Horas Estudadas / Meta Líquida
	questionsResolved: number;
	questionsCorrect: number;
	accuracy: number | null;
	accuracyBand: AccuracyBand;
}

/**
 * Calcula pesos, metas totais líquidas, ciclos previstos e desempenho por disciplina
 * (paridade 100% com `Ciclo e Pesos!C5:G16` e `Dashboard!B11:J23`).
 */
export function computeDisciplineRows(
	disciplines: readonly DisciplineDefinitionInput[],
	statsBySlugOrId: ReadonlyMap<string, DisciplineAccumulatedStats>,
	totalPlanNetHours: number,
	bands?: { good?: number; warning?: number }
): ComputedDisciplineRow[] {
	const totalQuestions = disciplines.reduce((sum, d) => sum + d.examQuestions, 0);
	const totalCycleHours = disciplines.reduce((sum, d) => sum + d.hoursPerCycle, 0);

	return [...disciplines]
		.sort((a, b) => a.sortOrder - b.sortOrder)
		.map((d) => {
			const stat =
				(d.id ? statsBySlugOrId.get(d.id) : undefined) ??
				statsBySlugOrId.get(d.slug) ?? {
					studiedMinutesCounted: 0,
					questionsResolved: 0,
					questionsCorrect: 0
				};

			const examWeight = totalQuestions > 0 ? d.examQuestions / totalQuestions : 0;
			const cycleShare = totalCycleHours > 0 ? d.hoursPerCycle / totalCycleHours : 0;
			const targetNetHours = cycleShare * totalPlanNetHours;
			const predictedCycles = d.hoursPerCycle > 0 ? targetNetHours / d.hoursPerCycle : 0;
			const studiedNetHours = stat.studiedMinutesCounted / 60;
			const remainingNetHours = Math.max(0, targetNetHours - studiedNetHours);
			const completionRatio = targetNetHours > 0 ? studiedNetHours / targetNetHours : 0;
			const accuracy =
				stat.questionsResolved > 0 ? stat.questionsCorrect / stat.questionsResolved : null;

			return {
				...d,
				examWeight,
				targetNetHours,
				predictedCycles,
				studiedNetHours,
				remainingNetHours,
				completionRatio,
				questionsResolved: stat.questionsResolved,
				questionsCorrect: stat.questionsCorrect,
				accuracy,
				accuracyBand: classifyAccuracyBand(accuracy, bands?.good ?? 0.8, bands?.warning ?? 0.65)
			};
		});
}

/**
 * Converte o texto de "Foco Sugerido" da aba `Ciclo e Pesos` em um `StudyTypeCode` válido.
 */
export function inferStudyTypeFromSuggestedFocus(suggestedFocus: string): StudyTypeCode {
	const lower = suggestedFocus.toLowerCase();
	if (lower.includes('jurisprudência')) return 'jurisprudencia';
	if (lower.includes('teoria') && lower.includes('questões')) return 'teoria_questoes';
	if (lower.includes('lei seca') && lower.includes('questões')) return 'lei_seca_questoes';
	if (lower.includes('lei seca')) return 'lei_seca';
	if (lower.includes('questões')) return 'questoes';
	if (lower.includes('revisão')) return 'revisao';
	if (lower.includes('simulado')) return 'simulado';
	return 'teoria';
}

export interface CycleSlotCandidate {
	id: string;
	slotOrder: number;
	disciplineId: string;
	disciplineName: string;
	durationMinutes: number;
	suggestedFocus: string;
}

export interface CycleRecommendation {
	cycleCode: 'A' | 'B';
	cycleKind: CycleSelection;
	slotId: string;
	nextSlotOrderAfterCompletion: number;
	completedLoopOnFinish: boolean;
	disciplineId: string;
	disciplineName: string;
	studyType: StudyTypeCode;
	suggestedFocus: string;
}

/**
 * Recomenda o próximo passo dos Dois Ciclos Paralelos (Ciclo A = 13h/65% Núcleo Duro; Ciclo B = 7h/35% Complementares).
 */
export function recommendNextCycleSlot(params: {
	plannedBlockMinutes: number;
	nucleoDuroStudiedMinutes: number;
	complementaresStudiedMinutes: number;
	cycleA: { currentSlotOrder: number; slots: readonly CycleSlotCandidate[] };
	cycleB: { currentSlotOrder: number; slots: readonly CycleSlotCandidate[] };
	preferredCycleCode?: 'A' | 'B';
}): CycleRecommendation | null {
	const totalStudied = params.nucleoDuroStudiedMinutes + params.complementaresStudiedMinutes;
	const currentShareA = totalStudied > 0 ? params.nucleoDuroStudiedMinutes / totalStudied : 0;

	// Alvo ideal da planilha: 13h / 20h = 0.65 para Ciclo A, 0.35 para Ciclo B.
	// Blocos de 90 min casam naturalmente com os slots de 1,5h do Ciclo A; blocos de 45 min priorizam Ciclo B quando Ciclo A já atingiu >= 65%.
	let chosenCode: 'A' | 'B';
	if (params.preferredCycleCode) {
		chosenCode = params.preferredCycleCode;
	} else if (params.plannedBlockMinutes >= 90 && currentShareA <= 0.72) {
		chosenCode = 'A';
	} else {
		chosenCode = currentShareA < 0.65 ? 'A' : 'B';
	}

	const cycleObj = chosenCode === 'A' ? params.cycleA : params.cycleB;
	if (cycleObj.slots.length === 0) return null;

	const sorted = [...cycleObj.slots].sort((a, b) => a.slotOrder - b.slotOrder);
	const slot =
		sorted.find((s) => s.slotOrder === cycleObj.currentSlotOrder) ?? sorted[0];

	const idx = sorted.findIndex((s) => s.id === slot.id);
	const isLast = idx === sorted.length - 1;
	const nextSlotOrderAfterCompletion = isLast ? sorted[0].slotOrder : sorted[idx + 1].slotOrder;

	return {
		cycleCode: chosenCode,
		cycleKind: chosenCode === 'A' ? 'nucleo_duro' : 'complementares',
		slotId: slot.id,
		nextSlotOrderAfterCompletion,
		completedLoopOnFinish: isLast,
		disciplineId: slot.disciplineId,
		disciplineName: slot.disciplineName,
		studyType: inferStudyTypeFromSuggestedFocus(slot.suggestedFocus),
		suggestedFocus: slot.suggestedFocus
	};
}
