import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { pcpeSeedData } from '../seed-data.ts';
import { UpdateStudyBlockSchema } from '../validators/index.ts';

describe('Fase 0 — Contratos, Seed Estático e Cascata Valibot', () => {
	it('carrega estaticamente o seed PCPE 84 dias com 12 disciplinas e 205 tópicos', () => {
		expect(pcpeSeedData.plan.totalDays).toBe(84);
		expect(pcpeSeedData.plan.totals.grossHours).toBe(704);
		expect(pcpeSeedData.plan.totals.netHours).toBe(528);
		expect(pcpeSeedData.disciplines).toHaveLength(12);
		expect(pcpeSeedData.topics).toHaveLength(205);
	});

	it('rejeita Disciplina preenchida sem Ciclo selecionado (regra cascata da planilha)', () => {
		const res = v.safeParse(UpdateStudyBlockSchema, {
			blockId: 'blk_01',
			cycleKind: null,
			disciplineId: 'disc_penal'
		});
		expect(res.success).toBe(false);
	});

	it('rejeita acertos maiores que questões resolvidas', () => {
		const res = v.safeParse(UpdateStudyBlockSchema, {
			blockId: 'blk_01',
			cycleKind: 'nucleo_duro',
			disciplineId: 'disc_penal',
			questionsResolved: 20,
			questionsCorrect: 25
		});
		expect(res.success).toBe(false);
	});

	it('aceita bloco válido completo', () => {
		const res = v.safeParse(UpdateStudyBlockSchema, {
			blockId: 'blk_01',
			cycleKind: 'nucleo_duro',
			disciplineId: 'disc_penal',
			studyType: 'teoria_questoes',
			minutesStudied: 90,
			questionsResolved: 35,
			questionsCorrect: 30,
			topicFreeText: 'Teoria do Crime'
		});
		expect(res.success).toBe(true);
	});
});
