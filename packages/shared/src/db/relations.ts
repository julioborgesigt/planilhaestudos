import { relations } from 'drizzle-orm';
import {
	account,
	editalTopics,
	importExportJobs,
	notebookAttachments,
	notebookEntries,
	planBlockTemplates,
	planCycles,
	planCycleSlots,
	planDisciplines,
	planHolidays,
	revisionItems,
	session,
	studyBlocks,
	studyDays,
	studyPlans,
	user
} from './schema.ts';

export const userRelations = relations(user, ({ many }) => ({
	sessions: many(session),
	accounts: many(account),
	plans: many(studyPlans),
	jobs: many(importExportJobs)
}));

export const studyPlansRelations = relations(studyPlans, ({ one, many }) => ({
	owner: one(user, { fields: [studyPlans.userId], references: [user.id] }),
	disciplines: many(planDisciplines),
	cycles: many(planCycles),
	topics: many(editalTopics),
	holidays: many(planHolidays),
	blockTemplates: many(planBlockTemplates),
	days: many(studyDays),
	blocks: many(studyBlocks),
	notebooks: many(notebookEntries),
	revisions: many(revisionItems)
}));

export const planDisciplinesRelations = relations(planDisciplines, ({ one, many }) => ({
	plan: one(studyPlans, { fields: [planDisciplines.planId], references: [studyPlans.id] }),
	topics: many(editalTopics),
	cycleSlots: many(planCycleSlots),
	blocks: many(studyBlocks),
	notebooks: many(notebookEntries),
	revisions: many(revisionItems)
}));

export const planCyclesRelations = relations(planCycles, ({ one, many }) => ({
	plan: one(studyPlans, { fields: [planCycles.planId], references: [studyPlans.id] }),
	slots: many(planCycleSlots)
}));

export const planCycleSlotsRelations = relations(planCycleSlots, ({ one }) => ({
	cycle: one(planCycles, { fields: [planCycleSlots.cycleId], references: [planCycles.id] }),
	discipline: one(planDisciplines, {
		fields: [planCycleSlots.disciplineId],
		references: [planDisciplines.id]
	})
}));

export const editalTopicsRelations = relations(editalTopics, ({ one, many }) => ({
	plan: one(studyPlans, { fields: [editalTopics.planId], references: [studyPlans.id] }),
	discipline: one(planDisciplines, {
		fields: [editalTopics.disciplineId],
		references: [planDisciplines.id]
	}),
	blocks: many(studyBlocks),
	notebooks: many(notebookEntries)
}));

export const studyDaysRelations = relations(studyDays, ({ one, many }) => ({
	plan: one(studyPlans, { fields: [studyDays.planId], references: [studyPlans.id] }),
	blocks: many(studyBlocks)
}));

export const studyBlocksRelations = relations(studyBlocks, ({ one }) => ({
	plan: one(studyPlans, { fields: [studyBlocks.planId], references: [studyPlans.id] }),
	day: one(studyDays, { fields: [studyBlocks.studyDayId], references: [studyDays.id] }),
	discipline: one(planDisciplines, {
		fields: [studyBlocks.disciplineId],
		references: [planDisciplines.id]
	}),
	topic: one(editalTopics, {
		fields: [studyBlocks.editalTopicId],
		references: [editalTopics.id]
	}),
	notebookEntry: one(notebookEntries, {
		fields: [studyBlocks.id],
		references: [notebookEntries.studyBlockId]
	})
}));

export const notebookEntriesRelations = relations(notebookEntries, ({ one, many }) => ({
	plan: one(studyPlans, { fields: [notebookEntries.planId], references: [studyPlans.id] }),
	discipline: one(planDisciplines, {
		fields: [notebookEntries.disciplineId],
		references: [planDisciplines.id]
	}),
	block: one(studyBlocks, {
		fields: [notebookEntries.studyBlockId],
		references: [studyBlocks.id]
	}),
	topic: one(editalTopics, {
		fields: [notebookEntries.editalTopicId],
		references: [editalTopics.id]
	}),
	attachments: many(notebookAttachments)
}));

export const notebookAttachmentsRelations = relations(notebookAttachments, ({ one }) => ({
	entry: one(notebookEntries, {
		fields: [notebookAttachments.notebookEntryId],
		references: [notebookEntries.id]
	})
}));

export const revisionItemsRelations = relations(revisionItems, ({ one }) => ({
	plan: one(studyPlans, { fields: [revisionItems.planId], references: [studyPlans.id] }),
	discipline: one(planDisciplines, {
		fields: [revisionItems.disciplineId],
		references: [planDisciplines.id]
	}),
	sourceBlock: one(studyBlocks, {
		fields: [revisionItems.sourceBlockId],
		references: [studyBlocks.id]
	}),
	notebookEntry: one(notebookEntries, {
		fields: [revisionItems.notebookEntryId],
		references: [notebookEntries.id]
	})
}));
