<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { Download, FileSpreadsheet, ListChecks, Mail, Plus, Repeat, Settings2, Upload } from '@lucide/svelte';
	import { formatHoursDecimalPtBr, formatPercentPtBr } from '@planilhaestudos/shared/domain';
	import type { PageData } from './$types';
	import {
		createPlanCommand,
		resetCycleCursorCommand,
		toggleEditalTopicCommand,
		updateCycleSlotCommand,
		updateDisciplineWeightCommand,
		updatePlanSettingsCommand
	} from '$lib/remote/plan.remote';

	let { data }: { data: PageData } = $props();

	let activeTab = $state<'pesos' | 'ciclos' | 'edital' | 'io'>('pesos');
	let selectedEditalDiscId = $state('');
	let newPlanName = $state('Operação Delegado PCPE — Novo Ciclo 84 Dias');
	let newPlanStart = $state('2026-12-20');
	let ioMessage = $state('');
	let importing = $state(false);
	let settingsMessage = $state('');
	let cycleMessage = $state('');

	let pStudyMin = $state(45);
	let pBreakMin = $state(15);
	let pThresholdPct = $state(75);
	let pTimezone = $state('America/Recife');
	let settingsSyncedPlanId = $state('');

	let r2Backups = $state<Array<{ key: string; size: number; uploaded: string }>>([]);
	let backupsLoaded = $state(false);

	$effect(() => {
		if (!selectedEditalDiscId && data.disciplineRows.length > 0) {
			selectedEditalDiscId = data.disciplineRows[0].id ?? '';
		}
		if (data.plan.id && settingsSyncedPlanId !== data.plan.id) {
			settingsSyncedPlanId = data.plan.id;
			pStudyMin = data.plan.pomodoroStudyMin;
			pBreakMin = data.plan.pomodoroBreakMin;
			pThresholdPct = Math.round(data.plan.reviewThreshold * 100);
			pTimezone = data.plan.timezone;
		}
		if (activeTab === 'io' && !backupsLoaded) {
			backupsLoaded = true;
			void fetch(`/api/plan/io?planId=${encodeURIComponent(data.plan.id)}&format=backups`)
				.then(
					(r) =>
						r.ok
							? (r.json() as Promise<{ items?: Array<{ key: string; size: number; uploaded: string }> }>)
							: null
				)
				.then((json) => {
					if (json?.items) r2Backups = json.items;
				})
				.catch(() => {});
		}
	});

	async function savePlanSettings(ev: SubmitEvent) {
		ev.preventDefault();
		settingsMessage = '';
		try {
			await updatePlanSettingsCommand({
				planId: data.plan.id,
				pomodoroStudyMin: Number(pStudyMin),
				pomodoroBreakMin: Number(pBreakMin),
				reviewThreshold: Number(pThresholdPct) / 100,
				timezone: pTimezone.trim() || 'America/Recife'
			});
			settingsMessage = 'Parâmetros atualizados e metas líquidas dos 84 dias recalculadas!';
			await invalidateAll();
		} catch (e) {
			settingsMessage = e instanceof Error ? e.message : 'Erro ao atualizar parâmetros.';
		}
	}

	async function saveCycleSlot(ev: Event, slotId: string) {
		const row = (ev.currentTarget as HTMLElement).closest('[data-slot-row]');
		if (!row) return;
		const focus = (row.querySelector('[data-sf="focus"]') as HTMLInputElement).value.trim();
		const mins = Number((row.querySelector('[data-sf="mins"]') as HTMLInputElement).value);
		try {
			await updateCycleSlotCommand({ slotId, durationMinutes: mins, suggestedFocus: focus });
			cycleMessage = 'Slot do ciclo atualizado!';
			await invalidateAll();
		} catch (e) {
			cycleMessage = e instanceof Error ? e.message : 'Erro ao atualizar slot.';
		}
	}

	async function resetCursor(cycleId: string) {
		try {
			await resetCycleCursorCommand({ cycleId, currentSlotOrder: 1 });
			cycleMessage = 'Cursor reiniciado para o Slot #1!';
			await invalidateAll();
		} catch (e) {
			cycleMessage = e instanceof Error ? e.message : 'Erro ao reiniciar cursor.';
		}
	}

	let filteredTopics = $derived(
		data.topics.filter((t) => !selectedEditalDiscId || t.disciplineId === selectedEditalDiscId)
	);

	async function saveWeight(ev: Event, disciplineId: string) {
		const tr = (ev.currentTarget as HTMLElement).closest('tr');
		if (!tr) return;
		const q = Number((tr.querySelector('[data-f="q"]') as HTMLInputElement).value);
		const h = Number((tr.querySelector('[data-f="h"]') as HTMLInputElement).value);
		await updateDisciplineWeightCommand({
			disciplineId,
			examQuestions: q,
			hoursPerCycle: h
		});
		await invalidateAll();
	}

	async function toggleTopic(
		topicId: string,
		field: 'theoryCompleted' | 'leiSecaCompleted' | 'jurisCompleted' | 'questionsCompleted',
		current: boolean
	) {
		await toggleEditalTopicCommand({ topicId, field, value: !current });
		await invalidateAll();
	}

	async function handleXlsxImport(ev: SubmitEvent) {
		ev.preventDefault();
		const form = ev.currentTarget as HTMLFormElement;
		const fd = new FormData(form);
		importing = true;
		ioMessage = '';
		try {
			const res = await fetch('/api/plan/io', { method: 'POST', body: fd });
			const json = (await res.json()) as {
				ok?: boolean;
				jobId?: string;
				workflowInstanceId?: string | null;
				error?: string;
			};
			if (!res.ok) throw new Error(json.error || 'Erro ao importar planilha.');
			ioMessage = `Arquivo salvo no Cloudflare R2! Job #${json.jobId} iniciado via Cloudflare Workflow (${json.workflowInstanceId ?? 'fila local'}).`;
			await invalidateAll();
		} catch (e) {
			ioMessage = e instanceof Error ? e.message : 'Falha na importação.';
		} finally {
			importing = false;
		}
	}

	async function handleCreateNewPlan(ev: SubmitEvent) {
		ev.preventDefault();
		await createPlanCommand({
			name: newPlanName,
			startDate: newPlanStart,
			timezone: 'America/Recife',
			includeExampleSessions: false
		});
		await invalidateAll();
	}
