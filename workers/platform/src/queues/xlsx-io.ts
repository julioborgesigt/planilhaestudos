import { asc, eq } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate/browser';
import * as schema from '@planilhaestudos/shared/db/schema';
import {
	computeBlockAccuracy,
	computeBlockAutoObservation,
	computeFullPlanAnalytics,
	getLocalClock,
	getWeekdayPtBr
} from '@planilhaestudos/shared/domain';
import { pcpeSeedData } from '@planilhaestudos/shared/seed-data';
import {
	CYCLE_LABELS,
	type CycleSelection,
	DAY_STATUS_LABELS,
	NOTEBOOK_REVIEW_LABELS,
	STUDY_TYPE_LABELS,
	type StudyTypeCode
} from '@planilhaestudos/shared/types';

export interface ImportedXlsxSessionRow {
	date: string; // YYYY-MM-DD
	blockTitle: string;
	timeWindow: string | null;
	cycleLabel: string | null;
	cycleKind: CycleSelection | null;
	disciplineName: string | null;
	disciplineSlug: string | null;
	studyTypeLabel: string | null;
	studyType: StudyTypeCode | null;
	minutesStudied: number | null;
	questionsResolved: number | null;
	questionsCorrect: number | null;
	topicLabel: string | null;
}

type CellSpec =
	| { kind: 'empty'; style?: number }
	| { kind: 'str'; value: string; style?: number }
	| { kind: 'num'; value: number; style?: number };

function sanitizeXmlText(input: string): string {
	return input
		.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

function unescapeXmlEntities(input: string): string {
	return input
		.replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
		.replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&');
}

function colIndexToLetter(colIdxZeroBased: number): string {
	let n = colIdxZeroBased + 1;
	let out = '';
	while (n > 0) {
		const rem = (n - 1) % 26;
		out = String.fromCharCode(65 + rem) + out;
		n = Math.floor((n - 1) / 26);
	}
	return out;
}

class SharedStringBuilder {
	private readonly indexByValue = new Map<string, number>();
	private readonly values: string[] = [];
	private totalRefs = 0;

	intern(text: string): number {
		this.totalRefs += 1;
		const existing = this.indexByValue.get(text);
		if (existing !== undefined) return existing;
		const idx = this.values.length;
		this.values.push(text);
		this.indexByValue.set(text, idx);
		return idx;
	}

	toXml(): string {
		const items = this.values
			.map((v) => `<si><t xml:space="preserve">${sanitizeXmlText(v)}</t></si>`)
			.join('');
		return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.totalRefs}" uniqueCount="${this.values.length}">${items}</sst>`;
	}
}

