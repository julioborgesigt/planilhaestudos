import { describe, expect, it } from 'vitest';
import { chunkRowsForD1 } from '../../db/batch.ts';
import { pcpeSeedData } from '../../seed-data.ts';
import { AUTO_REVIEW_OBSERVATION } from '../../types/index.ts';
import {
	type DayScheduleInput,
	type StudyBlockCalcInput,
	computeBlockAccuracy,
	computeBlockAgendaStatus,
	computeBlockAutoObservation,
	computeCountedStudiedMinutes,
	computeDisciplineRows,
	computeFullPlanAnalytics,
	getLocalClock,
	recommendNextCycleSlot
} from '../index.ts';

function buildSeedDaysAndBlocks(includeExampleSessions: boolean): {
	days: DayScheduleInput[];
	blocks: StudyBlockCalcInput[];
} {
	const exampleMap = new Map(
		pcpeSeedData.exampleSessions.map((ex) => [`${ex.date}::${ex.block}`, ex])
	);

	const days: DayScheduleInput[] = [];
	const blocks: StudyBlockCalcInput[] = [];

	for (const d of pcpeSeedData.days) {
		const grossMin = Math.round(d.grossHours * 60);
		const netMin = Math.round(d.netHours * 60);
		days.push({
			dayNumber: d.dayNumber,
			date: d.date,
			weekdayName: d.weekday,
			kind: d.kind,
			label: d.label,
			grossTargetMinutes: grossMin,
			netTargetMinutes: netMin
		});

		const cat =
			d.kind === 'saturday' || d.kind === 'holiday' ? 'saturday_holiday' : d.kind;
		for (const tpl of pcpeSeedData.blockTemplates[cat]) {
			const fullTitle = `${tpl.label} (${tpl.plannedMinutes} min)`;
			const ex = includeExampleSessions ? exampleMap.get(`${d.date}::${fullTitle}`) : undefined;
			blocks.push({
				date: d.date,
				startTime: tpl.start,
				endTime: tpl.end,
				plannedMinutes: tpl.plannedMinutes,
				disciplineSlug: ex?.discipline ?? null,
				minutesStudied: ex?.minutesStudied ?? null,
				questionsResolved: ex?.questions ?? null,
				questionsCorrect: ex?.correct ?? null
			});
		}
	}

	return { days, blocks };
}

