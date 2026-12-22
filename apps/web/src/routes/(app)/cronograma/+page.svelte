<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { CalendarDays, Edit3 } from '@lucide/svelte';
	import { formatHoursDecimalPtBr, formatIsoToBrDate } from '@planilhaestudos/shared/domain';
	import type { DayKind } from '@planilhaestudos/shared/types';
	import type { PageData } from './$types';
	import StatusBadge from '$lib/components/ui/StatusBadge.svelte';
	import { updateStudyDayCommand } from '$lib/remote/blocks.remote';

	let { data }: { data: PageData } = $props();
	let a = $derived(data.analytics);

	let editingDayId = $state<string | null>(null);
	let editKind = $state<DayKind>('weekday');
	let editLabel = $state('Dia Útil');
	let editGrossHours = $state(7);

	function openEdit(day: (typeof a.dailyRows)[number]) {
		editingDayId = day.id ?? null;
		editKind = day.kind;
		editLabel = day.label;
		editGrossHours = day.grossTargetHours;
	}

	async function saveDayEdit(dayId: string) {
		await updateStudyDayCommand({
			dayId,
			kind: editKind,
			label: editLabel,
			grossTargetMinutes: Math.round(editGrossHours * 60)
		});
		editingDayId = null;
		await invalidateAll();
	}
</script>

<svelte:head>
	<title>Cronograma Diário (84 Dias) — Operação PCPE</title>
</svelte:head>

