<script lang="ts">
	import type { ComputedDisciplineRow } from '@planilhaestudos/shared/domain';
	import { formatHoursDecimalPtBr } from '@planilhaestudos/shared/domain';

	interface Props {
		rows: ComputedDisciplineRow[];
	}

	let { rows }: Props = $props();

	let maxHours = $derived(
		Math.max(10, ...rows.map((r) => Math.max(r.targetNetHours, r.studiedNetHours)))
	);
</script>

<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
	<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
		<div>
			<h3 class="text-sm font-bold tracking-tight text-navy-800 uppercase dark:text-white">
				Meta de Horas Líquidas vs. Horas Estudadas
			</h3>
			<p class="text-xs text-slate-500 dark:text-slate-400">
				Progresso acumulado por disciplina (meta total de 528,00h líquidas)
			</p>
		</div>
		<div class="flex items-center gap-4 text-xs">
			<span class="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
				<span class="h-2.5 w-2.5 rounded-xs bg-slate-200 dark:bg-slate-700"></span>
				Meta Planejada
			</span>
			<span class="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
				<span class="h-2.5 w-2.5 rounded-xs bg-navy-800 dark:bg-amber-500"></span>
				Horas Estudadas
			</span>
		</div>
	</div>

	<div class="space-y-2.5">
		{#each rows as row (row.slug)}
			{@const targetPct = Math.min(100, (row.targetNetHours / maxHours) * 100)}
			{@const studiedPct = Math.min(100, (row.studiedNetHours / maxHours) * 100)}
			<div class="group">
				<div class="mb-1 flex items-center justify-between text-xs">
					<span class="truncate font-medium text-slate-700 dark:text-slate-200">
						{row.shortName}
						<span class="text-[11px] font-normal text-slate-400">
							({row.group === 'nucleo_duro' ? 'ND' : 'Comp'})
						</span>
					</span>
					<span class="tabular-nums font-mono text-slate-600 dark:text-slate-300">
						<strong class="text-navy-800 dark:text-amber-400">
							{formatHoursDecimalPtBr(row.studiedNetHours, 1)}h
						</strong>
						/ {formatHoursDecimalPtBr(row.targetNetHours, 1)}h
					</span>
				</div>
				<div class="relative h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800/70">
					<div
						class="absolute inset-y-0 left-0 rounded-full bg-slate-200/90 transition-all dark:bg-slate-700/80"
						style="width: {targetPct}%"
					></div>
					<div
						class="absolute inset-y-0 left-0 rounded-full bg-navy-800 transition-all dark:bg-amber-500"
						style="width: {studiedPct}%"
					></div>
				</div>
			</div>
		{/each}
	</div>
</div>
