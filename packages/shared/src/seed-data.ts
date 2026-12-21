import rawSeed from '../../../data/seed/plano-pcpe-84d.json';
import type { DisciplineGroup } from './types/index.ts';

export interface PcpeSeedDiscipline {
	slug: string;
	name: string;
	shortName: string;
	examQuestions: number;
	group: DisciplineGroup;
	hoursPerCycle: number;
	sortOrder: number;
}

export interface PcpeSeedCycleSlot {
	order: number;
	discipline: string;
	durationHours: number;
	suggestedFocus: string;
}

export interface PcpeSeedCycle {
	kind: 'A' | 'B';
	title: string;
	slots: PcpeSeedCycleSlot[];
}

export interface PcpeSeedTopic {
	discipline: string;
	order: number;
	code: string | null;
	title: string;
	label: string;
}

export interface PcpeSeedBlockTemplateItem {
	order: number;
	label: string;
	plannedMinutes: number;
	start: string;
	end: string;
}

export interface PcpeSeedDay {
	dayNumber: number;
	date: string;
	weekday: string;
	kind: 'weekday' | 'saturday' | 'sunday' | 'holiday';
	label: string;
	grossHours: number;
	netHours: number;
}

export interface PcpeSeedExampleSession {
	date: string;
	block: string;
	cycle: string | null;
	discipline: string | null;
	studyType: string | null;
	minutesStudied: number | null;
	questions: number | null;
	correct: number | null;
	topic: string | null;
}

export interface PcpeSeedDataset {
	source: string;
	plan: {
		name: string;
		exam: string;
		board: string;
		startDate: string;
		endDate: string;
		totalDays: number;
		timezone: string;
		pomodoro: { studyMinutes: number; breakMinutes: number; netFactor: number };
		reviewAccuracyThreshold: number;
		accuracyBands: { good: number; warning: number };
		dailyGrossHours: { weekday: number; saturday_holiday: number; sunday: number };
		totals: { grossHours: number; netHours: number };
	};
	studyTypes: string[];
	cycleKinds: string[];
	notebookReviewStatuses: string[];
	agendaStatuses: string[];
	dayStatuses: string[];
	disciplines: PcpeSeedDiscipline[];
	cycles: PcpeSeedCycle[];
	topics: PcpeSeedTopic[];
	blockTemplates: {
		weekday: PcpeSeedBlockTemplateItem[];
		saturday_holiday: PcpeSeedBlockTemplateItem[];
		sunday: PcpeSeedBlockTemplateItem[];
	};
	holidays: Array<{ date: string; name: string }>;
	days: PcpeSeedDay[];
	exampleSessions: PcpeSeedExampleSession[];
}

export const pcpeSeedData = rawSeed as PcpeSeedDataset;
