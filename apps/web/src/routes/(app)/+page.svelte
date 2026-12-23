<script lang="ts">
	import {
		AlertTriangle,
		ArrowRight,
		CheckCircle2,
		Clock,
		Flame,
		ListChecks,
		Target,
		TrendingUp
	} from '@lucide/svelte';
	import {
		formatHoursDecimalPtBr,
		formatIsoToBrDate,
		formatPercentPtBr
	} from '@planilhaestudos/shared/domain';
	import type { PageData } from './$types';
	import StatusBadge from '$lib/components/ui/StatusBadge.svelte';
	import DisciplineHoursChart from '$lib/components/charts/DisciplineHoursChart.svelte';
	import ExamDistributionDonut from '$lib/components/charts/ExamDistributionDonut.svelte';
	import ConsistencyHeatmap from '$lib/components/charts/ConsistencyHeatmap.svelte';

	let { data }: { data: PageData } = $props();

	let a = $derived(data.analytics);
	let ec = $derived(data.editalCoverage);
	let ps = $derived(data.paceStats);
	let netFactor = $derived(
		data.plan.pomodoroStudyMin / Math.max(1, data.plan.pomodoroStudyMin + data.plan.pomodoroBreakMin)
	);
</script>

<svelte:head>
	<title>Dashboard — {data.plan.name}</title>
</svelte:head>