describe('Suíte Oficial de Paridade com Planilha Excel v41 (TP-01..TP-07)', () => {
	it('TP-01: Soma dos 84 dias do Cronograma Diário resulta exatamente em 704h brutas e 528,00h líquidas', () => {
		const { days, blocks } = buildSeedDaysAndBlocks(false);
		const summary = computeFullPlanAnalytics({
			disciplines: pcpeSeedData.disciplines,
			days,
			blocks,
			clock: { todayIso: '2026-12-20', minutesSinceMidnight: 3 * 60 }
		});

		expect(summary.preparationDays).toBe(84);
		expect(summary.plannedGrossHours).toBe(704);
		expect(summary.plannedNetHours).toBe(528);
		expect(summary.totalExamQuestions).toBe(100);
		expect(summary.totalCycleHours).toBe(20);
	});

	it('TP-02: Geração dos blocos a partir dos 3 templates soma exatamente 496 blocos', () => {
		const { blocks } = buildSeedDaysAndBlocks(false);
		expect(blocks).toHaveLength(496);
	});

	it('TP-03: Metas totais líquidas e ciclos previstos por disciplina batem com Ciclo e Pesos (26,4 giros)', () => {
		const rows = computeDisciplineRows(pcpeSeedData.disciplines, new Map(), 528);

		const bySlug = new Map(rows.map((r) => [r.slug, r]));
		expect(bySlug.get('direito-penal')?.examWeight).toBeCloseTo(0.15, 6);
		expect(bySlug.get('direito-penal')?.targetNetHours).toBeCloseTo(79.2, 6);
		expect(bySlug.get('direito-penal')?.predictedCycles).toBeCloseTo(26.4, 6);

		expect(bySlug.get('direito-constitucional')?.examWeight).toBeCloseTo(0.12, 6);
		expect(bySlug.get('direito-constitucional')?.targetNetHours).toBeCloseTo(66.0, 6);

		expect(bySlug.get('legislacao-extravagante')?.examWeight).toBeCloseTo(0.1, 6);
		expect(bySlug.get('legislacao-extravagante')?.targetNetHours).toBeCloseTo(52.8, 6);

		expect(bySlug.get('criminologia')?.examWeight).toBeCloseTo(0.05, 6);
		expect(bySlug.get('criminologia')?.targetNetHours).toBeCloseTo(26.4, 6);
		expect(bySlug.get('criminologia')?.predictedCycles).toBeCloseTo(26.4, 6);

		const sumTargets = rows.reduce((s, r) => s + r.targetNetHours, 0);
		expect(sumTargets).toBeCloseTo(528, 6);
	});

	it('TP-04: KPIs do Dashboard com as 3 sessões exemplo da planilha v41 batem nos decimais exatos', () => {
		const { days, blocks } = buildSeedDaysAndBlocks(true);
		const summary = computeFullPlanAnalytics({
			disciplines: pcpeSeedData.disciplines,
			days,
			blocks,
			clock: { todayIso: '2026-12-21', minutesSinceMidnight: 8 * 60 }
		});

		// Valores cacheados extraídos de Dashboard!B6, D6, F6, H6, J6, L6 e I23
		expect(summary.preparationDays).toBe(84);
		expect(summary.plannedNetHours).toBe(528);
		expect(summary.studiedNetHours).toBeCloseTo(1.5, 6);
		expect(summary.completionRatio).toBeCloseTo(1.5 / 528, 9);
		expect(summary.questionsResolved).toBe(60);
		expect(summary.questionsCorrect).toBe(48);
		expect(summary.overallAccuracy).toBeCloseTo(0.8, 6);
		expect(summary.overallAccuracyBand).toBe('good');
	});

	it('TP-05: Gatilho pedagógico < 75% em Criminologia (25q / 18c = 72%) dispara mensagem automática', () => {
		const acc = computeBlockAccuracy(25, 18);
		expect(acc).toBeCloseTo(0.72, 6);

		const obs = computeBlockAutoObservation(acc, 0.75);
		expect(obs.needsRevision).toBe(true);
		expect(obs.message).toBe(AUTO_REVIEW_OBSERVATION);

		const accPenal = computeBlockAccuracy(35, 30);
		expect(computeBlockAutoObservation(accPenal, 0.75).needsRevision).toBe(false);
	});

	it('TP-06: Minutos estudados sem disciplina preenchida NÃO somam nas horas líquidas e geram alerta', () => {
		const check = computeCountedStudiedMinutes({
			disciplineId: null,
			minutesStudied: 45
		});
		expect(check.countedMinutes).toBe(0);
		expect(check.unassignedMinutesWarning).toBe(true);

		const { days, blocks } = buildSeedDaysAndBlocks(false);
		blocks[0].minutesStudied = 45;
		blocks[0].disciplineSlug = null;

		const summary = computeFullPlanAnalytics({
			disciplines: pcpeSeedData.disciplines,
			days,
			blocks,
			clock: { todayIso: '2026-12-20', minutesSinceMidnight: 10 * 60 }
		});
		expect(summary.studiedNetHours).toBe(0);
		expect(summary.unassignedMinutesTotal).toBe(45);
	});

	it('TP-07: Máquina de estados da Agenda em America/Recife diferencia Em execução vs Pendente (Atrasado)', () => {
		// 09:30 UTC == 06:30 America/Recife (UTC-3)
		const clockDuring = getLocalClock(new Date('2026-12-21T09:30:00Z'), 'America/Recife');
		expect(clockDuring.todayIso).toBe('2026-12-21');
		expect(clockDuring.minutesSinceMidnight).toBe(6 * 60 + 30);

		const targetBlock = {
			date: '2026-12-21',
			startTime: '06:00',
			endTime: '07:00',
			plannedMinutes: 45,
			minutesStudied: 0
		};

		expect(computeBlockAgendaStatus(targetBlock, clockDuring)).toBe('em_execucao');

		// 10:00 UTC == 07:00 America/Recife -> janela encerrada
		const clockAfter = getLocalClock(new Date('2026-12-21T10:00:00Z'), 'America/Recife');
		expect(computeBlockAgendaStatus(targetBlock, clockAfter)).toBe('pendente_atrasado');

		// 08:30 UTC == 05:30 America/Recife -> ainda agendado
		const clockBefore = getLocalClock(new Date('2026-12-21T08:30:00Z'), 'America/Recife');
		expect(computeBlockAgendaStatus(targetBlock, clockBefore)).toBe('agendado');
	});

	it('Motor de recomendação equilibra Ciclo A (13h) e Ciclo B (7h) e chunker D1 respeita <= 90 vars', () => {
		const rec = recommendNextCycleSlot({
			plannedBlockMinutes: 45,
			nucleoDuroStudiedMinutes: 700, // 70% > 65%
			complementaresStudiedMinutes: 300,
			cycleA: {
				currentSlotOrder: 1,
				slots: [
					{
						id: 'a1',
						slotOrder: 1,
						disciplineId: 'd_penal',
						disciplineName: 'Direito Penal',
						durationMinutes: 90,
						suggestedFocus: 'Teoria / Lei Seca + Questões Cebraspe'
					}
				]
			},
			cycleB: {
				currentSlotOrder: 1,
				slots: [
					{
						id: 'b1',
						slotOrder: 1,
						disciplineId: 'd_civil',
						disciplineName: 'Direito Civil e Empresarial',
						durationMinutes: 60,
						suggestedFocus: 'Lei Seca + Questões Cebraspe'
					}
				]
			}
		});

		expect(rec?.cycleCode).toBe('B');
		expect(rec?.studyType).toBe('lei_seca_questoes');

		// 20 colunas por linha -> chunkSize = floor(90/20) = 4 (80 variáveis < 100!)
		const dummyRows = Array.from({ length: 25 }, (_, i) =>
			Object.fromEntries(Array.from({ length: 20 }, (__, c) => [`c${c}`, i]))
		);
		const chunks = chunkRowsForD1(dummyRows);
		expect(chunks[0].length * 20).toBeLessThanOrEqual(90);
	});
});
