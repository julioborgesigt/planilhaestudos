<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { Check, Table2 } from '@lucide/svelte';
	import {
		CYCLE_LABELS,
		STUDY_TYPE_LABELS,
		type CycleSelection,
		type StudyTypeCode
	} from '@planilhaestudos/shared/types';
	import { formatIsoToBrDate, formatPercentPtBr } from '@planilhaestudos/shared/domain';
	import type { PageData } from './$types';
	import { updateStudyBlockCommand } from '$lib/remote/blocks.remote';

	let { data }: { data: PageData } = $props();

	let savingId = $state<string | null>(null);
	let savedId = $state<string | null>(null);
	let errorToast = $state('');
	let draftCycles = $state<Record<string, CycleSelection | ''>>({});
	let draftDisciplines = $state<Record<string, string>>({});

	const cycleOptions: CycleSelection[] = ['nucleo_duro', 'complementares', 'simulado'];
	const studyTypes = Object.keys(STUDY_TYPE_LABELS) as StudyTypeCode[];

	function currentCycle(b: (typeof data.blocks)[number]): CycleSelection | null {
		const v = draftCycles[b.id];
		if (v === '') return null;
		if (v) return v;
		return b.cycleKind ?? null;
	}

	function currentDisciplineId(b: (typeof data.blocks)[number]): string | null {
		const v = draftDisciplines[b.id];
		if (v !== undefined) return v || null;
		return b.disciplineId ?? null;
	}

	function disciplinesForCycle(cycle: CycleSelection | null) {
		if (!cycle) return [];
		if (cycle === 'simulado') return data.disciplines;
		return data.disciplines.filter((d) => d.group === cycle);
	}

	function topicsForDiscipline(disciplineId: string | null) {
		if (!disciplineId) return [];
		return data.topics.filter((t) => t.disciplineId === disciplineId);
	}

	function applyFilter(week: number, disc: string, st: string) {
		const params = new URLSearchParams();
		params.set('semana', String(week));
		if (disc) params.set('disciplina', disc);
		if (st) params.set('status', st);
		void goto(`/sessoes?${params.toString()}`);
	}

	async function saveInlineRow(ev: Event, block: (typeof data.blocks)[number]) {
		const tr = (ev.currentTarget as HTMLElement).closest('tr');
		if (!tr) return;

		const getVal = (name: string) =>
			(tr.querySelector(`[data-field="${name}"]`) as HTMLInputElement | HTMLSelectElement | null)
				?.value ?? '';

		const cycleRaw = getVal('cycleKind').trim();
		const cycleKind = (cycleRaw || null) as CycleSelection | null;
		const disciplineId = cycleKind ? getVal('disciplineId').trim() || null : null;
		const studyType = cycleKind
			? ((getVal('studyType').trim() || null) as StudyTypeCode | null)
			: null;
		const minStr = getVal('minutesStudied').trim();
		const qStr = getVal('questionsResolved').trim();
		const cStr = getVal('questionsCorrect').trim();
		const topicText = getVal('topicText').trim();

		const matchedTopic = disciplineId
			? data.topics.find((t) => t.disciplineId === disciplineId && t.label === topicText)
			: undefined;

		savingId = block.id;
		errorToast = '';
		try {
			await updateStudyBlockCommand({
				blockId: block.id,
				cycleKind,
				disciplineId,
				studyType,
				minutesStudied: minStr === '' ? null : Number(minStr),
				questionsResolved: qStr === '' ? null : Number(qStr),
				questionsCorrect: cStr === '' ? null : Number(cStr),
				editalTopicId: matchedTopic?.id ?? null,
				topicFreeText: matchedTopic ? null : topicText || null
			});
			savedId = block.id;
			setTimeout(() => {
				if (savedId === block.id) savedId = null;
			}, 1500);
			await invalidateAll();
		} catch (e) {
			errorToast = e instanceof Error ? e.message : 'Erro ao salvar linha.';
		} finally {
			savingId = null;
		}
	}

	function timeCellClass(sem: string): string {
		if (sem === 'complete')
			return 'bg-emerald-50 border-emerald-400 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200';
		if (sem === 'partial')
			return 'bg-amber-50 border-amber-400 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200';
		if (sem === 'overdue_empty')
			return 'bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200';
		return 'bg-white border-slate-300 dark:bg-slate-800 dark:border-slate-700';
	}
</script>

