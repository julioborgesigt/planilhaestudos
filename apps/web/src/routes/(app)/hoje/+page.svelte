<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import {
		AlertTriangle,
		BookOpen,
		Check,
		ChevronLeft,
		ChevronRight,
		Play,
		Plus,
		Sparkles,
		Trash2,
		Wand2
	} from '@lucide/svelte';
	import {
		CYCLE_LABELS,
		STUDY_TYPE_LABELS,
		type CycleSelection,
		type StudyTypeCode
	} from '@planilhaestudos/shared/types';
	import {
		formatHoursDecimalPtBr,
		formatIsoToBrDate,
		formatPercentPtBr
	} from '@planilhaestudos/shared/domain';
	import type { PageData } from './$types';
	import StatusBadge from '$lib/components/ui/StatusBadge.svelte';
	import NotebookDrawer from '$lib/components/notebooks/NotebookDrawer.svelte';
	import { pomodoroStore } from '$lib/stores/pomodoro.svelte';
	import { offlineQueue } from '$lib/stores/offline-queue.svelte';
	import {
		autoAllocateDayCommand,
		createExtraBlockCommand,
		deleteExtraBlockCommand,
		updateStudyBlockCommand
	} from '$lib/remote/blocks.remote';

	let { data }: { data: PageData } = $props();

	let allocating = $state(false);
	let savingBlockId = $state<string | null>(null);
	let savedBlockId = $state<string | null>(null);
	let feedbackError = $state('');

	// Estado reativo por bloco para cascata imediata (Ciclo → Disciplina → Tópico)
	let draftCycles = $state<Record<string, CycleSelection | ''>>({});
	let draftDisciplines = $state<Record<string, string>>({});

	// Estado do modal "+ Bloco Extra"
	let extraOpen = $state(false);
	let extraTitle = $state('Bloco Extra');
	let extraMinutes = $state<45 | 90>(45);
	let extraStart = $state('21:00');
	let extraEnd = $state('22:00');

	// Estado da gaveta lateral do Caderno
	let drawerBlock = $state<(typeof data.blocks)[number] | null>(null);

	const cycleOptions: CycleSelection[] = ['nucleo_duro', 'complementares', 'simulado'];
	const studyTypeOptions = Object.keys(STUDY_TYPE_LABELS) as StudyTypeCode[];

	function currentCycle(block: (typeof data.blocks)[number]): CycleSelection | null {
		const v = draftCycles[block.id];
		if (v === '') return null;
		if (v) return v;
		return block.cycleKind ?? null;
	}

	function currentDisciplineId(block: (typeof data.blocks)[number]): string | null {
		const v = draftDisciplines[block.id];
		if (v !== undefined) return v || null;
		return block.disciplineId ?? null;
	}

	async function handleDeleteExtraBlock(blockId: string) {
		try {
			await deleteExtraBlockCommand({ blockId });
			await invalidateAll();
		} catch (e) {
			feedbackError = e instanceof Error ? e.message : 'Erro ao excluir bloco extra.';
		}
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

	async function handleAutoAllocate() {
		allocating = true;
		feedbackError = '';
		try {
			await autoAllocateDayCommand({
				planId: data.plan.id,
				date: data.activeDay.date,
				onlyEmptyBlocks: true
			});
			await invalidateAll();
		} catch (e) {
			feedbackError = e instanceof Error ? e.message : 'Falha na auto-alocação.';
		} finally {
			allocating = false;
		}
	}

	async function saveBlockForm(ev: SubmitEvent, blockId: string) {
		ev.preventDefault();
		const form = ev.currentTarget as HTMLFormElement;
		const fd = new FormData(form);

		const cycleRaw = String(fd.get('cycleKind') ?? '').trim();
		const cycleKind = (cycleRaw || null) as CycleSelection | null;
		const disciplineId = cycleKind ? String(fd.get('disciplineId') ?? '').trim() || null : null;
		const studyType = cycleKind
			? ((String(fd.get('studyType') ?? '').trim() || null) as StudyTypeCode | null)
			: null;

		const minRaw = String(fd.get('minutesStudied') ?? '').trim();
		const qRaw = String(fd.get('questionsResolved') ?? '').trim();
		const cRaw = String(fd.get('questionsCorrect') ?? '').trim();
		const topicInput = String(fd.get('topicInput') ?? '').trim();

		// Verifica se o texto digitado corresponde a um tópico oficial do edital
		const matchedTopic = disciplineId
			? data.topics.find((t) => t.disciplineId === disciplineId && t.label === topicInput)
			: undefined;

		const payload = {
			blockId,
			cycleKind,
			disciplineId,
			studyType,
			minutesStudied: minRaw === '' ? null : Number(minRaw),
			questionsResolved: qRaw === '' ? null : Number(qRaw),
			questionsCorrect: cRaw === '' ? null : Number(cRaw),
			editalTopicId: matchedTopic?.id ?? null,
			topicFreeText: matchedTopic ? null : topicInput || null
		};

		savingBlockId = blockId;
		feedbackError = '';

		try {
			await updateStudyBlockCommand(payload);
			savedBlockId = blockId;
			setTimeout(() => {
				if (savedBlockId === blockId) savedBlockId = null;
			}, 1800);
			await invalidateAll();
		} catch (e) {
			if (!navigator.onLine) {
				offlineQueue.enqueue('block_update', payload);
				savedBlockId = blockId;
			} else {
				feedbackError = e instanceof Error ? e.message : 'Erro ao salvar bloco.';
			}
		} finally {
			savingBlockId = null;
		}
	}

	async function handleAddExtraBlock(ev: SubmitEvent) {
		ev.preventDefault();
		await createExtraBlockCommand({
			planId: data.plan.id,
			date: data.activeDay.date,
			title: extraTitle,
			plannedMinutes: extraMinutes,
			startTime: extraStart,
			endTime: extraEnd
		});
		extraOpen = false;
		await invalidateAll();
	}

	function startPomodoroForBlock(block: (typeof data.blocks)[number]) {
		void pomodoroStore.dispatch({
			type: 'START_BLOCK',
			blockId: block.id,
			blockTitle: block.title,
			disciplineName: block.discipline?.name ?? null,
			plannedMinutes: block.plannedMinutes,
			studyMinutes: data.plan.pomodoroStudyMin,
			breakMinutes: data.plan.pomodoroBreakMin
		});
	}
</script>

<svelte:head>
	<title>Estação Hoje (Dia #{data.activeDay.dayNumber}) — Operação PCPE</title>
</svelte:head>

<div class="space-y-6">
	<!-- Barra de Comando do Dia -->
	<header class="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
		<div class="flex flex-wrap items-center justify-between gap-4">
			<div class="flex items-center gap-3">
				{#if data.prevDate}
					<a
						href="/hoje?data={data.prevDate}"
						class="rounded-lg border border-slate-200 p-2 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
						aria-label="Dia anterior"
					>
						<ChevronLeft class="h-4 w-4" />
					</a>
				{/if}

				<div>
					<div class="flex items-center gap-2">
						<span class="rounded bg-navy-800 px-2 py-0.5 font-mono text-xs font-bold text-white dark:bg-amber-500 dark:text-navy-950">
							DIA #{data.activeDay.dayNumber} / {data.totalDays}
						</span>
						<span class="text-xs font-semibold text-slate-500 dark:text-slate-400">
							{data.activeDay.weekdayName} · {data.activeDay.label}
						</span>
					</div>
					<h1 class="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
						{formatIsoToBrDate(data.activeDay.date)} — Meta Líquida: {formatHoursDecimalPtBr(
							data.dayTargetNetHours
						)}h
					</h1>
				</div>

				{#if data.nextDate}
					<a
						href="/hoje?data={data.nextDate}"
						class="rounded-lg border border-slate-200 p-2 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
						aria-label="Próximo dia"
					>
						<ChevronRight class="h-4 w-4" />
					</a>
				{/if}
			</div>

			<div class="flex flex-wrap items-center gap-2.5">
				<div class="rounded-xl bg-slate-100 px-3.5 py-2 text-xs dark:bg-slate-800">
					<span class="text-slate-500 dark:text-slate-400">Realizado hoje:</span>
					<strong class="tabular-nums ml-1 font-mono text-sm text-navy-800 dark:text-amber-400">
						{formatHoursDecimalPtBr(data.dayRealizedNetHours)}h / {formatHoursDecimalPtBr(
							data.dayTargetNetHours
						)}h
					</strong>
				</div>

				<button
					type="button"
					disabled={allocating}
					onclick={handleAutoAllocate}
					class="inline-flex items-center gap-1.5 rounded-xl bg-navy-800 px-3.5 py-2.5 text-xs font-bold text-white shadow-2xs transition hover:bg-navy-700 disabled:opacity-50 dark:bg-amber-600 dark:hover:bg-amber-500"
				>
					<Wand2 class="h-3.5 w-3.5" />
					{allocating ? 'Alocando Ciclos...' : 'Auto-Alocar pelos Ciclos A/B'}
				</button>

				<button
					type="button"
					onclick={() => (extraOpen = !extraOpen)}
					class="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
				>
					<Plus class="h-3.5 w-3.5" />
					Bloco Extra
				</button>
			</div>
		</div>

		{#if extraOpen}
			<form
				onsubmit={handleAddExtraBlock}
				class="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 sm:grid-cols-5 dark:border-slate-800"
			>
				<input
					type="text"
					bind:value={extraTitle}
					required
					placeholder="Nome do bloco"
					class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
				/>
				<select
					bind:value={extraMinutes}
					class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
				>
					<option value={45}>45 min (1 Pomodoro)</option>
					<option value={90}>90 min (2 Pomodoros)</option>
				</select>
				<input
					type="time"
					bind:value={extraStart}
					required
					class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
				/>
				<input
					type="time"
					bind:value={extraEnd}
					required
					class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
				/>
				<button
					type="submit"
					class="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
				>
					Adicionar ao Dia
				</button>
			</form>
		{/if}
	</header>

	{#if feedbackError}
		<div class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
			{feedbackError}
		</div>
	{/if}

	<!-- Lista de Blocos do Dia (5 em dia útil, 6 no domingo, 9 no sábado/feriado) -->
	<div class="space-y-4">
		{#each data.blocks as block (block.id)}
			{@const isRunningNow = block.agendaStatus === 'em_execucao'}
			{@const isTimerTarget = pomodoroStore.activeBlockId === block.id}
			<form
				onsubmit={(ev) => saveBlockForm(ev, block.id)}
				class="rounded-2xl border bg-white p-5 shadow-2xs transition dark:bg-slate-900 {isRunningNow ||
				isTimerTarget
					? 'border-blue-500 ring-2 ring-blue-500/20 dark:border-amber-500'
					: 'border-slate-200 dark:border-slate-800'}"
			>
				<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
					<div class="flex flex-wrap items-center gap-2.5">
						<span class="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
							{block.startTime} – {block.endTime}
						</span>
						<h2 class="text-sm font-extrabold text-navy-800 dark:text-white">
							{block.title}
						</h2>
						<StatusBadge kind="agenda" agendaStatus={block.agendaStatus} />
						{#if block.accuracy !== null}
							<span class="text-xs text-slate-500">
								Acerto:
								<strong class={block.needsRevision ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}>
									{formatPercentPtBr(block.accuracy, 1)}
								</strong>
							</span>
						{/if}
					</div>

					<div class="flex items-center gap-2">
						<button
							type="button"
							onclick={() => startPomodoroForBlock(block)}
							class="inline-flex items-center gap-1.5 rounded-lg border border-navy-200 bg-navy-50 px-3 py-1.5 text-xs font-bold text-navy-800 hover:bg-navy-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300"
						>
							<Play class="h-3.5 w-3.5" />
							Iniciar Pomodoro ({block.plannedMinutes >= 90 ? '2×45m' : '45m'})
						</button>

						{#if block.discipline}
							<button
								type="button"
								onclick={() => (drawerBlock = block)}
								class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
							>
								<BookOpen class="h-3.5 w-3.5" />
								Caderno {block.notebookEntry ? '✓' : ''}
							</button>
						{/if}
						{#if block.isExtraBlock}
							<button
								type="button"
								onclick={() => handleDeleteExtraBlock(block.id)}
								class="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300"
								title="Excluir bloco extra"
							>
								<Trash2 class="h-3.5 w-3.5" />
							</button>
						{/if}
					</div>
				</div>

				<!-- Grid de Campos em Cascata (Colunas E..L do Registro de Sessões) -->
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
					<div class="lg:col-span-2">
						<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="cycle-{block.id}">
							1. Ciclo (Col E)
						</label>
						<select
							id="cycle-{block.id}"
							name="cycleKind"
							value={currentCycle(block) ?? ''}
							onchange={(e) => {
								const nextCycle = (e.currentTarget as HTMLSelectElement).value as CycleSelection | '';
								draftCycles[block.id] = nextCycle;
								if (!nextCycle) draftDisciplines[block.id] = '';
							}}
							class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
						>
							<option value="">— Selecionar —</option>
							{#each cycleOptions as cOpt (cOpt)}
								<option value={cOpt}>{CYCLE_LABELS[cOpt]}</option>
							{/each}
						</select>
					</div>

					<div class="lg:col-span-3">
						<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="disc-{block.id}">
							2. Disciplina (Col F)
						</label>
						<select
							id="disc-{block.id}"
							name="disciplineId"
							value={currentDisciplineId(block) ?? ''}
							disabled={!currentCycle(block)}
							onchange={(e) => {
								draftDisciplines[block.id] = (e.currentTarget as HTMLSelectElement).value;
							}}
							class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
						>
							<option value="">— Selecionar Disciplina —</option>
							{#each disciplinesForCycle(currentCycle(block)) as dOpt (dOpt.id)}
								<option value={dOpt.id}>{dOpt.name}</option>
							{/each}
						</select>
					</div>

					<div class="lg:col-span-2">
						<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="type-{block.id}">
							3. Tipo (Col G)
						</label>
						<select
							id="type-{block.id}"
							name="studyType"
							value={block.studyType ?? ''}
							disabled={!currentCycle(block)}
							class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
						>
							<option value="">— Tipo —</option>
							{#each studyTypeOptions as stOpt (stOpt)}
								<option value={stOpt}>{STUDY_TYPE_LABELS[stOpt]}</option>
							{/each}
						</select>
					</div>

					<div class="lg:col-span-1">
						<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="min-{block.id}">
							Min. Líq.
						</label>
						<input
							id="min-{block.id}"
							type="number"
							name="minutesStudied"
							min="0"
							max="720"
							value={block.minutesStudied ?? ''}
							placeholder={String(block.plannedMinutes)}
							class="tabular-nums w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
						/>
					</div>

					<div class="lg:col-span-1">
						<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="q-{block.id}">
							Questões
						</label>
						<input
							id="q-{block.id}"
							type="number"
							name="questionsResolved"
							min="0"
							max="1000"
							value={block.questionsResolved ?? ''}
							placeholder="0"
							class="tabular-nums w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
						/>
					</div>

					<div class="lg:col-span-1">
						<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="c-{block.id}">
							Acertos
						</label>
						<input
							id="c-{block.id}"
							type="number"
							name="questionsCorrect"
							min="0"
							max="1000"
							value={block.questionsCorrect ?? ''}
							placeholder="0"
							class="tabular-nums w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
						/>
					</div>

					<div class="flex items-end lg:col-span-2">
						<button
							type="submit"
							disabled={savingBlockId === block.id}
							class="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-navy-800 px-3 py-2 text-xs font-bold text-white hover:bg-navy-700 disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
						>
							{#if savedBlockId === block.id}
								<Check class="h-3.5 w-3.5" />
								Salvo
							{:else}
								{savingBlockId === block.id ? '...' : 'Salvar Bloco'}
							{/if}
						</button>
					</div>

					<div class="sm:col-span-2 lg:col-span-12">
						<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="topic-{block.id}">
							Assunto / Tópico Estudado (Col L — selecione do Edital ou digite livremente)
						</label>
						<input
							id="topic-{block.id}"
							type="text"
							name="topicInput"
							list="topics-list-{block.id}"
							value={block.resolvedTopicLabel}
							placeholder="Selecione um dos 205 tópicos do edital ou digite o assunto estudado..."
							class="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs focus:bg-white dark:border-slate-700 dark:bg-slate-800/80"
						/>
						<datalist id="topics-list-{block.id}">
							{#each topicsForDiscipline(currentDisciplineId(block)) as tp (tp.id)}
								<option value={tp.label}></option>
							{/each}
						</datalist>
					</div>
				</div>

				{#if block.needsRevision}
					<div class="mt-3 flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
						<span class="flex items-center gap-1.5">
							<AlertTriangle class="h-3.5 w-3.5" />
							Coluna M: {block.autoObservation} (agendado automaticamente em Revisões!)
						</span>
						<a href="/revisoes" class="inline-flex items-center gap-1 font-bold underline">
							<Sparkles class="h-3.5 w-3.5" />
							Treinar no Coach CEBRASPE
						</a>
					</div>
				{/if}

				{#if block.unassignedMinutesWarning}
					<div class="mt-2 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
						Selecione o Ciclo e a Disciplina para que os {block.minutesStudied} minutos contem nas Horas Líquidas Estudadas.
					</div>
				{/if}
			</form>
		{/each}
	</div>
</div>

{#if drawerBlock && drawerBlock.discipline}
	<NotebookDrawer
		open={true}
		planId={data.plan.id}
		disciplineId={drawerBlock.discipline.id}
		disciplineName={drawerBlock.discipline.name}
		studyBlockId={drawerBlock.id}
		editalTopicId={drawerBlock.editalTopicId}
		studyDate={drawerBlock.date}
		topicText={drawerBlock.resolvedTopicLabel || drawerBlock.title}
		studyType={drawerBlock.studyType}
		initialEntry={drawerBlock.notebookEntry}
		onClose={() => (drawerBlock = null)}
		onSaved={() => invalidateAll()}
	/>
{/if}
