// Tipos compartilhados entre apps/web, workers/platform e motor de domínio

export type DisciplineGroup = 'nucleo_duro' | 'complementares';
export type TemplateDayCategory = 'weekday' | 'saturday_holiday' | 'sunday';
export type DayKind = 'weekday' | 'saturday' | 'sunday' | 'holiday';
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

export type NotebookReviewStatus = 'sim' | 'nao' | 'em_revisao';

export type AgendaBlockStatus =
	| 'concluido'
	| 'parcial'
	| 'em_execucao'
	| 'pendente_atrasado'
	| 'agendado';

export type StudyDayStatus = 'pendente' | 'parcial' | 'concluido';
export type AccuracyBand = 'neutral' | 'good' | 'warning' | 'critical';

export const CYCLE_LABELS: Record<CycleSelection, string> = {
	nucleo_duro: 'Núcleo Duro',
	complementares: 'Complementares',
	simulado: 'Simulado'
};

export const STUDY_TYPE_LABELS: Record<StudyTypeCode, string> = {
	teoria: 'Teoria',
	lei_seca: 'Lei Seca',
	jurisprudencia: 'Jurisprudência',
	questoes: 'Questões',
	teoria_questoes: 'Teoria + Questões',
	lei_seca_questoes: 'Lei Seca + Questões',
	revisao: 'Revisão',
	simulado: 'Simulado'
};

export const NOTEBOOK_REVIEW_LABELS: Record<NotebookReviewStatus, string> = {
	sim: 'Sim',
	nao: 'Não',
	em_revisao: 'Em revisão'
};

export const AGENDA_STATUS_LABELS: Record<AgendaBlockStatus, string> = {
	concluido: 'Concluído',
	parcial: 'Parcial',
	em_execucao: 'Em execução',
	pendente_atrasado: 'Pendente (Atrasado)',
	agendado: 'Agendado'
};

export const DAY_STATUS_LABELS: Record<StudyDayStatus, string> = {
	pendente: 'Pendente',
	parcial: 'Parcial',
	concluido: 'Concluído'
};

export const AUTO_REVIEW_OBSERVATION = 'Realizar mais questões do referido tema';

// ============================================================================
// Mensagens tipadas da Cloudflare Queue (JOBS_QUEUE)
// ============================================================================

export type PlatformQueueMessage =
	| {
			type: 'INDEX_NOTEBOOK_VECTOR';
			entryId: string;
			planId: string;
			userId: string;
	  }
	| {
			type: 'DELETE_NOTEBOOK_VECTOR';
			entryId: string;
	  }
	| {
			type: 'SEND_TRANSACTIONAL_EMAIL';
			to: string;
			subject: string;
			html: string;
			text: string;
	  }
	| {
			type: 'EXPORT_PLAN_XLSX';
			jobId: string;
			planId: string;
			userId: string;
	  }
	| {
			type: 'EXPORT_NOTEBOOKS_PDF';
			jobId: string;
			planId: string;
			userId: string;
			disciplineSlug?: string;
	  };

// ============================================================================
// Protocolo WebSocket do PomodoroTimerDO (45/15 em Tempo Real)
// ============================================================================

export type PomodoroPhase = 'idle' | 'focus_running' | 'break_running' | 'paused' | 'completed';

export interface PomodoroStateSnapshot {
	planId: string;
	activeBlockId: string | null;
	activeBlockTitle: string | null;
	disciplineName: string | null;
	plannedMinutes: number;
	studyDurationSec: number; // Padrão 45 * 60 = 2700
	breakDurationSec: number; // Padrão 15 * 60 = 900
	phase: PomodoroPhase;
	pausedFromPhase: 'focus_running' | 'break_running' | null;
	currentPomodoroIndex: number; // 1 ou 2 (para bloco de 90 min)
	totalPomodorosTarget: number; // 1 (45m) ou 2 (90m)
	accumulatedFocusSec: number;
	remainingSecOnPause: number | null;
	phaseStartedAtMs: number | null;
	phaseEndsAtMs: number | null;
	serverNowMs: number;
}

export type PomodoroClientEvent =
	| {
			type: 'START_BLOCK';
			blockId: string;
			blockTitle: string;
			disciplineName?: string | null;
			plannedMinutes: number;
			studyMinutes?: number;
			breakMinutes?: number;
	  }
	| { type: 'PAUSE' }
	| { type: 'RESUME' }
	| { type: 'SKIP_BREAK' }
	| { type: 'COMPLETE_NOW'; saveMinutes?: number }
	| { type: 'RESET' }
	| { type: 'PING' };

export type PomodoroServerEvent =
	| { type: 'STATE_SYNC'; state: PomodoroStateSnapshot }
	| {
			type: 'PHASE_TRANSITION';
			previousPhase: PomodoroPhase;
			nextPhase: PomodoroPhase;
			minutesCredited: number;
			state: PomodoroStateSnapshot;
	  }
	| { type: 'PONG'; serverNowMs: number }
	| { type: 'ERROR'; message: string };

// ============================================================================
// Contratos do StudyCoachAgent (Mentor Banca CEBRASPE)
// ============================================================================

export interface CebraspeAssertionItem {
	id: string;
	number: number;
	statement: string;
	answer: 'C' | 'E';
	explanation: string;
	legalBasis: string;
}

export interface StudyCoachMessage {
	id: string;
	role: 'user' | 'assistant';
	content: string;
	createdAtMs: number;
	drillItems?: CebraspeAssertionItem[];
}

export interface ImportWorkflowParams {
	jobId: string;
	userId: string;
	r2Key: string;
	planName?: string;
}

export interface WeeklyDigestWorkflowParams {
	userId: string;
	planId: string;
	weekEndIso: string;
}