<svelte:head>
	<title>Registro de Sessões ({data.totalBlocksUnfiltered} Blocos) — Operação PCPE</title>
</svelte:head>

<div class="space-y-4">
	<header class="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
		<div class="flex flex-wrap items-center justify-between gap-4">
			<div>
				<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
					<Table2 class="h-4 w-4" />
					<span class="text-xs font-extrabold uppercase">Aba 4 — Modo Planilha Turbo</span>
				</div>
				<h1 class="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
					Registro Diário de Sessões, Blocos (Pomodoro 45/15) e Questões
				</h1>
				<p class="text-xs text-slate-500 dark:text-slate-400">
					Cascata ativa: selecione o Ciclo (E) para liberar Disciplina (F) e Tipo (G). Acerto &lt; 75% gera observação e revisão automáticas.
				</p>
			</div>

			<div class="flex flex-wrap items-center gap-2 text-xs">
				<select
					value={data.selectedDisciplineId}
					onchange={(e) =>
						applyFilter(
							data.selectedWeek,
							(e.currentTarget as HTMLSelectElement).value,
							data.selectedStatus
						)}
					class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
				>
					<option value="">Todas as 12 Disciplinas</option>
					{#each data.disciplines as d (d.id)}
						<option value={d.id}>{d.shortName}</option>
					{/each}
				</select>

				<select
					value={data.selectedStatus}
					onchange={(e) =>
						applyFilter(
							data.selectedWeek,
							data.selectedDisciplineId,
							(e.currentTarget as HTMLSelectElement).value
						)}
					class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
				>
					<option value="">Todos os Status</option>
					<option value="concluido">Concluído</option>
					<option value="parcial">Parcial</option>
					<option value="em_execucao">Em execução</option>
					<option value="pendente_atrasado">Pendente (Atrasado)</option>
					<option value="agendado">Agendado</option>
				</select>
			</div>
		</div>

		<!-- Abas Semana 1..12 -->
		<div class="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
			{#each Array.from({ length: 12 }, (_, i) => i + 1) as w (w)}
				<button
					type="button"
					onclick={() => applyFilter(w, data.selectedDisciplineId, data.selectedStatus)}
					class="rounded-lg px-2.5 py-1 text-xs font-bold transition {data.selectedWeek === w
						? 'bg-navy-800 text-white dark:bg-amber-500 dark:text-navy-950'
						: 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'}"
				>
					Sem {w}
				</button>
			{/each}
			<button
				type="button"
				onclick={() => applyFilter(0, data.selectedDisciplineId, data.selectedStatus)}
				class="rounded-lg px-2.5 py-1 text-xs font-bold transition {data.selectedWeek === 0
					? 'bg-navy-800 text-white dark:bg-amber-500 dark:text-navy-950'
					: 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'}"
			>
				Todas ({data.totalBlocksUnfiltered})
			</button>
		</div>
	</header>

	{#if errorToast}
		<div class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
			{errorToast}
		</div>
	{/if}

	<div class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
		<div class="overflow-x-auto">
			<table class="w-full text-left text-xs">
				<thead class="bg-navy-800 text-[11px] font-bold text-white uppercase dark:bg-slate-800">
					<tr>
						<th class="px-2.5 py-2.5">Data</th>
						<th class="px-2.5 py-2.5">Bloco / Horário</th>
						<th class="px-2 py-2.5">Ciclo (E)</th>
						<th class="px-2 py-2.5">Disciplina (F)</th>
						<th class="px-2 py-2.5">Tipo (G)</th>
						<th class="px-2 py-2.5">Min (H)</th>
						<th class="px-2 py-2.5">Q (I)</th>
						<th class="px-2 py-2.5">Ac (J)</th>
						<th class="px-2 py-2.5">% (K)</th>
						<th class="px-2.5 py-2.5">Assunto / Tópico (L) & Observação (M)</th>
						<th class="px-2.5 py-2.5">Ação</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-slate-100 dark:divide-slate-800">
					{#each data.blocks as b (b.id)}
						<tr
							class={b.agendaStatus === 'em_execucao'
								? 'bg-blue-50/70 dark:bg-blue-950/30'
								: 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'}
						>
							<td class="px-2.5 py-2 whitespace-nowrap">
								<a href="/hoje?data={b.date}" class="font-mono font-semibold text-navy-800 hover:underline dark:text-amber-400">
									{formatIsoToBrDate(b.date)}
								</a>
								<div class="text-[10px] text-slate-400">{b.weekdayName}</div>
							</td>
							<td class="px-2.5 py-2 whitespace-nowrap">
								<div class="font-semibold text-slate-800 dark:text-slate-200">{b.title}</div>
								<div class="font-mono text-[10px] text-slate-500">{b.startTime} – {b.endTime}</div>
							</td>
							<td class="px-2 py-2">
								<select
									data-field="cycleKind"
									value={currentCycle(b) ?? ''}
									onchange={(e) => {
										const nextCycle = (e.currentTarget as HTMLSelectElement).value as CycleSelection | '';
										draftCycles[b.id] = nextCycle;
										if (!nextCycle) draftDisciplines[b.id] = '';
									}}
									class="w-32 rounded border border-slate-300 bg-white px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
								>
									<option value="">—</option>
									{#each cycleOptions as c (c)}
										<option value={c}>{CYCLE_LABELS[c]}</option>
									{/each}
								</select>
							</td>
							<td class="px-2 py-2">
								<select
									data-field="disciplineId"
									value={currentDisciplineId(b) ?? ''}
									disabled={!currentCycle(b)}
									onchange={(e) => {
										draftDisciplines[b.id] = (e.currentTarget as HTMLSelectElement).value;
									}}
									class="w-40 rounded border px-1.5 py-1 text-xs disabled:opacity-50 {currentCycle(b) && !currentDisciplineId(b)
										? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40'
										: 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-800'}"
								>
									<option value="">—</option>
									{#each disciplinesForCycle(currentCycle(b)) as d (d.id)}
										<option value={d.id}>{d.shortName}</option>
									{/each}
								</select>
							</td>
							<td class="px-2 py-2">
								<select
									data-field="studyType"
									value={b.studyType ?? ''}
									disabled={!currentCycle(b)}
									class="w-36 rounded border px-1.5 py-1 text-xs disabled:opacity-50 {currentCycle(b) && !b.studyType
										? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40'
										: 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-800'}"
								>
									<option value="">—</option>
									{#each studyTypes as st (st)}
										<option value={st}>{STUDY_TYPE_LABELS[st]}</option>
									{/each}
								</select>
							</td>
							<td class="px-2 py-2">
								<input
									type="number"
									data-field="minutesStudied"
									min="0"
									max="720"
									value={b.minutesStudied ?? ''}
									placeholder={String(b.plannedMinutes)}
									class="tabular-nums w-14 rounded border px-1.5 py-1 font-mono text-xs {timeCellClass(
										b.timeSemaphore
									)}"
								/>
							</td>
							<td class="px-2 py-2">
								<input
									type="number"
									data-field="questionsResolved"
									min="0"
									value={b.questionsResolved ?? ''}
									class="tabular-nums w-14 rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
								/>
							</td>
							<td class="px-2 py-2">
								<input
									type="number"
									data-field="questionsCorrect"
									min="0"
									value={b.questionsCorrect ?? ''}
									class="tabular-nums w-14 rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
								/>
							</td>
							<td class="tabular-nums px-2 py-2 font-mono font-bold whitespace-nowrap {b.needsRevision ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-200'}">
								{formatPercentPtBr(b.accuracy, 1)}
							</td>
							<td class="min-w-60 px-2.5 py-2">
								<input
									type="text"
									data-field="topicText"
									list="sessoes-topics-{b.id}"
									value={b.resolvedTopicLabel}
									placeholder="Tópico do edital ou livre..."
									class="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
								/>
								<datalist id="sessoes-topics-{b.id}">
									{#each topicsForDiscipline(currentDisciplineId(b)) as tp (tp.id)}
										<option value={tp.label}></option>
									{/each}
								</datalist>
								{#if b.autoObservation}
									<div class="mt-1 text-[10px] font-bold text-rose-600 dark:text-rose-400">
										⚠ {b.autoObservation}
									</div>
								{/if}
							</td>
							<td class="px-2.5 py-2">
								<button
									type="button"
									disabled={savingId === b.id}
									onclick={(ev) => saveInlineRow(ev, b)}
									class="inline-flex items-center gap-1 rounded bg-navy-800 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-navy-700 dark:bg-emerald-600"
								>
									{#if savedId === b.id}
										<Check class="h-3 w-3" />
									{:else}
										Salvar
									{/if}
								</button>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</div>
</div>