<div class="space-y-4">
	<header class="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
		<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
			<CalendarDays class="h-4 w-4" />
			<span class="text-xs font-extrabold uppercase">Aba 3 — Cronograma Diário</span>
		</div>
		<h1 class="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
			Cronograma Diário — {a.preparationDays} Dias ({formatIsoToBrDate(data.plan.startDate)} a {formatIsoToBrDate(
				data.plan.endDate
			)})
		</h1>
		<p class="text-xs text-slate-500 dark:text-slate-400">
			Pomodoro 45/15: Meta Líquida = Meta Bruta × (45/60). Sáb/Feriados: 12h brutas (9,00h líq.) | Dom: 10h brutas (7,50h líq.) | Seg–Sex: 7h brutas (5,25h líq.).
		</p>
	</header>

	<div class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
		<div class="overflow-x-auto">
			<table class="w-full text-left text-xs">
				<thead class="bg-navy-800 text-[11px] font-bold text-white uppercase dark:bg-slate-800">
					<tr>
						<th class="px-3 py-3">Dia #</th>
						<th class="px-3 py-3">Data</th>
						<th class="px-3 py-3">Dia da Semana</th>
						<th class="px-3 py-3">Tipo de Dia</th>
						<th class="px-3 py-3 text-right">Meta Bruta</th>
						<th class="px-3 py-3 text-right">Meta Líquida</th>
						<th class="px-3 py-3 text-right">Horas Líq. Realizadas</th>
						<th class="px-3 py-3 text-right">Saldo Líq.</th>
						<th class="px-3 py-3 text-right">Questões</th>
						<th class="px-3 py-3 text-right">Acertos</th>
						<th class="px-3 py-3 text-center">Status</th>
						<th class="px-3 py-3"></th>
					</tr>
				</thead>
				<tbody class="divide-y divide-slate-100 dark:divide-slate-800">
					{#each a.dailyRows as day (day.dayNumber)}
						{@const isToday = day.date === data.clock.todayIso}
						<tr
							class={isToday
								? 'bg-amber-50/70 dark:bg-amber-950/30'
								: 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}
						>
							<td class="tabular-nums px-3 py-2.5 font-mono font-bold">{day.dayNumber}</td>
							<td class="px-3 py-2.5 font-mono">
								<a href="/hoje?data={day.date}" class="font-semibold text-navy-800 hover:underline dark:text-amber-400">
									{formatIsoToBrDate(day.date)}
								</a>
							</td>
							<td class="px-3 py-2.5">{day.weekdayName}</td>
							<td class="px-3 py-2.5">
								{#if editingDayId === day.id}
									<div class="flex items-center gap-1.5">
										<select
											bind:value={editKind}
											class="rounded border border-slate-300 px-1.5 py-0.5 text-xs dark:bg-slate-800"
										>
											<option value="weekday">Dia Útil</option>
											<option value="saturday">Sábado</option>
											<option value="sunday">Domingo</option>
											<option value="holiday">Feriado</option>
										</select>
										<input
											type="text"
											bind:value={editLabel}
											class="w-28 rounded border border-slate-300 px-1.5 py-0.5 text-xs dark:bg-slate-800"
										/>
									</div>
								{:else}
									<span
										class={day.kind === 'holiday'
											? 'font-bold text-amber-700 dark:text-amber-400'
											: ''}
									>
										{day.label}
									</span>
								{/if}
							</td>
							<td class="tabular-nums px-3 py-2.5 text-right font-mono">
								{#if editingDayId === day.id}
									<input
										type="number"
										min="0"
										max="18"
										step="1"
										bind:value={editGrossHours}
										class="w-14 rounded border border-slate-300 px-1.5 py-0.5 text-right text-xs dark:bg-slate-800"
									/>
								{:else}
									{formatHoursDecimalPtBr(day.grossTargetHours, 1)}h
								{/if}
							</td>
							<td class="tabular-nums px-3 py-2.5 text-right font-mono font-semibold">
								{formatHoursDecimalPtBr(day.netTargetHours, 2)}h
							</td>
							<td class="tabular-nums px-3 py-2.5 text-right font-mono font-semibold text-navy-800 dark:text-amber-300">
								{formatHoursDecimalPtBr(day.realizedNetHours, 2)}h
							</td>
							<td
								class="tabular-nums px-3 py-2.5 text-right font-mono font-semibold {day.balanceNetHours >=
								-0.01
									? 'text-emerald-600 dark:text-emerald-400'
									: 'text-slate-500'}"
							>
								{day.balanceNetHours > 0 ? '+' : ''}{formatHoursDecimalPtBr(day.balanceNetHours, 2)}h
							</td>
							<td class="tabular-nums px-3 py-2.5 text-right font-mono">{day.questionsResolved}</td>
							<td class="tabular-nums px-3 py-2.5 text-right font-mono">{day.questionsCorrect}</td>
							<td class="px-3 py-2.5 text-center">
								<StatusBadge kind="day" dayStatus={day.status} />
							</td>
							<td class="px-3 py-2.5 text-right">
								{#if editingDayId === day.id && day.id}
									<button
										type="button"
										onclick={() => saveDayEdit(day.id!)}
										class="rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white"
									>
										Salvar
									</button>
								{:else}
									<button
										type="button"
										onclick={() => openEdit(day)}
										class="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
										title="Ajustar meta/feriado deste dia"
									>
										<Edit3 class="h-3.5 w-3.5" />
									</button>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
				<tfoot class="border-t-2 border-slate-300 bg-slate-100 font-bold text-navy-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
					<tr>
						<td colspan="4" class="px-3 py-3">TOTAL ({a.preparationDays} DIAS)</td>
						<td class="tabular-nums px-3 py-3 text-right font-mono">
							{formatHoursDecimalPtBr(a.plannedGrossHours, 1)}h
						</td>
						<td class="tabular-nums px-3 py-3 text-right font-mono">
							{formatHoursDecimalPtBr(a.plannedNetHours, 2)}h
						</td>
						<td class="tabular-nums px-3 py-3 text-right font-mono">
							{formatHoursDecimalPtBr(a.studiedNetHours, 2)}h
						</td>
						<td class="tabular-nums px-3 py-3 text-right font-mono">
							{formatHoursDecimalPtBr(a.studiedNetHours - a.plannedNetHours, 2)}h
						</td>
						<td class="tabular-nums px-3 py-3 text-right font-mono">{a.questionsResolved}</td>
						<td class="tabular-nums px-3 py-3 text-right font-mono">{a.questionsCorrect}</td>
						<td colspan="2"></td>
					</tr>
				</tfoot>
			</table>
		</div>
	</div>
</div>
