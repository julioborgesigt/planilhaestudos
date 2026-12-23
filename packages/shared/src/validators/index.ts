import * as v from 'valibot';

export const CycleSelectionSchema = v.picklist(['nucleo_duro', 'complementares', 'simulado']);

export const StudyTypeCodeSchema = v.picklist([
	'teoria',
	'lei_seca',
	'jurisprudencia',
	'questoes',
	'teoria_questoes',
	'lei_seca_questoes',
	'revisao',
	'simulado'
]);

export const NotebookReviewStatusSchema = v.picklist(['sim', 'nao', 'em_revisao']);

export const DayKindSchema = v.picklist(['weekday', 'saturday', 'sunday', 'holiday']);

export const IsoDateSchema = v.pipe(
	v.string(),
	v.regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de data esperado: YYYY-MM-DD')
);

export const TimeHhMmSchema = v.pipe(
	v.string(),
	v.regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato de hora esperado: HH:MM')
);

export const UpdateStudyBlockSchema = v.pipe(
	v.object({
		blockId: v.pipe(v.string(), v.minLength(1)),
		cycleKind: v.nullish(CycleSelectionSchema),
		disciplineId: v.nullish(v.string()),
		studyType: v.nullish(StudyTypeCodeSchema),
		minutesStudied: v.nullish(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(720))),
		questionsResolved: v.nullish(
			v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1000))
		),
		questionsCorrect: v.nullish(
			v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1000))
		),
		editalTopicId: v.nullish(v.string()),
		topicFreeText: v.nullish(v.pipe(v.string(), v.maxLength(300))),
		manualObservation: v.nullish(v.pipe(v.string(), v.maxLength(1000)))
	}),
	v.check(
		(input) => {
			// Cascata da planilha: Disciplina e Tipo de Estudo exigem Ciclo selecionado
			if ((input.disciplineId || input.studyType) && !input.cycleKind) {
				return false;
			}
			return true;
		},
		'Selecione o Ciclo antes de preencher a Disciplina ou o Tipo de Estudo.'
	),
	v.check(
		(input) => {
			if (
				input.questionsCorrect != null &&
				input.questionsResolved != null &&
				input.questionsCorrect > input.questionsResolved
			) {
				return false;
			}
			if (input.questionsCorrect != null && input.questionsCorrect > 0 && !input.questionsResolved) {
				return false;
			}
			return true;
		},
		'O número de acertos não pode ser maior que o total de questões resolvidas.'
	)
);

export type UpdateStudyBlockInput = v.InferOutput<typeof UpdateStudyBlockSchema>;

export const AutoAllocateDayBlocksSchema = v.object({
	planId: v.pipe(v.string(), v.minLength(1)),
	date: IsoDateSchema,
	onlyEmptyBlocks: v.optional(v.boolean(), true)
});

export const CreateExtraBlockSchema = v.object({
	planId: v.pipe(v.string(), v.minLength(1)),
	date: IsoDateSchema,
	title: v.pipe(v.string(), v.minLength(2), v.maxLength(80)),
	plannedMinutes: v.picklist([45, 90]),
	startTime: TimeHhMmSchema,
	endTime: TimeHhMmSchema
});

export const UpdateStudyDaySchema = v.object({
	dayId: v.pipe(v.string(), v.minLength(1)),
	kind: DayKindSchema,
	label: v.pipe(v.string(), v.minLength(2), v.maxLength(80)),
	grossTargetMinutes: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1080)),
	dailyNotes: v.nullish(v.pipe(v.string(), v.maxLength(1000)))
});

export const UpsertNotebookEntrySchema = v.object({
	entryId: v.optional(v.string()),
	planId: v.pipe(v.string(), v.minLength(1)),
	disciplineId: v.pipe(v.string(), v.minLength(1)),
	studyBlockId: v.nullish(v.string()),
	editalTopicId: v.nullish(v.string()),
	studyDate: IsoDateSchema,
	topicText: v.pipe(v.string(), v.minLength(1), v.maxLength(300)),
	studyType: v.nullish(StudyTypeCodeSchema),
	leiSecaArticles: v.optional(v.pipe(v.string(), v.maxLength(10000)), ''),
	jurisprudencia: v.optional(v.pipe(v.string(), v.maxLength(15000)), ''),
	summaryNotes: v.optional(v.pipe(v.string(), v.maxLength(30000)), ''),
	doubtsAttention: v.optional(v.pipe(v.string(), v.maxLength(10000)), ''),
	reviewStatus: v.optional(NotebookReviewStatusSchema, 'nao')
});