function buildWorksheetXml(rows: CellSpec[][], sst: SharedStringBuilder): string {
	const rowXmlParts: string[] = [];

	for (let rIdx = 0; rIdx < rows.length; rIdx++) {
		const row = rows[rIdx];
		const rowNum = rIdx + 1;
		const cellParts: string[] = [];

		for (let cIdx = 0; cIdx < row.length; cIdx++) {
			const cell = row[cIdx];
			const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
			const sAttr = cell.style != null ? ` s="${cell.style}"` : '';

			if (cell.kind === 'empty') {
				if (cell.style != null) {
					cellParts.push(`<c r="${ref}"${sAttr}/>`);
				}
			} else if (cell.kind === 'num') {
				if (Number.isFinite(cell.value)) {
					cellParts.push(`<c r="${ref}"${sAttr}><v>${cell.value}</v></c>`);
				}
			} else {
				const strIdx = sst.intern(cell.value);
				cellParts.push(`<c r="${ref}"${sAttr} t="s"><v>${strIdx}</v></c>`);
			}
		}

		rowXmlParts.push(`<row r="${rowNum}">${cellParts.join('')}</row>`);
	}

	return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>${rowXmlParts.join('')}</sheetData>
</worksheet>`;
}

const sStr = (value: string, style = 0): CellSpec => ({ kind: 'str', value, style });
const sNum = (value: number | null | undefined, style = 0): CellSpec =>
	value != null && Number.isFinite(value) ? { kind: 'num', value, style } : { kind: 'empty', style };
const sEmpty = (style = 0): CellSpec => ({ kind: 'empty', style });

function buildStylesXml(): string {
	// Styles:
	// 0 = Normal
	// 1 = Header Navy #1B365D com fonte branca negrito
	// 2 = Título / KPI em negrito com fundo neutro #F4F6F9
	return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3">
	<font><sz val="11"/><color rgb="FF1E293B"/><name val="Calibri"/></font>
	<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
	<font><b/><sz val="12"/><color rgb="FF1B365D"/><name val="Calibri"/></font>
</fonts>
<fills count="4">
	<fill><patternFill patternType="none"/></fill>
	<fill><patternFill patternType="gray125"/></fill>
	<fill><patternFill patternType="solid"><fgColor rgb="FF1B365D"/><bgColor indexed="64"/></patternFill></fill>
	<fill><patternFill patternType="solid"><fgColor rgb="FFF4F6F9"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="1">
	<border><left/><right/><top/><bottom/><diagonal/></border>
</borders>
<cellStyleXfs count="1">
	<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
</cellStyleXfs>
<cellXfs count="3">
	<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
	<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
	<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
</cellXfs>
</styleSheet>`;
}

/**
 * Gera um arquivo `.xlsx` OpenXML válido compatível com `workerd` (usando `fflate.zipSync`)
 * contendo as abas `Dashboard`, `Cronograma Diário`, `Registro de Sessões` e `Cadernos`.
 */
