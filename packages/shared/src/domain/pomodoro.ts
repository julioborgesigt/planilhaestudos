import { AUTO_REVIEW_OBSERVATION } from '../types/index.ts';

/**
 * Fator líquido do regime Pomodoro (45/15 -> 45 / 60 = 0.75).
 */
export function computePomodoroNetFactor(studyMinutes = 45, breakMinutes = 15): number {
	const cycle = studyMinutes + breakMinutes;
	return cycle > 0 ? studyMinutes / cycle : 0.75;
}

/**
 * Converte meta bruta (minutos) em meta líquida (minutos) aplicando o fator Pomodoro.
 */
export function computeNetTargetMinutes(
	grossTargetMinutes: number,
	studyMinutes = 45,
	breakMinutes = 15
): number {
	return Math.round(grossTargetMinutes * computePomodoroNetFactor(studyMinutes, breakMinutes));
}

/**
 * Extrai minutos planejados a partir do título do bloco da planilha ("Bloco 1 (90 min)" -> 90, senão 45).
 * Espelha `=IF(ISNUMBER(SEARCH("90", C8)), 90, 45)`.
 */
export function inferPlannedMinutesFromLabel(blockTitle: string): number {
	return blockTitle.includes('90') ? 90 : 45;
}

/**
 * Calcula percentual de acerto do bloco (`=IF(I5>0, J5/I5, "")`).
 */
export function computeBlockAccuracy(
	questionsResolved: number | null | undefined,
	questionsCorrect: number | null | undefined
): number | null {
	if (!questionsResolved || questionsResolved <= 0) return null;
	const correct = Math.max(0, Math.min(questionsResolved, questionsCorrect ?? 0));
	return correct / questionsResolved;
}

/**
 * Regra da coluna M do Registro de Sessões:
 * `=IF(AND(ISNUMBER(K5), K5<0.75), "Realizar mais questões do referido tema", "")`
 */
export function computeBlockAutoObservation(
	accuracy: number | null,
	reviewThreshold = 0.75
): { needsRevision: boolean; message: string } {
	if (accuracy !== null && accuracy < reviewThreshold) {
		return { needsRevision: true, message: AUTO_REVIEW_OBSERVATION };
	}
	return { needsRevision: false, message: '' };
}

/**
 * Regra crítica da planilha (`SUMIFS` com Disciplina `"<>""`):
 * Minutos estudados só contam para horas líquidas realizadas se houver disciplina preenchida.
 */
export function computeCountedStudiedMinutes(block: {
	disciplineId?: string | null;
	disciplineSlug?: string | null;
	minutesStudied?: number | null;
}): { countedMinutes: number; unassignedMinutesWarning: boolean } {
	const rawMinutes = block.minutesStudied ?? 0;
	const hasDiscipline = Boolean(block.disciplineId || block.disciplineSlug);

	if (rawMinutes <= 0) {
		return { countedMinutes: 0, unassignedMinutesWarning: false };
	}
	if (!hasDiscipline) {
		return { countedMinutes: 0, unassignedMinutesWarning: true };
	}
	return { countedMinutes: rawMinutes, unassignedMinutesWarning: false };
}
