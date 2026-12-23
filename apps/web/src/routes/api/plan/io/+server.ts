import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { zipSync, strToU8 } from 'fflate';
import { ulid } from 'ulidx';
import type { RequestHandler } from './$types';
import * as schema from '@planilhaestudos/shared/db/schema';
import { CYCLE_LABELS, STUDY_TYPE_LABELS } from '@planilhaestudos/shared/types';
import { getDbContext } from '$lib/server/db';
import { assertPlanOwnership } from '$lib/server/repos/study-repo';

function xmlEscape(val: string): string {
	return val
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function buildWorksheetXml(rows: (string | number | null)[][]): string {
	const rowXml = rows
		.map((cells, rIdx) => {
			const cols = cells
				.map((v, cIdx) => {
					if (v === null || v === '') return '';
					const colLetter = String.fromCharCode(65 + cIdx);
					const ref = `${colLetter}${rIdx + 1}`;
					if (typeof v === 'number' && Number.isFinite(v)) {
						return `<c r="${ref}"><v>${v}</v></c>`;
					}
					return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(String(v))}</t></is></c>`;
				})
				.join('');
			return `<row r="${rIdx + 1}">${cols}</row>`;
		})
		.join('');

	return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml}</sheetData>
</worksheet>`;
}

/**
 * GET /api/plan/io?planId=...&format=xlsx|html-print
 * Gera exportação instantânea (.xlsx OpenXML ou Caderno Imprimível) e grava cópia auditada no R2.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) error(401, 'Não autenticado');
	const planId = url.searchParams.get('planId') ?? locals.user.activePlanId;
	const format = url.searchParams.get('format') ?? 'xlsx';
	if (!planId) error(400, 'planId ausente');

	const { db } = await getDbContext(locals.d1Bookmark);
	const plan = await assertPlanOwnership(db, locals.user.id, planId);

	if (format === 'backups') {
		try {
			const listed = await env.FILES_R2.list({ prefix: 'backups/', limit: 30 });
			const items = listed.objects
				.map((o) => ({
					key: o.key,
					size: o.size,
					uploaded: o.uploaded.toISOString()
				}))
				.sort((a, b) => b.uploaded.localeCompare(a.uploaded));
			return Response.json({ items });
		} catch {
			return Response.json({ items: [] });
		}
	}

	const [disciplines, days, blocks, notebooks, topics] = await Promise.all([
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
		db
			.select()
			.from(schema.notebookEntries)
			.where(eq(schema.notebookEntries.planId, planId))
			.orderBy(asc(schema.notebookEntries.studyDate)),
		db
			.select()
			.from(schema.editalTopics)
			.where(eq(schema.editalTopics.planId, planId))
			.orderBy(asc(schema.editalTopics.sortOrder))
	]);

	const discMap = new Map(disciplines.map((d) => [d.id, d]));
	const topicMap = new Map(topics.map((t) => [t.id, t]));

	if (format === 'html-print') {
		const sections = disciplines
			.map((d) => {
				const entries = notebooks.filter((n) => n.disciplineId === d.id);
				if (entries.length === 0) return '';
				return `<section style="page-break-inside:avoid;margin-bottom:28px;">
					<h2 style="background:#1B365D;color:#fff;padding:8px 14px;border-radius:6px;">${xmlEscape(d.name)} (${entries.length} anotações)</h2>
					${entries
						.map(
							(e) => `<article style="border:1px solid #cbd5e1;border-radius:6px;padding:12px;margin:10px 0;">
						<div style="font-weight:700;color:#1B365D;">${xmlEscape(e.studyDate)} — ${xmlEscape(e.topicText)}</div>
						${e.leiSecaArticles ? `<p><strong>Lei Seca:</strong> ${xmlEscape(e.leiSecaArticles)}</p>` : ''}
						${e.jurisprudencia ? `<p><strong>Jurisprudência STF/STJ:</strong> ${xmlEscape(e.jurisprudencia)}</p>` : ''}
						${e.summaryNotes ? `<p><strong>Resumo:</strong> ${xmlEscape(e.summaryNotes)}</p>` : ''}
						${e.doubtsAttention ? `<p style="color:#b91c1c;"><strong>Pontos de Atenção:</strong> ${xmlEscape(e.doubtsAttention)}</p>` : ''}
					</article>`
						)
						.join('')}
				</section>`;
			})
			.join('');

		const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Caderno de Revisão — ${xmlEscape(plan.name)}</title></head>
		<body style="font-family:Inter,system-ui,sans-serif;max-width:900px;margin:24px auto;color:#0f172a;">
			<h1 style="color:#1B365D;border-bottom:3px solid #1B365D;padding-bottom:8px;">${xmlEscape(plan.name)} — Apostila Geral de Cadernos</h1>
			<p>Gerado na borda Cloudflare. Use <strong>Ctrl+P / Salvar como PDF</strong> para impressão limpa.</p>
			${sections || '<p>Nenhuma anotação registrada nos cadernos ainda.</p>'}
		</body></html>`;

		return new Response(html, {
			status: 200,
			headers: { 'Content-Type': 'text/html; charset=utf-8' }
		});
	}

	// Calcula métricas globais por disciplina respeitando a regra da planilha (disciplineId obrigatório)
	const totalPlannedNet = days.reduce((s, d) => s + d.netTargetMinutes, 0) / 60;
	const totalPlannedGross = days.reduce((s, d) => s + d.grossTargetMinutes, 0) / 60;
	const countedBlocks = blocks.filter((b) => Boolean(b.disciplineId));
	const totalStudiedNet = countedBlocks.reduce((s, b) => s + (b.minutesStudied ?? 0), 0) / 60;
	const totalQuestions = blocks.reduce((s, b) => s + (b.questionsResolved ?? 0), 0);
	const totalCorrect = blocks.reduce((s, b) => s + (b.questionsCorrect ?? 0), 0);
	const totalExamQuestions = disciplines.reduce((s, d) => s + d.examQuestions, 0) || 1;
	const totalCycleHours = disciplines.reduce((s, d) => s + d.hoursPerCycle, 0) || 1;

	const dashboardRows: (string | number | null)[][] = [
		[plan.name, `Banca ${plan.examBoard}`, `Fuso ${plan.timezone}`, `Pomodoro ${plan.pomodoroStudyMin}/${plan.pomodoroBreakMin}`],
		['Período', `${plan.startDate} a ${plan.endDate}`, 'Dias', days.length],
		['Horas Brutas Planejadas', Number(totalPlannedGross.toFixed(2)), 'Horas Líquidas Planejadas', Number(totalPlannedNet.toFixed(2))],
		['Horas Líquidas Estudadas', Number(totalStudiedNet.toFixed(2)), '% Concluído', totalPlannedNet > 0 ? Number(((totalStudiedNet / totalPlannedNet) * 100).toFixed(2)) : 0],
		['Questões Resolvidas', totalQuestions, 'Acertos', totalCorrect, '% Acerto Geral', totalQuestions > 0 ? Number(((totalCorrect / totalQuestions) * 100).toFixed(1)) : 0],
		[],
		['Disciplina', 'Grupo', 'Questões na Prova', 'Peso (%)', 'Horas/Ciclo', 'Meta Líq. (h)', 'Estudadas (h)', 'Resolvidas', 'Acertos', '% Acerto'],
		...disciplines.map((d) => {
			const dbBlocks = blocks.filter((b) => b.disciplineId === d.id);
			const studied = dbBlocks.reduce((s, b) => s + (b.minutesStudied ?? 0), 0) / 60;
			const q = dbBlocks.reduce((s, b) => s + (b.questionsResolved ?? 0), 0);
			const c = dbBlocks.reduce((s, b) => s + (b.questionsCorrect ?? 0), 0);
			return [
				d.name,
				d.group === 'nucleo_duro' ? 'Núcleo Duro' : 'Complementares',
				d.examQuestions,
				Number(((d.examQuestions / totalExamQuestions) * 100).toFixed(1)),
				d.hoursPerCycle,
				Number(((d.hoursPerCycle / totalCycleHours) * totalPlannedNet).toFixed(2)),
				Number(studied.toFixed(2)),
				q,
				c,
				q > 0 ? Number(((c / q) * 100).toFixed(1)) : 0
			];
		})
	];

	// Gera arquivo OpenXML .xlsx nativo em memória com fflate
	const cronogramaRows: (string | number | null)[][] = [
		['Dia #', 'Data', 'Dia da Semana', 'Tipo de Dia', 'Meta Bruta (h)', 'Meta Líquida (h)'],
		...days.map((d) => [
			d.dayNumber,
			d.date,
			d.weekdayName,
			d.label,
			Number((d.grossTargetMinutes / 60).toFixed(2)),
			Number((d.netTargetMinutes / 60).toFixed(2))
		])
	];

	const sessoesRows: (string | number | null)[][] = [
		[
			'Data',
			'Bloco do Dia',
			'Horário',
			'Ciclo',
			'Disciplina',
			'Tipo de Estudo',
			'Tempo Líquido (min)',
			'Questões',
			'Acertos',
			'% Acerto',
			'Assunto / Tópico',
			'Observação / Revisão'
		],
		...blocks.map((b) => {
			const resolvedTopic = b.topicFreeText || (b.editalTopicId ? (topicMap.get(b.editalTopicId)?.label ?? '') : '');
			const acc = b.questionsResolved && b.questionsResolved > 0 ? (b.questionsCorrect ?? 0) / b.questionsResolved : null;
			return [
				b.date,
				b.title,
				`${b.startTime} – ${b.endTime}`,
				b.cycleKind ? CYCLE_LABELS[b.cycleKind] : '',
				b.disciplineId ? (discMap.get(b.disciplineId)?.name ?? '') : '',
				b.studyType ? STUDY_TYPE_LABELS[b.studyType] : '',
				b.minutesStudied,
				b.questionsResolved,
				b.questionsCorrect,
				acc !== null ? Number((acc * 100).toFixed(1)) : '',
				resolvedTopic,
				acc !== null && acc < plan.reviewThreshold ? 'Realizar mais questões do referido tema' : ''
			];
		})
	];

	const cadernosRows: (string | number | null)[][] = [
		[
			'Data',
			'Disciplina',
			'Assunto / Tópico',
			'Lei Seca',
			'Jurisprudência STF/STJ',
			'Resumo',
			'Dúvidas',
			'Revisado?'
		],
		...notebooks.map((n) => [
			n.studyDate,
			discMap.get(n.disciplineId)?.name ?? '',
			n.topicText,
			n.leiSecaArticles,
			n.jurisprudencia,
			n.summaryNotes,
			n.doubtsAttention,
			n.reviewStatus
		])
	];

	const editalRows: (string | number | null)[][] = [
		['Disciplina', 'Tópico do Edital', 'Teoria', 'Lei Seca', 'Jurisprudência', 'Questões'],
		...topics.map((t) => [
			discMap.get(t.disciplineId)?.name ?? '',
			t.label,
			t.theoryCompleted ? 'Sim' : 'Não',
			t.leiSecaCompleted ? 'Sim' : 'Não',
			t.jurisCompleted ? 'Sim' : 'Não',
			t.questionsCompleted ? 'Sim' : 'Não'
		])
	];

	const files: Record<string, Uint8Array> = {
		'[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet4.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet5.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`),
		'_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`),
		'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Dashboard" sheetId="1" r:id="rId1"/>
    <sheet name="Cronograma Diario" sheetId="2" r:id="rId2"/>
    <sheet name="Registro de Sessoes" sheetId="3" r:id="rId3"/>
    <sheet name="Cadernos Consolidados" sheetId="4" r:id="rId4"/>
    <sheet name="Edital Verticalizado" sheetId="5" r:id="rId5"/>
  </sheets>
</workbook>`),
		'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet4.xml"/>
  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet5.xml"/>
</Relationships>`),
		'xl/worksheets/sheet1.xml': strToU8(buildWorksheetXml(dashboardRows)),
		'xl/worksheets/sheet2.xml': strToU8(buildWorksheetXml(cronogramaRows)),
		'xl/worksheets/sheet3.xml': strToU8(buildWorksheetXml(sessoesRows)),
		'xl/worksheets/sheet4.xml': strToU8(buildWorksheetXml(cadernosRows)),
		'xl/worksheets/sheet5.xml': strToU8(buildWorksheetXml(editalRows))
	};

	const zipped = zipSync(files, { level: 6 });
	const jobId = ulid();
	const r2Key = `exports/${locals.user.id}/${jobId}-plano-pcpe.xlsx`;

	await env.FILES_R2.put(r2Key, zipped, {
		httpMetadata: {
			contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
		}
	});

	await db.insert(schema.importExportJobs).values({
		id: jobId,
		userId: locals.user.id,
		planId: plan.id,
		kind: 'xlsx_export',
		status: 'completed',
		r2OutputKey: r2Key
	});

	return new Response(zipped.buffer as ArrayBuffer, {
		status: 200,
		headers: {
			'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
			'Content-Disposition': `attachment; filename="Plano_Estudos_PCPE_Export.xlsx"`
		}
	});
};

/**
 * POST /api/plan/io — Recebe upload de planilha .xlsx, grava no Cloudflare R2
 * e dispara o Cloudflare Workflow durável `IMPORT_WORKFLOW`.
 */
export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Não autenticado');

	const formData = await request.formData();
	const file = formData.get('file');
	const planName = String(formData.get('planName') ?? '').trim() || undefined;

	if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.xlsx')) {
		return Response.json({ error: 'Envie um arquivo .xlsx válido.' }, { status: 400 });
	}

	const bytes = await file.arrayBuffer();
	const jobId = ulid();
	const r2Key = `users/${locals.user.id}/imports/${jobId}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

	await env.FILES_R2.put(r2Key, bytes, {
		httpMetadata: {
			contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
		}
	});

	const { db } = await getDbContext(locals.d1Bookmark);
	let workflowInstanceId: string | null = null;
	let status: 'queued' | 'running' = 'queued';

	try {
		const instance = await env.IMPORT_WORKFLOW.create({
			id: `imp_${jobId.toLowerCase()}`,
			params: {
				jobId,
				userId: locals.user.id,
				r2Key,
				planName
			}
		});
		workflowInstanceId = instance.id;
		status = 'running';
	} catch {
		// Se executado em vite dev single-worker sem workflow daemon, registra job em fila
	}

	await db.insert(schema.importExportJobs).values({
		id: jobId,
		userId: locals.user.id,
		planId: locals.user.activePlanId,
		kind: 'xlsx_import',
		status,
		r2InputKey: r2Key,
		workflowInstanceId
	});

	return Response.json({
		ok: true,
		jobId,
		r2Key,
		workflowInstanceId,
		status
	});
};