export async function generatePlanExportXlsxBytes(
	db: DrizzleD1Database<typeof schema>,
	planId: string
): Promise<Uint8Array> {
	const [planRows, disciplines, days, blocks, topics, notebooks] = await Promise.all([
		db.select().from(schema.studyPlans).where(eq(schema.studyPlans.id, planId)).limit(1),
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
			.orderBy(asc(schema.studyBlocks.date), asc(schema.studyBlocks.sortOrder)),
		db.select().from(schema.editalTopics).where(eq(schema.editalTopics.planId, planId)),
		db
			.select()
			.from(schema.notebookEntries)
			.where(eq(schema.notebookEntries.planId, planId))
			.orderBy(asc(schema.notebookEntries.studyDate))
	]);

	const plan = planRows[0];
	if (!plan) {
		throw new Error(`Plano ${planId} não encontrado no D1 para exportação XLSX.`);
	}

	const clock = getLocalClock(new Date(), plan.timezone || 'America/Recife');
	const analytics = computeFullPlanAnalytics({
		disciplines,
		days,
		blocks,
		clock,
		reviewThreshold: plan.reviewThreshold,
		goodBand: plan.goodAccuracyBand,
		warningBand: plan.warnAccuracyBand
	});

	const discById = new Map(disciplines.map((d) => [d.id, d]));
	const topicById = new Map(topics.map((t) => [t.id, t]));
	const dayById = new Map(days.map((d) => [d.id, d]));

	const sst = new SharedStringBuilder();

	// 1. Aba Dashboard
	const dashboardRows: CellSpec[][] = [
		[sStr(`${plan.name} — ${plan.examName} (${plan.examBoard})`, 2)],
		[
			sStr(`Janela: ${plan.startDate} até ${plan.endDate}`, 0),
			sStr(`Regime Pomodoro: ${plan.pomodoroStudyMin}/${plan.pomodoroBreakMin} min`, 0),
			sStr(`Fuso: ${plan.timezone}`, 0)
		],
		[],
		[
			sStr('Indicador Global', 1),
			sStr('Valor', 1),
			sStr('Unidade / Detalhe', 1)
		],
		[sStr('Dias de Preparação'), sNum(analytics.preparationDays), sStr('dias')],
		[sStr('Horas Brutas Planejadas'), sNum(Number(analytics.plannedGrossHours.toFixed(2))), sStr('horas')],
		[sStr('Horas Líquidas Planejadas'), sNum(Number(analytics.plannedNetHours.toFixed(2))), sStr('horas')],
		[sStr('Horas Líquidas Estudadas'), sNum(Number(analytics.studiedNetHours.toFixed(2))), sStr('horas')],
		[
			sStr('% Cumprimento Líquido'),
			sNum(Number((analytics.completionRatio * 100).toFixed(2))),
			sStr('%')
		],
		[sStr('Questões Resolvidas'), sNum(analytics.questionsResolved), sStr('questões')],
		[sStr('Questões Corretas'), sNum(analytics.questionsCorrect), sStr('acertos')],
		[
			sStr('% Acerto Geral'),
			sNum(Number((analytics.overallAccuracy * 100).toFixed(2))),
			sStr('%')
		],
		[],
		[
			sStr('Disciplina', 1),
			sStr('Grupo', 1),
			sStr('Questões Prova', 1),
			sStr('Horas/Ciclo', 1),
			sStr('Meta Líquida (h)', 1),
			sStr('Estudado Líq. (h)', 1),
			sStr('Saldo (h)', 1),
			sStr('Questões Feitas', 1),
			sStr('Acertos', 1),
			sStr('% Acerto', 1)
		],
		...analytics.disciplineRows.map((dr) => [
			sStr(dr.name),
			sStr(dr.group === 'nucleo_duro' ? 'Grupo I - Núcleo Duro' : 'Grupo II - Complementares'),
			sNum(dr.examQuestions),
			sNum(dr.hoursPerCycle),
			sNum(Number(dr.targetNetHours.toFixed(2))),
			sNum(Number(dr.studiedNetHours.toFixed(2))),
			sNum(Number(dr.remainingNetHours.toFixed(2))),
			sNum(dr.questionsResolved),
			sNum(dr.questionsCorrect),
			dr.accuracy != null ? sNum(Number((dr.accuracy * 100).toFixed(2))) : sEmpty()
		])
	];

	// 2. Aba Cronograma Diário
	const scheduleRows: CellSpec[][] = [
		[sStr('CRONOGRAMA DIÁRIO — OPERAÇÃO PCPE 84 DIAS', 2)],
		[],
		[
			sStr('Dia #', 1),
			sStr('Data', 1),
			sStr('Dia da Semana', 1),
			sStr('Tipo de Dia', 1),
			sStr('Meta Bruta (h)', 1),
			sStr('Meta Líquida (h)', 1),
			sStr('Horas Líq. Realizadas', 1),
			sStr('Saldo Líquido (h)', 1),
			sStr('Questões Feitas', 1),
			sStr('Acertos', 1),
			sStr('Status', 1)
		],
		...analytics.dailyRows.map((d) => [
			sNum(d.dayNumber),
			sStr(d.date),
			sStr(d.weekdayName),
			sStr(d.label),
			sNum(Number(d.grossTargetHours.toFixed(2))),
			sNum(Number(d.netTargetHours.toFixed(2))),
			sNum(Number(d.realizedNetHours.toFixed(2))),
			sNum(Number(d.balanceNetHours.toFixed(2))),
			sNum(d.questionsResolved),
			sNum(d.questionsCorrect),
			sStr(DAY_STATUS_LABELS[d.status])
		])
	];

	// 3. Aba Registro de Sessões (compatível 1:1 com layout A..M da planilha v41)
	const sessionRows: CellSpec[][] = [
		[],
		[sStr('REGISTRO DE SESSÕES DE ESTUDO — BLOCOS POMODORO 45/15', 2)],
		[sStr(`Plano: ${plan.name} | Total de Blocos: ${blocks.length}`)],
		[
			sStr('Data', 1),
			sStr('Dia', 1),
			sStr('Bloco', 1),
			sStr('Horário', 1),
			sStr('Ciclo', 1),
			sStr('Disciplina', 1),
			sStr('Tipo de Estudo', 1),
			sStr('Tempo de Estudo (min)', 1),
			sStr('Questões', 1),
			sStr('Acertos', 1),
			sStr('% Acerto', 1),
			sStr('Assunto / Tópico', 1),
			sStr('Observações / Revisão', 1)
		],
		...blocks.map((b) => {
			const day = dayById.get(b.studyDayId);
			const disc = b.disciplineId ? discById.get(b.disciplineId) : undefined;
			const topic = b.editalTopicId ? topicById.get(b.editalTopicId) : undefined;
			const topicText = topic?.label ?? b.topicFreeText ?? '';
			const acc = computeBlockAccuracy(b.questionsResolved, b.questionsCorrect);
			const obs = computeBlockAutoObservation(acc, plan.reviewThreshold);
			const mergedObs = b.manualObservation?.trim() || obs.message;

			return [
				sStr(b.date),
				sStr(day?.weekdayName ?? getWeekdayPtBr(b.date)),
				sStr(b.title),
				sStr(`${b.startTime} – ${b.endTime}`),
				b.cycleKind ? sStr(CYCLE_LABELS[b.cycleKind]) : sEmpty(),
				disc ? sStr(disc.name) : sEmpty(),
				b.studyType ? sStr(STUDY_TYPE_LABELS[b.studyType]) : sEmpty(),
				b.minutesStudied != null ? sNum(b.minutesStudied) : sEmpty(),
				b.questionsResolved != null ? sNum(b.questionsResolved) : sEmpty(),
				b.questionsCorrect != null ? sNum(b.questionsCorrect) : sEmpty(),
				acc != null ? sNum(Number((acc * 100).toFixed(2))) : sEmpty(),
				topicText ? sStr(topicText) : sEmpty(),
				mergedObs ? sStr(mergedObs) : sEmpty()
			];
		})
	];

	// 4. Aba Cadernos
	const notebookRows: CellSpec[][] = [
		[sStr('CADERNOS TEMÁTICOS CONSOLIDADOS — LEI SECA, JURISPRUDÊNCIA E RESUMOS', 2)],
		[],
		[
			sStr('Data', 1),
			sStr('Disciplina', 1),
			sStr('Tópico / Assunto', 1),
			sStr('Tipo de Estudo', 1),
			sStr('Artigos Lei Seca', 1),
			sStr('Jurisprudência STF/STJ', 1),
			sStr('Resumo Estratégico', 1),
			sStr('Dúvidas / Atenção', 1),
			sStr('Revisado?', 1),
			sStr('Origem', 1)
		],
		...notebooks.map((n) => {
			const disc = discById.get(n.disciplineId);
			return [
				sStr(n.studyDate),
				sStr(disc?.name ?? 'Disciplina'),
				sStr(n.topicText),
				n.studyType ? sStr(STUDY_TYPE_LABELS[n.studyType]) : sEmpty(),
				sStr(n.leiSecaArticles || ''),
				sStr(n.jurisprudencia || ''),
				sStr(n.summaryNotes || ''),
				sStr(n.doubtsAttention || ''),
				sStr(NOTEBOOK_REVIEW_LABELS[n.reviewStatus] ?? 'Não'),
				sStr(n.sourceChannel)
			];
		})
	];

	const sheet1Xml = buildWorksheetXml(dashboardRows, sst);
	const sheet2Xml = buildWorksheetXml(scheduleRows, sst);
	const sheet3Xml = buildWorksheetXml(sessionRows, sst);
	const sheet4Xml = buildWorksheetXml(notebookRows, sst);
	const sharedStringsXml = sst.toXml();
	const stylesXml = buildStylesXml();

	const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
	<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
	<Default Extension="xml" ContentType="application/xml"/>
	<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
	<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
	<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
	<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
	<Override PartName="/xl/worksheets/sheet4.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
	<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
	<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
</Types>`;

	const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
	<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

	const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
	<sheets>
		<sheet name="Dashboard" sheetId="1" r:id="rId1"/>
		<sheet name="Cronograma Diário" sheetId="2" r:id="rId2"/>
		<sheet name="Registro de Sessões" sheetId="3" r:id="rId3"/>
		<sheet name="Cadernos" sheetId="4" r:id="rId4"/>
	</sheets>
</workbook>`;

	const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
	<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
	<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
	<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
	<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet4.xml"/>
	<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
	<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`;

	return zipSync(
		{
			'[Content_Types].xml': strToU8(contentTypesXml),
			'_rels/.rels': strToU8(rootRelsXml),
			'xl/workbook.xml': strToU8(workbookXml),
			'xl/_rels/workbook.xml.rels': strToU8(workbookRelsXml),
			'xl/styles.xml': strToU8(stylesXml),
			'xl/sharedStrings.xml': strToU8(sharedStringsXml),
			'xl/worksheets/sheet1.xml': strToU8(sheet1Xml),
			'xl/worksheets/sheet2.xml': strToU8(sheet2Xml),
			'xl/worksheets/sheet3.xml': strToU8(sheet3Xml),
			'xl/worksheets/sheet4.xml': strToU8(sheet4Xml)
		},
		{ level: 6 }
	);
}

// ============================================================================
// Parser OpenXML (.xlsx) para importação da aba "Registro de Sessões"
// ============================================================================

function normalizeToken(text: string): string {
	return text
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.trim();
}

function resolveCycleSelection(raw: string | null): CycleSelection | null {
	if (!raw) return null;
	const norm = normalizeToken(raw);
	if (norm.includes('nucleo')) return 'nucleo_duro';
	if (norm.includes('complement')) return 'complementares';
	if (norm.includes('simulad')) return 'simulado';
	return null;
}

function resolveStudyTypeCode(raw: string | null): StudyTypeCode | null {
	if (!raw) return null;
	const norm = normalizeToken(raw);
	if (norm === 'teoria + questoes' || (norm.includes('teoria') && norm.includes('quest'))) {
		return 'teoria_questoes';
	}
	if (norm === 'lei seca + questoes' || (norm.includes('lei') && norm.includes('quest'))) {
		return 'lei_seca_questoes';
	}
	if (norm.includes('juris')) return 'jurisprudencia';
	if (norm.includes('lei seca')) return 'lei_seca';
	if (norm.includes('quest')) return 'questoes';
	if (norm.includes('revis')) return 'revisao';
	if (norm.includes('simulad')) return 'simulado';
	if (norm.includes('teoria')) return 'teoria';
	return null;
}

function resolveDisciplineSlug(raw: string | null): string | null {
	if (!raw) return null;
	const norm = normalizeToken(raw);
	if (!norm) return null;

	for (const d of pcpeSeedData.disciplines) {
		if (
			normalizeToken(d.name) === norm ||
			normalizeToken(d.shortName) === norm ||
			normalizeToken(d.slug) === norm
		) {
			return d.slug;
		}
	}

	if (norm.includes('processual penal') || norm.includes('proc. penal')) {
		return 'direito-processual-penal';
	}
	if (norm.includes('extravagante')) return 'legislacao-extravagante';
	if (norm.includes('penal')) return 'direito-penal';
	if (norm.includes('constitucional')) return 'direito-constitucional';
	if (norm.includes('administrativo')) return 'direito-administrativo';
	if (norm.includes('civil') || norm.includes('empresarial')) return 'direito-civil-empresarial';
	if (norm.includes('estadual')) return 'legislacao-estadual';
	if (norm.includes('medicina')) return 'medicina-legal';
	if (norm.includes('criminologia')) return 'criminologia';
	if (norm.includes('humanos')) return 'direitos-humanos';
	if (norm.includes('tributario')) return 'direito-tributario';
	if (norm.includes('ambiental')) return 'direito-ambiental';

	return null;
}

function parseExcelDateToIso(raw: string | null): string | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
		return trimmed;
	}
	const brMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
	if (brMatch) {
		return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
	}
	const serial = Number(trimmed);
	if (Number.isFinite(serial) && serial >= 20000 && serial <= 90000) {
		// Base Excel 1900 date system (com compensação do bug de 1900-02-29: epoch 1899-12-30)
		const epochMs = Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000;
		const dt = new Date(epochMs);
		const yyyy = dt.getUTCFullYear();
		const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
		const dd = String(dt.getUTCDate()).padStart(2, '0');
		return `${yyyy}-${mm}-${dd}`;
	}
	return null;
}

function parseOptionalNumber(raw: string | null): number | null {
	if (raw == null) return null;
	const trimmed = raw.trim().replace(',', '.');
	if (!trimmed) return null;
	const num = Number(trimmed);
	return Number.isFinite(num) ? Math.round(num) : null;
}

function parseSharedStringsXml(xml: string): string[] {
	const result: string[] = [];
	const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
	let siMatch: RegExpExecArray | null;
	while ((siMatch = siRegex.exec(xml)) !== null) {
		const inner = siMatch[1];
		const parts: string[] = [];
		const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
		let tMatch: RegExpExecArray | null;
		while ((tMatch = tRegex.exec(inner)) !== null) {
			parts.push(unescapeXmlEntities(tMatch[1]));
		}
		result.push(parts.join(''));
	}
	return result;
}

function getAttr(attrs: string, name: string): string | null {
	const regex = new RegExp(`(?:^|\\s)${name}="([^"]*)"`);
	const match = regex.exec(attrs);
	return match ? unescapeXmlEntities(match[1]) : null;
}