export type UpsertNotebookEntryInput = v.InferOutput<typeof UpsertNotebookEntrySchema>;

export const ToggleEditalTopicSchema = v.object({
	topicId: v.pipe(v.string(), v.minLength(1)),
	field: v.picklist([
		'theoryCompleted',
		'leiSecaCompleted',
		'jurisCompleted',
		'questionsCompleted'
	]),
	value: v.boolean()
});

export const UpdateDisciplineWeightSchema = v.object({
	disciplineId: v.pipe(v.string(), v.minLength(1)),
	examQuestions: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(200)),
	hoursPerCycle: v.pipe(v.number(), v.minValue(0.5), v.maxValue(20))
});

export const CompleteRevisionItemSchema = v.object({
	revisionId: v.pipe(v.string(), v.minLength(1)),
	action: v.picklist(['complete_and_advance', 'dismiss']),
	drillQuestions: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
	drillCorrect: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0)))
});

export const SemanticSearchQuerySchema = v.object({
	planId: v.pipe(v.string(), v.minLength(1)),
	query: v.pipe(v.string(), v.minLength(2), v.maxLength(300)),
	disciplineSlug: v.optional(v.string()),
	topK: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(20)), 8)
});

export const CoachGenerateDrillSchema = v.object({
	planId: v.pipe(v.string(), v.minLength(1)),
	disciplineSlug: v.pipe(v.string(), v.minLength(1)),
	topicLabel: v.pipe(v.string(), v.minLength(2), v.maxLength(300)),
	count: v.optional(v.pipe(v.number(), v.integer(), v.minValue(3), v.maxValue(10)), 5)
});

export const CreatePlanFromTemplateSchema = v.object({
	name: v.optional(
		v.pipe(v.string(), v.minLength(3), v.maxLength(140)),
		'Plano de Estudos — Delegado PCPE (84 Dias)'
	),
	startDate: v.optional(IsoDateSchema, '2026-12-20'),
	timezone: v.optional(v.string(), 'America/Recife'),
	includeExampleSessions: v.optional(v.boolean(), false)
});

export const DeleteStudyBlockSchema = v.object({
	blockId: v.pipe(v.string(), v.minLength(1))
});

export const DeleteNotebookEntrySchema = v.object({
	entryId: v.pipe(v.string(), v.minLength(1))
});

export const DeleteNotebookAttachmentSchema = v.object({
	attachmentId: v.pipe(v.string(), v.minLength(1))
});

export const UpdatePlanSettingsSchema = v.object({
	planId: v.pipe(v.string(), v.minLength(1)),
	pomodoroStudyMin: v.pipe(v.number(), v.integer(), v.minValue(15), v.maxValue(120)),
	pomodoroBreakMin: v.pipe(v.number(), v.integer(), v.minValue(5), v.maxValue(60)),
	reviewThreshold: v.pipe(v.number(), v.minValue(0.3), v.maxValue(0.95)),
	timezone: v.pipe(v.string(), v.minLength(3), v.maxLength(64))
});

export const UpdateCycleSlotSchema = v.object({
	slotId: v.pipe(v.string(), v.minLength(1)),
	durationMinutes: v.pipe(v.number(), v.integer(), v.minValue(15), v.maxValue(360)),
	suggestedFocus: v.pipe(v.string(), v.minLength(2), v.maxLength(200))
});

export const ResetCycleCursorSchema = v.object({
	cycleId: v.pipe(v.string(), v.minLength(1)),
	currentSlotOrder: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(50))
});

export const AppendDrillMistakesSchema = v.object({
	planId: v.pipe(v.string(), v.minLength(1)),
	disciplineSlug: v.pipe(v.string(), v.minLength(1)),
	topicLabel: v.pipe(v.string(), v.minLength(2), v.maxLength(300)),
	notesText: v.pipe(v.string(), v.minLength(2), v.maxLength(10000))
});

