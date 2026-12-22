<script lang="ts">
	import { CalendarCheck2, Copy, Check } from '@lucide/svelte';
	import { STUDY_TYPE_LABELS } from '@planilhaestudos/shared/types';
	import { formatIsoToBrDate, formatPercentPtBr } from '@planilhaestudos/shared/domain';
	import type { PageData } from './$types';
	import StatusBadge from '$lib/components/ui/StatusBadge.svelte';

	let { data }: { data: PageData } = $props();
	let copied = $state(false);

	async function copyIcsUrl() {
		if (!data.calendarUrl) return;
		await navigator.clipboard.writeText(data.calendarUrl);
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
</script>

<svelte:head>
	<title>Agenda Geral (496 Blocos) — Operação PCPE</title>
</svelte:head>

<div class="space-y-5">
	<header class="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
		<div class="flex flex-wrap items-start justify-between gap-4">
			<div>
				<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
					<CalendarCheck2 class="h-4 w-4" />
					<span class="text-xs font-extrabold uppercase">Aba 5 — Espelho Automático de Agenda</span>
				</div>
				<h1 class="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
					Agenda Geral de Estudos — Delegado PCPE (84 Dias)
				</h1>
				<p class="text-xs text-slate-500 dark:text-slate-400">
					Espelho automático vinculado ao Registro de Sessões com máquina de estados temporal em {data.plan.timezone}.
				</p>
			</div>

			{#if data.calendarUrl}
				<div class="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800">
					<span class="text-xs font-semibold text-slate-600 dark:text-slate-300">
						Feed Google/Apple Calendar (.ics):
					</span>
					<button
						type="button"
						onclick={copyIcsUrl}
						class="inline-flex items-center gap-1 rounded-lg bg-navy-800 px-2.5 py-1 text-xs font-bold text-white hover:bg-navy-700 dark:bg-amber-600"
					>
						{#if copied}
							<Check class="h-3.5 w-3.5" />
							Copiado!
						{:else}
							<Copy class="h-3.5 w-3.5" />
							Copiar Link .ics
						{/if}
					</button>
				</div>
			{/if}
		</div>
	</header>

	<!-- 5 KPIs da Aba Agenda (A5:H6) -->
	<section class="grid grid-cols-2 gap-3.5 sm:grid-cols-5">
		<div class="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
			<span class="text-[11px] font-bold text-slate-500 uppercase">Total de Blocos</span>
			<div class="tabular-nums mt-1 text-2xl font-extrabold text-navy-800 dark:text-white">
				{data.agendaKpis.totalBlocks}
			</div>
		</div>
		<div class="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
			<span class="text-[11px] font-bold text-emerald-600 uppercase">Concluídos</span>
			<div class="tabular-nums mt-1 text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
				{data.agendaKpis.completedBlocks}
			</div>
		</div>
		<div class="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
			<span class="text-[11px] font-bold text-amber-600 uppercase">Parciais</span>
			<div class="tabular-nums mt-1 text-2xl font-extrabold text-amber-600">
				{data.agendaKpis.partialBlocks}
			</div>
		</div>
		<div class="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
			<span class="text-[11px] font-bold text-blue-600 uppercase">Em Execução</span>
			<div class="tabular-nums mt-1 text-2xl font-extrabold text-blue-600">
				{data.agendaKpis.runningBlocks}
			</div>
		</div>
		<div class="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
			<span class="text-[11px] font-bold text-slate-500 uppercase">% Cumprimento</span>
			<div class="tabular-nums mt-1 text-2xl font-extrabold text-navy-800 dark:text-amber-400">
				{formatPercentPtBr(data.agendaKpis.complianceRatio, 1)}
			</div>
		</div>
	</section>

	<!-- Seletor de Semanas -->
	<div class="flex flex-wrap gap-1.5">
		{#each Array.from({ length: 12 }, (_, i) => i + 1) as w (w)}
			<a
				href="/agenda?semana={w}"
				class="rounded-lg px-3 py-1.5 text-xs font-bold {data.selectedWeek === w
					? 'bg-navy-800 text-white dark:bg-amber-500 dark:text-navy-950'
					: 'bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-300'}"
			>
				Semana {w}
			</a>
		{/each}
	</div>

	<div class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
		<div class="overflow-x-auto">
			<table class="w-full text-left text-xs">
				<thead class="bg-navy-800 text-[11px] font-bold text-white uppercase dark:bg-slate-800">
					<tr>
						<th class="px-3 py-3">Data</th>
						<th class="px-3 py-3">Dia da Semana</th>
						<th class="px-3 py-3">Bloco</th>
						<th class="px-3 py-3">Horário</th>
						<th class="px-3 py-3">Disciplina</th>
						<th class="px-3 py-3">Tipo de Estudo</th>
						<th class="px-3 py-3">Assunto / Tópico</th>
						<th class="px-3 py-3">Status da Agenda</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-slate-100 dark:divide-slate-800">
					{#each data.blocks as b (b.id)}
						<tr
							class={b.date === data.clock.todayIso
								? 'bg-blue-50/50 dark:bg-blue-950/20'
								: 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}
						>
							<td class="px-3 py-2.5 font-mono font-semibold">
								<a href="/hoje?data={b.date}" class="text-navy-800 hover:underline dark:text-amber-400">
									{formatIsoToBrDate(b.date)}
								</a>
							</td>
							<td class="px-3 py-2.5">{b.weekdayName}</td>
							<td class="px-3 py-2.5 font-semibold">{b.title}</td>
							<td class="px-3 py-2.5 font-mono">{b.startTime} – {b.endTime}</td>
							<td class="px-3 py-2.5 font-medium">{b.discipline?.name ?? '—'}</td>
							<td class="px-3 py-2.5">
								{b.studyType ? STUDY_TYPE_LABELS[b.studyType] : '—'}
							</td>
							<td class="max-w-xs truncate px-3 py-2.5 text-slate-600 dark:text-slate-300">
								{b.resolvedTopicLabel || '—'}
							</td>
							<td class="px-3 py-2.5">
								<StatusBadge kind="agenda" agendaStatus={b.agendaStatus} />
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</div>
</div>
