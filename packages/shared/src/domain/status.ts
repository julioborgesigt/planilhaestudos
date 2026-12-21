import type { AccuracyBand, AgendaBlockStatus, StudyDayStatus } from '../types/index.ts';
import { type LocalClock, parseHhMmToMinutes } from './time.ts';

/**
 * Máquina de estados exata da aba Agenda (`H8:H503`):
 * 1. minutos >= planejado -> "concluido"
 * 2. 0 < minutos < planejado -> "parcial"
 * 3. data == hoje && agora ∈ [início, fim) -> "em_execucao"
 * 4. data < hoje || (data == hoje && agora >= fim) -> "pendente_atrasado"
 * 5. caso contrário -> "agendado"
 */
export function computeBlockAgendaStatus(
	block: {
		date: string;
		startTime: string;
		endTime: string;
		plannedMinutes: number;
		minutesStudied: number | null | undefined;
	},
	clock: LocalClock
): AgendaBlockStatus {
	const studied = block.minutesStudied ?? 0;

	if (studied >= block.plannedMinutes) return 'concluido';
	if (studied > 0) return 'parcial';

	const startMin = parseHhMmToMinutes(block.startTime);
	const endMin = parseHhMmToMinutes(block.endTime);

	if (
		block.date === clock.todayIso &&
		clock.minutesSinceMidnight >= startMin &&
		clock.minutesSinceMidnight < endMin
	) {
		return 'em_execucao';
	}

	if (
		block.date < clock.todayIso ||
		(block.date === clock.todayIso && clock.minutesSinceMidnight >= endMin)
	) {
		return 'pendente_atrasado';
	}

	return 'agendado';
}

/**
 * Semáforo visual da célula "Tempo de Estudo (H)" no Registro de Sessões (Formatação Condicional).
 */
export type TimeCellSemaphore = 'complete' | 'partial' | 'overdue_empty' | 'pending';

export function computeTimeCellSemaphore(
	block: {
		date: string;
		endTime: string;
		plannedMinutes: number;
		minutesStudied: number | null | undefined;
	},
	clock: LocalClock
): TimeCellSemaphore {
	const studied = block.minutesStudied ?? 0;
	if (studied >= block.plannedMinutes) return 'complete';
	if (studied > 0) return 'partial';

	const endMin = parseHhMmToMinutes(block.endTime);
	const windowPassed =
		block.date < clock.todayIso ||
		(block.date === clock.todayIso && clock.minutesSinceMidnight >= endMin);

	return windowPassed ? 'overdue_empty' : 'pending';
}

/**
 * Máquina de estados do Cronograma Diário (`K5:K88`):
 * `=IF(G5=0,"Pendente",IF(G5>=F5-0.01,"Concluído","Parcial"))`
 */
export function computeStudyDayStatus(
	realizedNetHours: number,
	targetNetHours: number
): StudyDayStatus {
	if (realizedNetHours <= 0) return 'pendente';
	if (realizedNetHours >= targetNetHours - 0.01) return 'concluido';
	return 'parcial';
}

/**
 * Faixas de cor do % de acerto no Dashboard (`J11:J22`):
 * >= 80% -> good (verde)
 * 65% a 79,99% -> warning (amarelo)
 * < 65% -> critical (vermelho)
 */
export function classifyAccuracyBand(
	accuracy: number | null,
	goodBand = 0.8,
	warningBand = 0.65
): AccuracyBand {
	if (accuracy === null || Number.isNaN(accuracy)) return 'neutral';
	if (accuracy >= goodBand) return 'good';
	if (accuracy >= warningBand) return 'warning';
	return 'critical';
}