function findSessionSheetPath(archive: Record<string, Uint8Array>): string {
	const workbookBytes = archive['xl/workbook.xml'];
	const relsBytes = archive['xl/_rels/workbook.xml.rels'];

	if (workbookBytes && relsBytes) {
		const workbookXml = strFromU8(workbookBytes);
		const relsXml = strFromU8(relsBytes);

		const targetByRelId = new Map<string, string>();
		const relRegex = /<Relationship\b([^>]*?)\/?>/g;
		let relMatch: RegExpExecArray | null;
		while ((relMatch = relRegex.exec(relsXml)) !== null) {
			const id = getAttr(relMatch[1], 'Id');
			const target = getAttr(relMatch[1], 'Target');
			if (id && target) {
				const normalized = target.startsWith('/')
					? target.slice(1)
					: target.startsWith('xl/')
						? target
						: `xl/${target}`;
				targetByRelId.set(id, normalized);
			}
		}

		const sheetRegex = /<sheet\b([^>]*?)\/?>/g;
		let sheetMatch: RegExpExecArray | null;
		let fallbackRelId: string | null = null;
		while ((sheetMatch = sheetRegex.exec(workbookXml)) !== null) {
			const name = getAttr(sheetMatch[1], 'name') ?? '';
			const rId = getAttr(sheetMatch[1], 'r:id') ?? getAttr(sheetMatch[1], 'id');
			if (!rId) continue;
			if (!fallbackRelId) fallbackRelId = rId;

			const normName = normalizeToken(name);
			if (normName === 'registro de sessoes' || normName.includes('sessoes')) {
				const resolved = targetByRelId.get(rId);
				if (resolved && archive[resolved]) {
					return resolved;
				}
			}
		}

		if (fallbackRelId) {
			const fallbackPath = targetByRelId.get(fallbackRelId);
			if (fallbackPath && archive[fallbackPath]) {
				return fallbackPath;
			}
		}
	}

	for (const candidate of [
		'xl/worksheets/sheet4.xml',
		'xl/worksheets/sheet3.xml',
		'xl/worksheets/sheet1.xml'
	]) {
		if (archive[candidate]) return candidate;
	}

	throw new Error('Aba "Registro de Sessões" não encontrada no arquivo .xlsx.');
}