</script>

<svelte:head>
	<title>Ciclos, Pesos, Edital Verticalizado &amp; .xlsx — Operação PCPE</title>
</svelte:head>

<div class="space-y-5">
	<header class="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
		<div class="flex flex-wrap items-center justify-between gap-4">
			<div>
				<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
					<Settings2 class="h-4 w-4" />
					<span class="text-xs font-extrabold uppercase">
						Abas 2 &amp; 18 — Configuração do Plano + Cloudflare R2 / Workflows
					</span>
				</div>
				<h1 class="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
					Distribuição de Pesos, Dois Ciclos Paralelos e Edital Verticalizado (205 Tópicos)
				</h1>
			</div>

			<div class="flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-bold dark:bg-slate-800">
				<button
					type="button"
					onclick={() => (activeTab = 'pesos')}
					class="rounded-lg px-3 py-1.5 {activeTab === 'pesos'
						? 'bg-navy-800 text-white dark:bg-amber-500 dark:text-navy-950'
						: 'text-slate-600 dark:text-slate-300'}"
				>
					Pesos &amp; Metas
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'ciclos')}
					class="rounded-lg px-3 py-1.5 {activeTab === 'ciclos'
						? 'bg-navy-800 text-white dark:bg-amber-500 dark:text-navy-950'
						: 'text-slate-600 dark:text-slate-300'}"
				>
					Ciclos A &amp; B
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'edital')}
					class="rounded-lg px-3 py-1.5 {activeTab === 'edital'
						? 'bg-navy-800 text-white dark:bg-amber-500 dark:text-navy-950'
						: 'text-slate-600 dark:text-slate-300'}"
				>
					Edital (205)
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'io')}
					class="rounded-lg px-3 py-1.5 {activeTab === 'io'
						? 'bg-navy-800 text-white dark:bg-amber-500 dark:text-navy-950'
						: 'text-slate-600 dark:text-slate-300'}"
				>
					Import/Export .xlsx &amp; E-mail
				</button>
			</div>
		</div>
	</header>

	{#if activeTab === 'pesos'}
		<section class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
			<div class="overflow-x-auto">
				<table class="w-full text-left text-xs">
					<thead class="bg-navy-800 text-[11px] font-bold text-white uppercase dark:bg-slate-800">
						<tr>
							<th class="px-4 py-3">Disciplina</th>
							<th class="px-3 py-3">Grupo (Ciclo)</th>
							<th class="px-3 py-3 text-right">Questões na Prova</th>
							<th class="px-3 py-3 text-right">Peso (%)</th>
							<th class="px-3 py-3 text-right">Horas por Ciclo</th>
							<th class="px-3 py-3 text-right">Meta Total (Líquidas)</th>
							<th class="px-3 py-3 text-right">Ciclos Previstos</th>
							<th class="px-3 py-3"></th>
						</tr>
					</thead>
					<tbody class="divide-y divide-slate-100 dark:divide-slate-800">
						{#each data.disciplineRows as d (d.slug)}
							<tr>
								<td class="px-4 py-2.5 font-bold">{d.name}</td>
								<td class="px-3 py-2.5">
									{d.group === 'nucleo_duro' ? 'Grupo I - Núcleo Duro' : 'Grupo II - Complementares'}
								</td>
								<td class="px-3 py-2.5 text-right">
									<input
										type="number"
										data-f="q"
										min="1"
										max="100"
										value={d.examQuestions}
										class="tabular-nums w-16 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
									/>
								</td>
								<td class="tabular-nums px-3 py-2.5 text-right font-mono">
									{formatPercentPtBr(d.examWeight, 1)}
								</td>
								<td class="px-3 py-2.5 text-right">
									<input
										type="number"
										data-f="h"
										min="0.5"
										max="10"
										step="0.5"
										value={d.hoursPerCycle}
										class="tabular-nums w-16 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
									/>
								</td>
								<td class="tabular-nums px-3 py-2.5 text-right font-mono font-bold text-navy-800 dark:text-amber-400">
									{formatHoursDecimalPtBr(d.targetNetHours, 1)}h
								</td>
								<td class="tabular-nums px-3 py-2.5 text-right font-mono">
									{formatHoursDecimalPtBr(d.predictedCycles, 1)}
								</td>
								<td class="px-3 py-2.5 text-right">
									{#if d.id}
										<button
											type="button"
											onclick={(ev) => saveWeight(ev, d.id!)}
											class="rounded bg-navy-800 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-navy-700 dark:bg-emerald-600"
										>
											Recalcular
										</button>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>

		<form
			onsubmit={savePlanSettings}
			class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
		>
			<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
				<h2 class="text-sm font-extrabold text-navy-800 uppercase dark:text-white">
					Regime Pomodoro, Limiar de Revisão e Fuso Horário
				</h2>
				{#if settingsMessage}
					<span class="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{settingsMessage}</span>
				{/if}
			</div>
			<div class="grid grid-cols-1 gap-3 sm:grid-cols-5">
				<div>
					<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="p-study">Foco (min)</label>
					<input id="p-study" type="number" min="15" max="120" bind:value={pStudyMin} class="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-800" />
				</div>
				<div>
					<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="p-break">Pausa (min)</label>
					<input id="p-break" type="number" min="5" max="60" bind:value={pBreakMin} class="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-800" />
				</div>
				<div>
					<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="p-thr">Alerta Revisão (%)</label>
					<input id="p-thr" type="number" min="30" max="95" bind:value={pThresholdPct} class="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-800" />
				</div>
				<div>
					<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase" for="p-tz">Fuso (IANA)</label>
					<input id="p-tz" type="text" bind:value={pTimezone} class="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-800" />
				</div>
				<div class="flex items-end">
					<button type="submit" class="w-full rounded-lg bg-navy-800 px-3 py-2 text-xs font-bold text-white hover:bg-navy-700 dark:bg-amber-600">
						Salvar e Recalcular
					</button>
				</div>
			</div>
		</form>
	{:else if activeTab === 'ciclos'}
		{#if cycleMessage}
			<div class="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
				{cycleMessage}
			</div>
		{/if}
		<div class="grid gap-6 lg:grid-cols-2">
			{#each data.cycles as cycle (cycle.id)}
				<section class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
					<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2">
							<Repeat class="h-4 w-4 text-navy-800 dark:text-amber-400" />
							<h2 class="text-sm font-extrabold text-navy-800 uppercase dark:text-white">
								{cycle.title}
							</h2>
						</div>
						<div class="flex items-center gap-2">
							<span class="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-bold dark:bg-slate-800">
								Slot #{cycle.currentSlotOrder} · Giros: {cycle.completedLoops}
							</span>
							<button
								type="button"
								onclick={() => resetCursor(cycle.id)}
								class="rounded border border-slate-300 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
							>
								Reiniciar
							</button>
						</div>
					</div>

					<div class="divide-y divide-slate-100 dark:divide-slate-800">
						{#each cycle.slots as slot (slot.id)}
							<div
								data-slot-row
								class="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs {slot.slotOrder ===
								cycle.currentSlotOrder
									? 'rounded-lg bg-amber-50 px-2 font-bold dark:bg-amber-950/40'
									: ''}"
							>
								<div class="min-w-0 flex-1">
									<div>
										<span class="mr-2 font-mono text-slate-400">#{slot.slotOrder}</span>
										<span class="font-semibold text-slate-800 dark:text-slate-100">
											{slot.discipline?.name ?? 'Disciplina'}
										</span>
									</div>
									<input
										type="text"
										data-sf="focus"
										value={slot.suggestedFocus}
										class="mt-1 w-full rounded border border-slate-200 bg-transparent px-2 py-0.5 text-[11px] text-slate-600 focus:border-navy-400 focus:bg-white dark:border-slate-700 dark:text-slate-300 dark:focus:bg-slate-800"
									/>
								</div>
								<div class="flex items-center gap-1.5">
									<input
										type="number"
										data-sf="mins"
										min="15"
										max="360"
										step="15"
										value={slot.durationMinutes}
										class="tabular-nums w-14 rounded border border-slate-200 px-1.5 py-0.5 text-right font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
									/>
									<span class="text-[10px] text-slate-400">m</span>
									<button
										type="button"
										onclick={(ev) => saveCycleSlot(ev, slot.id)}
										class="rounded bg-navy-800 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-navy-700 dark:bg-emerald-600"
									>
										OK
									</button>
								</div>
							</div>
						{/each}
					</div>
				</section>
			{/each}
		</div>
	{:else if activeTab === 'edital'}
		<section class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
			<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
				<div class="flex items-center gap-2">
					<ListChecks class="h-4 w-4 text-navy-800 dark:text-amber-400" />
					<h2 class="text-sm font-extrabold text-navy-800 uppercase dark:text-white">
						Aba 18 — Edital Verticalizado Interativo ({filteredTopics.length} tópicos nesta disciplina)
					</h2>
				</div>
				<select
					bind:value={selectedEditalDiscId}
					class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
				>
					{#each data.disciplineRows as d (d.id)}
						<option value={d.id}>{d.name}</option>
					{/each}
				</select>
			</div>

			<div class="overflow-x-auto">
				<table class="w-full text-left text-xs">
					<thead class="bg-slate-100 text-[11px] font-bold text-slate-700 uppercase dark:bg-slate-800 dark:text-slate-200">
						<tr>
							<th class="px-3 py-2.5">Tópico do Edital CEBRASPE</th>
							<th class="px-2 py-2.5 text-center">Teoria</th>
							<th class="px-2 py-2.5 text-center">Lei Seca</th>
							<th class="px-2 py-2.5 text-center">Juris</th>
							<th class="px-2 py-2.5 text-center">Questões</th>
							<th class="px-3 py-2.5 text-right">Desempenho</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-slate-100 dark:divide-slate-800">
						{#each filteredTopics as tp (tp.id)}
							<tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
								<td class="px-3 py-2.5 font-medium text-slate-800 dark:text-slate-100">{tp.label}</td>
								<td class="px-2 py-2.5 text-center">
									<input
										type="checkbox"
										checked={tp.theoryCompleted}
										onchange={() => toggleTopic(tp.id, 'theoryCompleted', tp.theoryCompleted)}
									/>
								</td>
								<td class="px-2 py-2.5 text-center">
									<input
										type="checkbox"
										checked={tp.leiSecaCompleted}
										onchange={() => toggleTopic(tp.id, 'leiSecaCompleted', tp.leiSecaCompleted)}
									/>
								</td>
								<td class="px-2 py-2.5 text-center">
									<input
										type="checkbox"
										checked={tp.jurisCompleted}
										onchange={() => toggleTopic(tp.id, 'jurisCompleted', tp.jurisCompleted)}
									/>
								</td>
								<td class="px-2 py-2.5 text-center">
									<input
										type="checkbox"
										checked={tp.questionsCompleted}
										onchange={() => toggleTopic(tp.id, 'questionsCompleted', tp.questionsCompleted)}
									/>
								</td>
								<td class="tabular-nums px-3 py-2.5 text-right font-mono text-slate-500">
									{#if tp.questionsResolved > 0}
										{tp.questionsCorrect}/{tp.questionsResolved} ({formatPercentPtBr(tp.accuracy, 0)})
									{:else}
										{tp.blocksStudied > 0 ? `${tp.blocksStudied} bloco(s)` : '—'}
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{:else}
		<div class="grid gap-6 lg:grid-cols-2">
			<!-- Import / Export .xlsx via Cloudflare R2 & Workflows -->
			<section class="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
				<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
					<FileSpreadsheet class="h-4 w-4" />
					<h2 class="text-sm font-extrabold uppercase">Importar / Exportar Planilha Excel (.xlsx)</h2>
				</div>

				<p class="text-xs text-slate-600 dark:text-slate-300">
					Exporte a qualquer momento seus 84 dias, 496 blocos e cadernos para um arquivo <code>.xlsx</code> OpenXML armazenado no <strong>Cloudflare R2</strong>, ou importe uma planilha preenchida via <strong>Cloudflare Workflows</strong>.
				</p>

				<div class="flex flex-wrap gap-2.5">
					<a
						href="/api/plan/io?planId={data.plan.id}&format=xlsx"
						class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
					>
						<Download class="h-4 w-4" />
						Baixar Planilha .xlsx Atualizada
					</a>
				</div>

				<form onsubmit={handleXlsxImport} class="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
					<label class="block text-xs font-bold text-slate-700 dark:text-slate-200">
						Importar Planilha .xlsx Preenchida (R2 + ImportSpreadsheetWorkflow)
					</label>
					<input
						type="text"
						name="planName"
						placeholder="Nome opcional para o plano importado"
						class="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
					/>
					<div class="flex items-center gap-2">
						<input
							type="file"
							name="file"
							accept=".xlsx"
							required
							class="flex-1 text-xs"
						/>
						<button
							type="submit"
							disabled={importing}
							class="inline-flex items-center gap-1.5 rounded-lg bg-navy-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-navy-700 dark:bg-amber-600"
						>
							<Upload class="h-3.5 w-3.5" />
							{importing ? 'Importando...' : 'Importar .xlsx'}
						</button>
					</div>
				</form>

				{#if ioMessage}
					<div class="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
						{ioMessage}
					</div>
				{/if}
			</section>

			<!-- Novo Plano & Captura de Informativos via Cloudflare Email Routing -->
			<section class="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
				<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
					<Plus class="h-4 w-4" />
					<h2 class="text-sm font-extrabold uppercase">Gerar Novo Plano 84 Dias (Datas Customizadas)</h2>
				</div>
				<form onsubmit={handleCreateNewPlan} class="space-y-3">
					<div>
						<label class="mb-1 block text-xs font-semibold">Nome do Novo Plano</label>
						<input
							type="text"
							bind:value={newPlanName}
							required
							class="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
						/>
					</div>
					<div>
						<label class="mb-1 block text-xs font-semibold">Data Inicial (recalcula os 84 dias e modelos automaticamente)</label>
						<input
							type="date"
							bind:value={newPlanStart}
							required
							class="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
						/>
					</div>
					<button
						type="submit"
						class="rounded-xl bg-navy-800 px-4 py-2 text-xs font-bold text-white hover:bg-navy-700 dark:bg-amber-600"
					>
						Clonar Template PCPE com Nova Data
					</button>
				</form>

				<div class="border-t border-slate-100 pt-4 dark:border-slate-800">
					<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
						<Mail class="h-4 w-4" />
						<h3 class="text-xs font-extrabold uppercase">Captura via Cloudflare Email Routing</h3>
					</div>
					<p class="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
						Encaminhe informativos do STF/STJ por e-mail diretamente para qualquer caderno (requer variável <code>EMAIL_DOMAIN</code> ativa no Cloudflare Email Routing):
					</p>
					<code class="mt-2 block rounded-lg bg-slate-100 px-3 py-2 font-mono text-[11px] text-navy-900 dark:bg-slate-800 dark:text-amber-300">
						caderno+{data.userTokens.inboundNotebookToken ?? 'token'}+direito-penal@&lt;SEU_EMAIL_DOMAIN&gt;
					</code>
				</div>
			</section>
		</div>

		<div class="grid gap-6 lg:grid-cols-2">
			<section class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
				<h3 class="text-xs font-extrabold tracking-wide text-navy-800 uppercase dark:text-amber-400">
					Histórico de Importações / Exportações ({data.jobs.length})
				</h3>
				{#if data.jobs.length === 0}
					<p class="mt-2 text-xs text-slate-500">Nenhum job registrado ainda.</p>
				{:else}
					<ul class="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
						{#each data.jobs as job (job.id)}
							<li class="flex items-center justify-between gap-2 py-2">
								<div>
									<span class="font-bold">{job.kind}</span>
									<span class="ml-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-800">{job.status}</span>
								</div>
								{#if job.r2OutputKey}
									<a href="/api/files/{job.r2OutputKey}" class="text-navy-700 hover:underline dark:text-amber-400">
										Baixar
									</a>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<section class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
				<h3 class="text-xs font-extrabold tracking-wide text-navy-800 uppercase dark:text-amber-400">
					Backups Diários Automáticos no R2 ({r2Backups.length})
				</h3>
				{#if r2Backups.length === 0}
					<p class="mt-2 text-xs text-slate-500">Snapshots diários (.json.gz) aparecem aqui após o primeiro Cron 00:00 Recife.</p>
				{:else}
					<ul class="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
						{#each r2Backups as bkp (bkp.key)}
							<li class="flex items-center justify-between gap-2 py-2">
								<span class="truncate font-mono text-[11px]">{bkp.key.replace('backups/', '')}</span>
								<div class="flex shrink-0 items-center gap-2">
									<span class="text-[10px] text-slate-400">{Math.max(1, Math.round(bkp.size / 1024))} KB</span>
									<a href="/api/files/{bkp.key}" class="font-semibold text-navy-700 hover:underline dark:text-amber-400">
										Baixar
									</a>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		</div>
	{/if}
</div>
