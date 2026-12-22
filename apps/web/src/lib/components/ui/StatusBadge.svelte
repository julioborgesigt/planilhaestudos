<script lang="ts">
	import {
		AGENDA_STATUS_LABELS,
		DAY_STATUS_LABELS,
		type AccuracyBand,
		type AgendaBlockStatus,
		type StudyDayStatus
	} from '@planilhaestudos/shared/types';
	import { formatPercentPtBr } from '@planilhaestudos/shared/domain';

	interface Props {
		kind: 'agenda' | 'day' | 'accuracy';
		agendaStatus?: AgendaBlockStatus;
		dayStatus?: StudyDayStatus;
		accuracy?: number | null;
		band?: AccuracyBand;
	}

	let { kind, agendaStatus, dayStatus, accuracy = null, band = 'neutral' }: Props = $props();

	const agendaClasses: Record<AgendaBlockStatus, string> = {
		concluido:
			'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
		parcial:
			'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
		em_execucao:
			'bg-blue-100 text-blue-800 border-blue-300 animate-pulse dark:bg-blue-950/70 dark:text-blue-300 dark:border-blue-700',
		pendente_atrasado:
			'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
		agendado:
			'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700'
	};

	const dayClasses: Record<StudyDayStatus, string> = {
		concluido:
			'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
		parcial:
			'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
		pendente:
			'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700'
	};

	const accuracyClasses: Record<AccuracyBand, string> = {
		good: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
		warning:
			'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
		critical:
			'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
		neutral:
			'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800/60 dark:text-slate-400 dark:border-slate-700'
	};
</script>

{#if kind === 'agenda' && agendaStatus}
	<span
		class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap {agendaClasses[
			agendaStatus
		]}"
	>
		{#if agendaStatus === 'em_execucao'}
			<span class="h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-blue-400"></span>
		{/if}
		{AGENDA_STATUS_LABELS[agendaStatus]}
	</span>
{:else if kind === 'day' && dayStatus}
	<span
		class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap {dayClasses[
			dayStatus
		]}"
	>
		{DAY_STATUS_LABELS[dayStatus]}
	</span>
{:else}
	<span
		class="tabular-nums inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap {accuracyClasses[
			band
		]}"
	>
		{formatPercentPtBr(accuracy, 1)}
	</span>
{/if}
