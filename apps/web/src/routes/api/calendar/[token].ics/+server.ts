import { error } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import * as schema from '@planilhaestudos/shared/db/schema';
import { CYCLE_LABELS, STUDY_TYPE_LABELS } from '@planilhaestudos/shared/types';
import { getDbContext } from '$lib/server/db';

function escapeIcsText(value: string): string {
	return value
		.replace(/\\/g, '\\\\')
		.replace(/;/g, '\\;')
		.replace(/,/g, '\\,')
		.replace(/\r?\n/g, '\\n');
}

function toIcsLocalDateTime(isoDate: string, hhmm: string): string {
	const d = isoDate.replace(/-/g, '');
	const t = hhmm.replace(':', '') + '00';
	return `${d}T${t}`;
}

export const GET: RequestHandler = async ({ params }) => {
	const rawToken = params.token.replace(/\.ics$/i, '');
	const { db } = await getDbContext();

	const [owner] = await db
		.select()
		.from(schema.user)
		.where(eq(schema.user.calendarFeedToken, rawToken))
		.limit(1);

	if (!owner || !owner.activePlanId) {
		error(404, 'Feed de calendário não encontrado.');
	}

	const [plan] = await db
		.select()
		.from(schema.studyPlans)
		.where(eq(schema.studyPlans.id, owner.activePlanId))
		.limit(1);

	if (!plan) error(404, 'Plano ativo não encontrado.');

	const [disciplines, blocks] = await Promise.all([
		db.select().from(schema.planDisciplines).where(eq(schema.planDisciplines.planId, plan.id)),
		db
			.select()
			.from(schema.studyBlocks)
			.where(eq(schema.studyBlocks.planId, plan.id))
			.orderBy(asc(schema.studyBlocks.date), asc(schema.studyBlocks.sortOrder))
	]);

	const discMap = new Map(disciplines.map((d) => [d.id, d]));
	const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

	const lines: string[] = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//Operacao PCPE 84 Dias//Cloudflare Edge//PT-BR',
		'CALSCALE:GREGORIAN',
		'METHOD:PUBLISH',
		`X-WR-CALNAME:${escapeIcsText(plan.name)}`,
		`X-WR-TIMEZONE:${plan.timezone}`
	];

	for (const b of blocks) {
		const disc = b.disciplineId ? discMap.get(b.disciplineId) : null;
		const summary = disc ? `[PCPE] ${disc.shortName} — ${b.title}` : `[PCPE] ${b.title}`;
		const details: string[] = [
			`Bloco: ${b.title} (Pomodoro 45/15)`,
			b.cycleKind ? `Ciclo: ${CYCLE_LABELS[b.cycleKind]}` : 'Ciclo: A definir',
			disc ? `Disciplina: ${disc.name}` : 'Disciplina: A definir',
			b.studyType ? `Tipo: ${STUDY_TYPE_LABELS[b.studyType]}` : '',
			b.topicFreeText ? `Tópico: ${b.topicFreeText}` : '',
			b.minutesStudied ? `Estudado: ${b.minutesStudied} min líquidos` : ''
		].filter(Boolean);

		lines.push(
			'BEGIN:VEVENT',
			`UID:${b.id}@pcpe.estudos.app`,
			`DTSTAMP:${dtStamp}`,
			`DTSTART;TZID=${plan.timezone}:${toIcsLocalDateTime(b.date, b.startTime)}`,
			`DTEND;TZID=${plan.timezone}:${toIcsLocalDateTime(b.date, b.endTime)}`,
			`SUMMARY:${escapeIcsText(summary)}`,
			`DESCRIPTION:${escapeIcsText(details.join('\n'))}`,
			'END:VEVENT'
		);
	}

	lines.push('END:VCALENDAR');

	return new Response(lines.join('\r\n'), {
		status: 200,
		headers: {
			'Content-Type': 'text/calendar; charset=utf-8',
			'Content-Disposition': 'inline; filename="agenda-pcpe-84dias.ics"',
			'Cache-Control': 'private, max-age=300'
		}
	});
};