/**
 * Extrai de um arquivo `.xlsx` (como a planilha oficial v41 ou exportação do sistema)
 * todas as linhas preenchidas da aba `Registro de Sessões`.
 */
export function parseImportedXlsxSessionRows(bytes: Uint8Array): ImportedXlsxSessionRow[] {
	const archive = unzipSync(bytes);
	const sharedStrings = archive['xl/sharedStrings.xml']
		? parseSharedStringsXml(strFromU8(archive['xl/sharedStrings.xml']))
		: [];

	const sheetPath = findSessionSheetPath(archive);
	const sheetXml = strFromU8(archive[sheetPath]);

	const extracted: ImportedXlsxSessionRow[] = [];
	const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
	// Distingue células auto-fechadas `<c r="H5" s="63"/>` de células com corpo `<c ...>...</c>`
	const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

	let rowMatch: RegExpExecArray | null;
	while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
		const rowContent = rowMatch[1];
		const cellsByCol = new Map<string, string>();
		let seqCol = 0;

		cellRegex.lastIndex = 0;
		let cellMatch: RegExpExecArray | null;
		while ((cellMatch = cellRegex.exec(rowContent)) !== null) {
			const attrs = cellMatch[1];
			const inner = cellMatch[2];
			const ref = getAttr(attrs, 'r');
			const colLetters = ref ? ref.replace(/\d+/g, '') : colIndexToLetter(seqCol);
			seqCol += 1;

			if (inner === undefined) continue;

			const cellType = getAttr(attrs, 't');
			let value = '';

			if (cellType === 'inlineStr') {
				const tParts: string[] = [];
				const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
				let tm: RegExpExecArray | null;
				while ((tm = tRegex.exec(inner)) !== null) {
					tParts.push(unescapeXmlEntities(tm[1]));
				}
				value = tParts.join('');
			} else {
				const vMatch = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inner);
				if (!vMatch) continue;
				const rawV = unescapeXmlEntities(vMatch[1]);
				if (cellType === 's') {
					const idx = parseInt(rawV, 10);
					value = Number.isFinite(idx) ? (sharedStrings[idx] ?? '') : '';
				} else {
					value = rawV;
				}
			}

			if (value !== '') {
				cellsByCol.set(colLetters, value);
			}
		}

		const dateIso = parseExcelDateToIso(cellsByCol.get('A') ?? null);
		if (!dateIso) continue;

		const blockTitle = (cellsByCol.get('C') ?? '').trim();
		const timeWindow = cellsByCol.get('D')?.trim() ?? null;
		const cycleLabel = cellsByCol.get('E')?.trim() || null;
		const disciplineName = cellsByCol.get('F')?.trim() || null;
		const studyTypeLabel = cellsByCol.get('G')?.trim() || null;
		const minutesStudied = parseOptionalNumber(cellsByCol.get('H') ?? null);
		const questionsResolved = parseOptionalNumber(cellsByCol.get('I') ?? null);
		const questionsCorrect = parseOptionalNumber(cellsByCol.get('J') ?? null);
		const topicLabel = cellsByCol.get('L')?.trim() || null;

		const hasSessionData = Boolean(
			cycleLabel ||
				disciplineName ||
				studyTypeLabel ||
				minutesStudied !== null ||
				questionsResolved !== null ||
				questionsCorrect !== null ||
				topicLabel
		);

		if (!hasSessionData) continue;

		extracted.push({
			date: dateIso,
			blockTitle: blockTitle || 'Bloco 1 (90 min)',
			timeWindow,
			cycleLabel,
			cycleKind: resolveCycleSelection(cycleLabel),
			disciplineName,
			disciplineSlug: resolveDisciplineSlug(disciplineName),
			studyTypeLabel,
			studyType: resolveStudyTypeCode(studyTypeLabel),
			minutesStudied,
			questionsResolved,
			questionsCorrect,
			topicLabel
		});
	}

	return extracted;
}
