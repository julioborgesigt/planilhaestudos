<script lang="ts">
	import type { ComputedDayScheduleRow } from '@planilhaestudos/shared/domain';
	import { formatHoursDecimalPtBr, formatIsoToBrDate } from '@planilhaestudos/shared/domain';

	interface Props {
		days: ComputedDayScheduleRow[];
	}

	let { days }: Props = $props();

	let weeks = $derived.by(() => {
		const grouped: ComputedDayScheduleRow[][] = [];
		for (let i = 0; i < days.length; i += 7) {
			grouped.push(days.slice(i, i + 7));
		}
		return grouped;
	});

	function cellColor(day: ComputedDayScheduleRow): string {
		if (day.realizedNetHours <= 0) {
			return 'bg-slate-100 border-slate-200 dark:bg-slate-800/80 dark:border-slate-700/80';
		}
		const ratio = day.netTargetHours > 0 ? day.realizedNetHours / day.netTargetHours : 0;
		if (ratio >= 0.99) {
			return 'bg-emerald-600 border-emerald-700 text-white';
		}
		if (ratio >= 0.5) {
			return 'bg-emerald-400 border-emerald-500 text-emerald-950';
		}
		return 'bg-amber-300 border-amber-400 text-amber-950';
	}
</script>

<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
	<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
		<div>
			<h3 class="text-sm font-bold tracking-tight text-navy-800 uppercase dark:text-white">
				Mapa de Consistência — 84 Dias (12 Semanas)
			</h3>
			<p class="text-xs text-slate-500 dark:text-slate-400">
				Clique em qualquer dia para abrir diretamente na Estação de Estudo
			</p>
		</div>
		<div class="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
			<span>0h</span>
			<span class="h-3 w-3 rounded-xs border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"></span>
			<span class="h-3 w-3 rounded-xs bg-amber-300"></span>
			<span class="h-3 w-3 rounded-xs bg-emerald-400"></span>
			<span class="h-3 w-3 rounded-xs bg-emerald-600"></span>
			<span>100% Meta</span>
		</div>
	</div>

	<div class="overflow-x-auto pb-1">
		<div class="inline-flex gap-2">
			{#each weeks as week, wIdx (wIdx)}
				<div class="flex flex-col items-center gap-1">
					<span class="font-mono text-[10px] font-semibold text-slate-400">S{wIdx + 1}</span>
					{#each week as day (day.date)}
						<a
							href="/hoje?data={day.date}"
							class="flex h-6 w-7 items-center justify-center rounded border text-[10px] font-semibold transition-transform hover:scale-110 {cellColor(
								day
							)}"
							title="Dia #{day.dayNumber} ({formatIsoToBrDate(day.date)} - {day.label}): {formatHoursDecimalPtBr(
								day.realizedNetHours
							)}h / {formatHoursDecimalPtBr(day.netTargetHours)}h"
						>
							{day.dayNumber}
						</a>
					{/each}
				</div>
			{/each}
		</div>
	</div>
</div>