<div class="space-y-6">
	<!-- Cabeçalho Institucional fiel à Aba 1 (B2:M3) -->
	<header class="rounded-2xl bg-navy-800 p-6 text-white shadow-md dark:border dark:border-slate-800 dark:bg-slate-900">
		<div class="flex flex-wrap items-start justify-between gap-4">
			<div>
				<span class="inline-block rounded bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-amber-300 uppercase">
					Banca {data.plan.examBoard} · Fuso {data.plan.timezone}
				</span>
				<h1 class="mt-2 text-xl font-extrabold tracking-tight sm:text-2xl">
					{data.plan.name}
				</h1>
				<p class="mt-1 text-xs text-slate-300 sm:text-sm">
					Período: {formatIsoToBrDate(data.plan.startDate)} a {formatIsoToBrDate(data.plan.endDate)}
					| {a.preparationDays} Dias (12 Semanas) | Pomodoro {data.plan.pomodoroStudyMin}/{data.plan.pomodoroBreakMin}
					(1h bruta = {data.plan.pomodoroStudyMin} min líq.) | 2 Ciclos Diários
				</p>
			</div>

			<div class="flex flex-wrap items-center gap-2.5">
				{#if data.pendingRevisionsCount > 0}
					<a
						href="/revisoes"
						class="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/20 px-3.5 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/30"
					>
						<AlertTriangle class="h-4 w-4 text-rose-300" />
						{data.pendingRevisionsCount} Revisão(ões) Pendente(s) (&lt;{Math.round(data.plan.reviewThreshold * 100)}%)
					</a>
				{/if}
				<a
					href="/hoje"
					class="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-extrabold text-navy-950 shadow-sm transition hover:bg-amber-400"
				>
					<Flame class="h-4 w-4" />
					Ir para Estação Hoje
					<ArrowRight class="h-3.5 w-3.5" />
				</a>
			</div>
		</div>
	</header>

	{#if a.unassignedMinutesTotal > 0}
		<div class="flex items-center justify-between rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
			<span>
				<strong>Atenção (Regra da Planilha):</strong> existem <strong>{a.unassignedMinutesTotal} min</strong> lançados sem Disciplina preenchida. Eles só entram nas Horas Líquidas Estudadas após selecionar a Disciplina.
			</span>
			<a href="/sessoes" class="font-bold underline">Revisar Sessões</a>
		</div>
	{/if}

	<!-- 6 KPIs Principais (Dashboard!B5:M6) -->
	<section class="grid grid-cols-2 gap-3.5 sm:grid-cols-3 xl:grid-cols-6">
		<div class="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
			<span class="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
				Dias de Preparação
			</span>
			<div class="tabular-nums mt-1.5 text-2xl font-extrabold text-navy-800 dark:text-white">
				{a.preparationDays}
			</div>
			<span class="text-[11px] text-slate-400">{ps.daysRemaining} restantes</span>
		</div>

		<div class="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
			<span class="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
				Horas Líq. Planejadas
			</span>
			<div class="tabular-nums mt-1.5 text-2xl font-extrabold text-navy-800 dark:text-white">
				{formatHoursDecimalPtBr(a.plannedNetHours)}h
			</div>
			<span class="text-[11px] text-slate-400">{formatHoursDecimalPtBr(a.plannedGrossHours, 0)}h brutas ({data.plan.pomodoroStudyMin}/{data.plan.pomodoroBreakMin})</span>
		</div>

		<div class="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
			<span class="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
				Horas Líq. Estudadas
			</span>
			<div class="tabular-nums mt-1.5 text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
				{formatHoursDecimalPtBr(a.studiedNetHours)}h
			</div>
			<span class="text-[11px] text-slate-400">{a.agendaKpis.completedBlocks} blocos concluídos</span>
		</div>

		<div class="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
			<span class="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
				% Concluído
			</span>
			<div class="tabular-nums mt-1.5 text-2xl font-extrabold text-navy-800 dark:text-amber-400">
				{formatPercentPtBr(a.completionRatio, 2)}
			</div>
			<div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
				<div
					class="h-full rounded-full bg-navy-800 dark:bg-amber-500"
					style="width: {Math.min(100, a.completionRatio * 100)}%"
				></div>
			</div>
		</div>

		<div class="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
			<span class="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
				Questões Resolvidas
			</span>
			<div class="tabular-nums mt-1.5 text-2xl font-extrabold text-navy-800 dark:text-white">
				{a.questionsResolved.toLocaleString('pt-BR')}
			</div>
			<span class="text-[11px] text-slate-400">{a.questionsCorrect.toLocaleString('pt-BR')} acertos totais</span>
		</div>

		<div class="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
			<span class="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
				% Acerto Geral
			</span>
			<div class="mt-1.5 flex items-center gap-2">
				<span class="tabular-nums text-2xl font-extrabold text-navy-800 dark:text-white">
					{formatPercentPtBr(a.questionsResolved > 0 ? a.overallAccuracy : 0, 1)}
				</span>
			</div>
			<div class="mt-1">
				<StatusBadge
					kind="accuracy"
					accuracy={a.questionsResolved > 0 ? a.overallAccuracy : null}
					band={a.overallAccuracyBand}
				/>
			</div>
		</div>
	</section>

	<!-- Faixa de Ritmo (Streak / Projeção) e Cobertura dos 205 Tópicos do Edital -->
	<section class="grid gap-4 lg:grid-cols-2">
		<div class="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
			<div class="flex items-center justify-between">
				<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
					<TrendingUp class="h-4 w-4" />
					<h2 class="text-xs font-extrabold tracking-wide uppercase">Ritmo, Ofensiva &amp; Projeção</h2>
				</div>
				<span class="font-mono text-[11px] text-slate-400">Fim: {formatIsoToBrDate(data.plan.endDate)}</span>
			</div>
			<div class="mt-3 grid grid-cols-3 gap-3 text-center">
				<div class="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
					<div class="tabular-nums text-lg font-extrabold text-amber-600 dark:text-amber-400">{ps.currentStreakDays}d</div>
					<div class="text-[10px] font-semibold text-slate-500 uppercase">Ofensiva</div>
				</div>
				<div class="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
					<div class="tabular-nums text-lg font-extrabold text-navy-800 dark:text-white">{formatHoursDecimalPtBr(ps.avgDailyNetHoursLast7, 2)}h</div>
					<div class="text-[10px] font-semibold text-slate-500 uppercase">Média / Dia Ativo</div>
				</div>
				<div class="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
					<div class="tabular-nums text-lg font-extrabold {ps.projectedFinalNetHours >= a.plannedNetHours ? 'text-emerald-600 dark:text-emerald-400' : 'text-navy-800 dark:text-white'}">{formatHoursDecimalPtBr(ps.projectedFinalNetHours, 0)}h</div>
					<div class="text-[10px] font-semibold text-slate-500 uppercase">Projeção Final</div>
				</div>
			</div>
		</div>

		<div class="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
			<div class="flex items-center justify-between">
				<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
					<ListChecks class="h-4 w-4" />
					<h2 class="text-xs font-extrabold tracking-wide uppercase">Cobertura do Edital ({ec.total} tópicos)</h2>
				</div>
				<a href="/plano" class="text-[11px] font-bold text-navy-700 hover:underline dark:text-amber-400">
					Abrir Checklist →
				</a>
			</div>
			<div class="mt-3 grid grid-cols-4 gap-2 text-center text-xs">
				<div class="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
					<div class="tabular-nums font-mono font-extrabold text-navy-800 dark:text-white">{ec.theory}/{ec.total}</div>
					<div class="text-[10px] text-slate-500">Teoria</div>
				</div>
				<div class="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
					<div class="tabular-nums font-mono font-extrabold text-navy-800 dark:text-white">{ec.leiSeca}/{ec.total}</div>
					<div class="text-[10px] text-slate-500">Lei Seca</div>
				</div>
				<div class="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
					<div class="tabular-nums font-mono font-extrabold text-navy-800 dark:text-white">{ec.juris}/{ec.total}</div>
					<div class="text-[10px] text-slate-500">Juris</div>
				</div>
				<div class="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
					<div class="tabular-nums font-mono font-extrabold text-emerald-700 dark:text-emerald-400">{ec.questions}/{ec.total}</div>
					<div class="text-[10px] text-slate-500">Questões</div>
				</div>
			</div>
			<div class="mt-2.5 flex items-center gap-2">
				<div class="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
					<div class="h-full rounded-full bg-emerald-600 dark:bg-amber-500" style="width: {Math.min(100, ec.overallRatio * 100)}%"></div>
				</div>
				<span class="tabular-nums font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300">
					{formatPercentPtBr(ec.overallRatio, 1)}
				</span>
			</div>
		</div>
	</section>

	<!-- Tabela Principal por Disciplina + Quadro Regime Pomodoro (Dashboard!B9:M23) -->
	<div class="grid gap-6 xl:grid-cols-12">
		<section
			class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs xl:col-span-9 dark:border-slate-800 dark:bg-slate-900"
		>
			<div class="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
				<div>
					<h2 class="text-sm font-bold tracking-tight text-navy-800 uppercase dark:text-white">
						Resumo por Disciplina (Peso, Horas Líquidas e Desempenho)
					</h2>
					<p class="text-xs text-slate-500 dark:text-slate-400">
						Clique em uma disciplina para abrir seu Caderno Jurídico sincronizado
					</p>
				</div>
				<a href="/plano" class="text-xs font-semibold text-navy-700 hover:underline dark:text-amber-400">
					Editar Pesos & Ciclos
				</a>
			</div>

			<div class="overflow-x-auto">
				<table class="w-full text-left text-xs">
					<thead class="bg-navy-800 text-[11px] font-bold text-white uppercase dark:bg-slate-800">
						<tr>
							<th class="px-4 py-3">Disciplina</th>
							<th class="px-3 py-3 text-right">Questões</th>
							<th class="px-3 py-3 text-right">Peso</th>
							<th class="px-3 py-3 text-right">Horas/Ciclo</th>
							<th class="px-3 py-3 text-right">Meta Líq.</th>
							<th class="px-3 py-3 text-right">Estudadas</th>
							<th class="px-3 py-3 text-right">Resolvidas</th>
							<th class="px-3 py-3 text-right">Acertos</th>
							<th class="px-4 py-3 text-right">% Acerto</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-slate-100 dark:divide-slate-800">
						{#each a.disciplineRows as row (row.slug)}
							<tr class="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50">
								<td class="px-4 py-2.5 font-semibold text-slate-800 dark:text-slate-100">
									<a
										href="/cadernos?disciplina={row.slug}"
										class="flex items-center gap-2 hover:text-navy-700 hover:underline dark:hover:text-amber-400"
									>
										<span
											class="h-2 w-2 shrink-0 rounded-full {row.group === 'nucleo_duro'
												? 'bg-navy-700 dark:bg-amber-400'
												: 'bg-teal-600'}"
										></span>
										<span>{row.name}</span>
									</a>
								</td>
								<td class="tabular-nums px-3 py-2.5 text-right font-mono">{row.examQuestions}</td>
								<td class="tabular-nums px-3 py-2.5 text-right font-mono">
									{formatPercentPtBr(row.examWeight, 0)}
								</td>
								<td class="tabular-nums px-3 py-2.5 text-right font-mono">
									{formatHoursDecimalPtBr(row.hoursPerCycle, 1)}h
								</td>
								<td class="tabular-nums px-3 py-2.5 text-right font-mono font-semibold">
									{formatHoursDecimalPtBr(row.targetNetHours, 1)}h
								</td>
								<td class="tabular-nums px-3 py-2.5 text-right font-mono">
									<span class="font-semibold text-navy-800 dark:text-amber-300">
										{formatHoursDecimalPtBr(row.studiedNetHours, 2)}h
									</span>
								</td>
								<td class="tabular-nums px-3 py-2.5 text-right font-mono">{row.questionsResolved}</td>
								<td class="tabular-nums px-3 py-2.5 text-right font-mono">{row.questionsCorrect}</td>
								<td class="px-4 py-2.5 text-right">
									<StatusBadge kind="accuracy" accuracy={row.accuracy} band={row.accuracyBand} />
								</td>
							</tr>
						{/each}
					</tbody>
					<tfoot class="border-t-2 border-slate-300 bg-slate-100 font-bold text-navy-900 dark:border-slate-700 dark:bg-slate-800/90 dark:text-white">
						<tr>
							<td class="px-4 py-3">TOTAL / MÉDIA GERAL</td>
							<td class="tabular-nums px-3 py-3 text-right font-mono">{a.totalExamQuestions}</td>
							<td class="tabular-nums px-3 py-3 text-right font-mono">100%</td>
							<td class="tabular-nums px-3 py-3 text-right font-mono">
								{formatHoursDecimalPtBr(a.totalCycleHours, 1)}h
							</td>
							<td class="tabular-nums px-3 py-3 text-right font-mono">
								{formatHoursDecimalPtBr(a.plannedNetHours, 1)}h
							</td>
							<td class="tabular-nums px-3 py-3 text-right font-mono">
								{formatHoursDecimalPtBr(a.studiedNetHours, 2)}h
							</td>
							<td class="tabular-nums px-3 py-3 text-right font-mono">{a.questionsResolved}</td>
							<td class="tabular-nums px-3 py-3 text-right font-mono">{a.questionsCorrect}</td>
							<td class="px-4 py-3 text-right">
								<StatusBadge
									kind="accuracy"
									accuracy={a.questionsResolved > 0 ? a.overallAccuracy : null}
									band={a.overallAccuracyBand}
								/>
							</td>
						</tr>
					</tfoot>
				</table>
			</div>
		</section>

		<!-- Quadro lateral: Regime Pomodoro dinâmico (Dashboard!K9:M20) -->
		<aside class="space-y-4 xl:col-span-3">
			<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
				<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
					<Clock class="h-4 w-4" />
					<h3 class="text-xs font-extrabold tracking-wide uppercase">
						Regime Pomodoro ({data.plan.pomodoroStudyMin}/{data.plan.pomodoroBreakMin})
					</h3>
				</div>
				<div class="mt-3.5 space-y-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
					<div class="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
						<div class="font-bold text-slate-800 dark:text-white">Seg a Sex (7h brutas):</div>
						<div><strong>{formatHoursDecimalPtBr(7 * netFactor, 2)}h líquidas</strong> por dia em 5 blocos.</div>
					</div>
					<div class="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
						<div class="font-bold text-slate-800 dark:text-white">Sáb e Feriados (12h brutas):</div>
						<div><strong>{formatHoursDecimalPtBr(12 * netFactor, 2)}h líquidas</strong> por dia em 9 blocos.</div>
					</div>
					<div class="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
						<div class="font-bold text-slate-800 dark:text-white">Domingos (10h brutas):</div>
						<div><strong>{formatHoursDecimalPtBr(10 * netFactor, 2)}h líquidas</strong> por dia + opção Simulado.</div>
					</div>
					<div class="rounded-lg border border-navy-200 bg-navy-50/50 p-3 text-navy-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
						<div class="font-bold">Total nos {a.preparationDays} dias:</div>
						<div class="tabular-nums mt-0.5 font-mono font-extrabold">
							{formatHoursDecimalPtBr(a.plannedGrossHours, 0)}h brutas = {formatHoursDecimalPtBr(a.plannedNetHours, 2)}h líquidas!
						</div>
					</div>
				</div>
			</div>

			<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
				<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
					<Target class="h-4 w-4" />
					<h3 class="text-xs font-extrabold tracking-wide uppercase">Status da Agenda Geral</h3>
				</div>
				<dl class="mt-3 space-y-2 text-xs">
					<div class="flex justify-between">
						<dt class="text-slate-500">Total de Blocos:</dt>
						<dd class="tabular-nums font-mono font-bold">{a.agendaKpis.totalBlocks}</dd>
					</div>
					<div class="flex justify-between">
						<dt class="text-emerald-600 dark:text-emerald-400">Concluídos:</dt>
						<dd class="tabular-nums font-mono font-bold text-emerald-700 dark:text-emerald-400">
							{a.agendaKpis.completedBlocks}
						</dd>
					</div>
					<div class="flex justify-between">
						<dt class="text-amber-600">Parciais:</dt>
						<dd class="tabular-nums font-mono font-bold">{a.agendaKpis.partialBlocks}</dd>
					</div>
					<div class="flex justify-between">
						<dt class="text-blue-600">Em Execução Agora:</dt>
						<dd class="tabular-nums font-mono font-bold">{a.agendaKpis.runningBlocks}</dd>
					</div>
					<div class="flex justify-between border-t border-slate-100 pt-2 dark:border-slate-800">
						<dt class="font-semibold text-slate-700 dark:text-slate-200">% Cumprimento:</dt>
						<dd class="tabular-nums font-mono font-extrabold text-navy-800 dark:text-amber-400">
							{formatPercentPtBr(a.agendaKpis.complianceRatio, 1)}
						</dd>
					</div>
				</dl>
			</div>
		</aside>
	</div>

	<!-- 2 Gráficos Oficiais do Dashboard Excel + Heatmap 84 Dias -->
	<div class="grid gap-6 lg:grid-cols-2">
		<DisciplineHoursChart rows={a.disciplineRows} />
		<ExamDistributionDonut rows={a.disciplineRows} />
	</div>

	<ConsistencyHeatmap days={a.dailyRows} />
</div>
