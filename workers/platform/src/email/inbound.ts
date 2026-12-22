import { and, asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import PostalMime from 'postal-mime';
import { ulid } from 'ulidx';
import { ensureD1Schema } from '@planilhaestudos/shared/db/migrate';
import * as schema from '@planilhaestudos/shared/db/schema';
import { getLocalClock } from '@planilhaestudos/shared/domain';

/**
 * Captura informativos jurídicos (STF/STJ) enviados por e-mail via Cloudflare Email Routing:
 * Formato suportado: `caderno+<inboundToken>+<disciplineSlug>@estudos-pcpe.app`
 * ou `caderno+<disciplineSlug>@estudos-pcpe.app` (autenticando pelo remetente `message.from`).
 */
export async function handleInboundEmail(
	message: ForwardableEmailMessage,
	env: Env
): Promise<{ createdEntryId: string | null }> {
	await ensureD1Schema(env.DB);
	const db = drizzle(env.DB, { schema });

	const rawBuf = await new Response(message.raw).arrayBuffer();
	const parsed = await PostalMime.parse(rawBuf);

	const localPart = (message.to.split('@')[0] ?? '').toLowerCase();
	const segments = localPart.split('+');
	// Ex: ["caderno", "nb_xxx", "direito-penal"] ou ["caderno", "direito-penal"]
	let tokenCandidate: string | null = null;
	let slugCandidate: string | null = null;

	if (segments.length >= 3) {
		tokenCandidate = segments[1];
		slugCandidate = segments[2];
	} else if (segments.length === 2) {
		slugCandidate = segments[1];
	}

	let [owner] = tokenCandidate
		? await db
				.select()
				.from(schema.user)
				.where(eq(schema.user.inboundNotebookToken, tokenCandidate))
				.limit(1)
		: [];

	if (!owner && message.from) {
		[owner] = await db
			.select()
			.from(schema.user)
			.where(eq(schema.user.email, message.from.trim().toLowerCase()))
			.limit(1);
	}

	if (!owner || !owner.activePlanId) {
		return { createdEntryId: null };
	}

	const disciplines = await db
		.select()
		.from(schema.planDisciplines)
		.where(eq(schema.planDisciplines.planId, owner.activePlanId))
		.orderBy(asc(schema.planDisciplines.sortOrder));

	if (disciplines.length === 0) return { createdEntryId: null };

	const targetDiscipline =
		(slugCandidate ? disciplines.find((d) => d.slug === slugCandidate) : undefined) ??
		disciplines[0];

	const clock = getLocalClock(new Date(), owner.timezone || 'America/Recife');
	const bodyText = (parsed.text || parsed.html?.replace(/<[^>]+>/g, ' ') || '').trim();
	const entryId = ulid();

	await db.insert(schema.notebookEntries).values({
		id: entryId,
		planId: owner.activePlanId,
		disciplineId: targetDiscipline.id,
		studyDate: clock.todayIso,
		topicText: (parsed.subject || 'Informativo Capturado por E-mail').slice(0, 280),
		studyType: 'jurisprudencia',
		leiSecaArticles: '',
		jurisprudencia: bodyText.slice(0, 14000),
		summaryNotes: `Capturado automaticamente via Cloudflare Email Routing de ${message.from}.`,
		doubtsAttention: '',
		reviewStatus: 'em_revisao',
		sourceChannel: 'inbound_email'
	});

	await env.JOBS_QUEUE.send({
		type: 'INDEX_NOTEBOOK_VECTOR',
		entryId,
		planId: owner.activePlanId,
		userId: owner.id
	});

	// Garante presença na fila de revisão
	const [existingPlan] = await db
		.select({ id: schema.studyPlans.id })
		.from(schema.studyPlans)
		.where(and(eq(schema.studyPlans.id, owner.activePlanId), eq(schema.studyPlans.userId, owner.id)))
		.limit(1);

	if (existingPlan) {
		await db.insert(schema.revisionItems).values({
			id: ulid(),
			planId: owner.activePlanId,
			disciplineId: targetDiscipline.id,
			notebookEntryId: entryId,
			topicLabel: (parsed.subject || 'Informativo STF/STJ').slice(0, 280),
			reason: 'manual_flag',
			dueDate: clock.todayIso,
			stage: 1,
			status: 'pending'
		});
	}

	return { createdEntryId: entryId };
}
