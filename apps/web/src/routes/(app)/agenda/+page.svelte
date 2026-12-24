<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { CalendarCheck2, Copy, Check, Edit3, X } from '@lucide/svelte';
	import {
		CYCLE_LABELS,
		STUDY_TYPE_LABELS,
		type CycleSelection,
		type StudyTypeCode
	} from '@planilhaestudos/shared/types';
	import { formatIsoToBrDate, formatPercentPtBr } from '@planilhaestudos/shared/domain';
	import type { PageData } from './$types';
	import StatusBadge from '$lib/components/ui/StatusBadge.svelte';
	import { updateStudyBlockCommand } from '$lib/remote/blocks.remote';

	let { data }: { data: PageData } = $props();
	let copied = $state(false);

	// Modal rápido de planejamento de bloco diretamente pela Agenda
	let editingBlock = $state<(typeof data.blocks)[number] | null>(null);
	let editCycle = $state<CycleSelection | ''>('');
	let editDisciplineId = $state('');
	let editStudyType = $state<StudyTypeCode | ''>('');
	let editTopicText = $state('');
	let saving = $state(false);
	let saveError = $state('');
	let saveSuccess = $state('');

	const cycleOptions: CycleSelection[] = ['nucleo_duro', 'complementares', 'simulado'];
	const studyTypeOptions = Object.keys(STUDY_TYPE_LABELS) as StudyTypeCode[];

	let filteredDisciplines = $derived.by(() => {
		if (!editCycle) return [];
		if (editCycle === 'simulado') return data.disciplines;
		return data.disciplines.filter((d) => d.group === editCycle);
	});

	let filteredTopics = $derived.by(() => {
		if (!editDisciplineId) return [];
		return data.topics.filter((t) => t.disciplineId === editDisciplineId);
	});

	function openPlanModal(block: (typeof data.blocks)[number]) {
		editingBlock = block;
		editCycle = block.cycleKind ?? '';
		editDisciplineId = block.disciplineId ?? '';
		editStudyType = block.studyType ?? '';
		editTopicText = block.resolvedTopicLabel ?? '';
		saveError = '';
	}

	function closePlanModal() {
		editingBlock = null;
		saveError = '';
	}

	async function savePlannedBlock(ev: SubmitEvent) {
		ev.preventDefault();
		if (!editingBlock) return;
		saving = true;
		saveError = '';

		const cycleKind = (editCycle || null) as CycleSelection | null;
		const disciplineId = cycleKind ? editDisciplineId || null : null;
		const studyType = cycleKind ? ((editStudyType || null) as StudyTypeCode | null) : null;
		const topicTrim = editTopicText.trim();
		const matchedTopic = disciplineId
			? data.topics.find((t) => t.disciplineId === disciplineId && t.label === topicTrim)
			: undefined;

		try {
			await updateStudyBlockCommand({
				blockId: editingBlock.id,
				cycleKind,
				disciplineId,
				studyType,
				minutesStudied: editingBlock.minutesStudied ?? null,
				questionsResolved: editingBlock.questionsResolved ?? null,
				questionsCorrect: editingBlock.questionsCorrect ?? null,
				editalTopicId: matchedTopic?.id ?? null,
				topicFreeText: matchedTopic ? null : topicTrim || null
			});
			saveSuccess = `Bloco de ${formatIsoToBrDate(editingBlock.date)} (${editingBlock.startTime}) salvo! Já aparece na Estação Hoje e no feed .ics.`;
			setTimeout(() => (saveSuccess = ''), 3500);
			editingBlock = null;
			await invalidateAll();
		} catch (e) {
			saveError = e instanceof Error ? e.message : 'Erro ao salvar planejamento do bloco.';
		} finally {
			saving = false;
		}
	}

	function clearFields() {
		editCycle = '';
		editDisciplineId = '';
		editStudyType = '';
		editTopicText = '';
	}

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
					<span class="text-xs font-extrabold uppercase">Aba 5 — Agenda Planejável &amp; Espelho Automático</span>
				</div>
				<h1 class="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
					Agenda Geral de Estudos — Delegado PCPE (84 Dias)
				</h1>
				<p class="text-xs text-slate-500 dark:text-slate-400">
					Planeje seus blocos diretamente aqui (Ciclo, Disciplina, Tipo e Tópico) — eles aparecem automaticamente em <strong>Estação Hoje</strong>, <strong>Sessões</strong> e no feed <code>.ics</code>. Fuso: {data.plan.timezone}.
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

	{#if saveSuccess}
		<div class="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
			{saveSuccess}
		</div>
	{/if}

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
						<th class="px-3 py-3 text-right">Ação</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-slate-100 dark:divide-slate-800">
					{#each data.blocks as b (b.id)}
						<tr
							class={b.date === data.clock.todayIso
								? 'bg-blue-50/50 dark:bg-blue-950/20'
								: 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}
						>
							<td class="px-3 py-2.5 font-mono font-semibold whitespace-nowrap">
								<a href="/hoje?data={b.date}" class="text-navy-800 hover:underline dark:text-amber-400">
									{formatIsoToBrDate(b.date)}
								</a>
							</td>
							<td class="px-3 py-2.5">{b.weekdayName}</td>
							<td class="px-3 py-2.5 font-semibold whitespace-nowrap">{b.title}</td>
							<td class="px-3 py-2.5 font-mono whitespace-nowrap">{b.startTime} – {b.endTime}</td>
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
							<td class="px-3 py-2.5 text-right whitespace-nowrap">
								<button
									type="button"
									onclick={() => openPlanModal(b)}
									class="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-navy-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-400"
								>
									<Edit3 class="h-3 w-3" />
									{b.discipline ? 'Editar' : 'Planejar'}
								</button>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</div>
</div>

{#if editingBlock}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
		<div class="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
			<div class="flex items-start justify-between gap-3">
				<div>
					<span class="rounded bg-navy-800 px-2 py-0.5 font-mono text-[10px] font-bold text-white dark:bg-amber-500 dark:text-navy-950">
						{formatIsoToBrDate(editingBlock.date)} · {editingBlock.startTime} – {editingBlock.endTime}
					</span>
					<h2 class="mt-1.5 text-base font-extrabold text-slate-900 dark:text-white">
						Planejar {editingBlock.title}
					</h2>
					<p class="text-xs text-slate-500 dark:text-slate-400">
						Salva direto na tabela compartilhada com <strong>Estação Hoje</strong> e <strong>Sessões</strong>.
					</p>
				</div>
				<button
					type="button"
					onclick={closePlanModal}
					aria-label="Fechar"
					class="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
				>
					<X class="h-4 w-4" />
				</button>
			</div>

			{#if saveError}
				<div class="mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
					{saveError}
				</div>
			{/if}

			<form onsubmit={savePlannedBlock} class="mt-4 space-y-3.5 text-xs">
				<div class="grid gap-3 sm:grid-cols-2">
					<div>
						<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="ag-cycle">
							1. Ciclo
						</label>
						<select
							id="ag-cycle"
							bind:value={editCycle}
							onchange={() => {
								if (!editCycle) editDisciplineId = '';
								else if (editDisciplineId && !filteredDisciplines.some((d) => d.id === editDisciplineId)) {
									editDisciplineId = '';
								}
							}}
							class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
						>
							<option value="">— Nenhum (bloco vazio) —</option>
							{#each cycleOptions as c (c)}
								<option value={c}>{CYCLE_LABELS[c]}</option>
							{/each}
						</select>
					</div>

					<div>
						<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="ag-type">
							3. Tipo de Estudo
						</label>
						<select
							id="ag-type"
							bind:value={editStudyType}
							disabled={!editCycle}
							class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
						>
							<option value="">— Selecionar —</option>
							{#each studyTypeOptions as st (st)}
								<option value={st}>{STUDY_TYPE_LABELS[st]}</option>
							{/each}
						</select>
					</div>
				</div>

				<div>
					<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="ag-disc">
						2. Disciplina
					</label>
					<select
						id="ag-disc"
						bind:value={editDisciplineId}
						disabled={!editCycle}
						class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
					>
						<option value="">— Selecionar Disciplina —</option>
						{#each filteredDisciplines as d (d.id)}
							<option value={d.id}>{d.name}</option>
						{/each}
					</select>
				</div>

				<div>
					<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="ag-topic">
						4. Assunto / Tópico (Edital ou Livre)
					</label>
					<input
						id="ag-topic"
						type="text"
						bind:value={editTopicText}
						list="ag-topics-datalist"
						placeholder="Selecione um tópico do edital ou digite..."
						class="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 focus:bg-white dark:border-slate-700 dark:bg-slate-800"
					/>
					<datalist id="ag-topics-datalist">
						{#each filteredTopics as tp (tp.id)}
							<option value={tp.label}></option>
						{/each}
					</datalist>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
					<div class="flex items-center gap-2">
						<button
							type="button"
							onclick={clearFields}
							class="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
						>
							Limpar Bloco
						</button>
						<a
							href="/hoje?data={editingBlock.date}"
							class="font-semibold text-navy-700 hover:underline dark:text-amber-400"
						>
							Abrir em Hoje →
						</a>
					</div>
					<div class="flex items-center gap-2">
						<button
							type="button"
							onclick={closePlanModal}
							class="rounded-lg px-3 py-1.5 font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
						>
							Cancelar
						</button>
						<button
							type="submit"
							disabled={saving}
							class="rounded-lg bg-navy-800 px-4 py-2 font-bold text-white hover:bg-navy-700 disabled:opacity-50 dark:bg-amber-600"
						>
							{saving ? 'Salvando...' : 'Salvar na Agenda'}
						</button>
					</div>
				</div>
			</form>
		</div>
	</div>
{/if}

