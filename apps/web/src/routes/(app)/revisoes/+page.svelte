<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { BookOpen, BrainCircuit, CheckCircle2, Send, Sparkles, XCircle } from '@lucide/svelte';
	import type { CebraspeAssertionItem, StudyCoachMessage } from '@planilhaestudos/shared/types';
	import { formatIsoToBrDate, formatPercentPtBr } from '@planilhaestudos/shared/domain';
	import type { PageData } from './$types';
	import { handleRevisionActionCommand } from '$lib/remote/revisions.remote';
	import { appendDrillMistakesCommand } from '$lib/remote/notebooks.remote';

	let { data }: { data: PageData } = $props();

	let selectedDiscSlug = $state('');
	let drillTopic = $state('');
	let drillLoading = $state(false);
	let drillItems = $state<CebraspeAssertionItem[]>([]);
	let drillSource = $state('');
	let userAnswers = $state<Record<string, 'C' | 'E'>>({});
	let graded = $state(false);
	let savingMistakes = $state(false);
	let mistakesNotice = $state('');

	// Chat Mentor IA Stateful (StudyCoachAgent DO)
	let chatMessages = $state<StudyCoachMessage[]>([]);
	let chatLoadedForPlan = $state('');
	let chatInput = $state('');
	let chatLoading = $state(false);

	$effect(() => {
		if (!selectedDiscSlug && data.disciplines.length > 0) {
			selectedDiscSlug = data.disciplines[0].slug;
		}
		if (data.pendingItems.length > 0 && !drillTopic) {
			drillTopic = data.pendingItems[0].topicLabel;
			if (data.pendingItems[0].discipline) {
				selectedDiscSlug = data.pendingItems[0].discipline.slug;
			}
		}
		if (data.plan.id && chatLoadedForPlan !== data.plan.id) {
			chatLoadedForPlan = data.plan.id;
			void fetch(`/api/coach/${encodeURIComponent(data.plan.id)}`)
				.then((r) => (r.ok ? (r.json() as Promise<{ messages?: StudyCoachMessage[] }>) : null))
				.then((json) => {
					if (json?.messages && json.messages.length > 0) {
						chatMessages = json.messages;
					}
				})
				.catch(() => {
					// Silencioso
				});
		}
	});

	async function sendMistakesToNotebook() {
		const wrongItems = drillItems.filter((item) => userAnswers[item.id] && userAnswers[item.id] !== item.answer);
		if (wrongItems.length === 0) {
			mistakesNotice = 'Nenhum item errado para enviar ao caderno!';
			return;
		}
		savingMistakes = true;
		mistakesNotice = '';
		try {
			const notesText = wrongItems
				.map(
					(i) =>
						`[Erro Simulador CEBRASPE] ${i.statement}\nGabarito: ${i.answer === 'C' ? 'CERTO' : 'ERRADO'} — ${i.explanation}${i.legalBasis ? ` (${i.legalBasis})` : ''}`
				)
				.join('\n\n');
			const res = await appendDrillMistakesCommand({
				planId: data.plan.id,
				disciplineSlug: selectedDiscSlug,
				topicLabel: drillTopic || 'Revisão CEBRASPE',
				notesText
			});
			mistakesNotice = res.created
				? `Novo caderno criado com ${wrongItems.length} erro(s) e marcado como "Em revisão".`
				: `${wrongItems.length} erro(s) adicionado(s) às Dúvidas do caderno existente!`;
		} catch (e) {
			mistakesNotice = e instanceof Error ? e.message : 'Falha ao enviar erros para o caderno.';
		} finally {
			savingMistakes = false;
		}
	}

	let cebraspeScore = $derived.by(() => {
		let correct = 0;
		let wrong = 0;
		let blank = 0;
		for (const item of drillItems) {
			const ans = userAnswers[item.id];
			if (!ans) blank += 1;
			else if (ans === item.answer) correct += 1;
			else wrong += 1;
		}
		// Regra clássica CEBRASPE: 1 errada anula 1 certa
		return {
			correct,
			wrong,
			blank,
			netPoints: correct - wrong
		};
	});

	async function generateDrill(discSlug: string, topic: string) {
		selectedDiscSlug = discSlug;
		drillTopic = topic;
		drillLoading = true;
		graded = false;
		userAnswers = {};
		try {
			const res = await fetch(`/api/coach/${encodeURIComponent(data.plan.id)}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					mode: 'drill',
					disciplineSlug: discSlug,
					topicLabel: topic || 'Jurisprudência Criminal STF e STJ',
					count: 5
				})
			});
			const json = (await res.json()) as {
				items?: CebraspeAssertionItem[];
				source?: string;
			};
			drillItems = json.items ?? [];
			drillSource = json.source ?? '';
		} finally {
			drillLoading = false;
		}
	}

	async function sendCoachChat(ev: SubmitEvent) {
		ev.preventDefault();
		if (!chatInput.trim()) return;
		const text = chatInput.trim();
		chatInput = '';
		chatLoading = true;

		try {
			const res = await fetch(`/api/coach/${encodeURIComponent(data.plan.id)}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					mode: 'chat',
					message: text,
					disciplineSlug: selectedDiscSlug,
					topicLabel: drillTopic
				})
			});
			const json = (await res.json()) as {
				messages?: StudyCoachMessage[];
				reply?: StudyCoachMessage;
			};
			if (json.messages) {
				chatMessages = json.messages;
			} else if (json.reply) {
				chatMessages = [...chatMessages, json.reply];
			}
		} finally {
			chatLoading = false;
		}
	}

	async function advanceRevision(revisionId: string, action: 'complete_and_advance' | 'dismiss') {
		await handleRevisionActionCommand({ revisionId, action });
		await invalidateAll();
	}
</script>

<svelte:head>
	<title>Revisões &lt; 75% &amp; Mentor IA CEBRASPE — Operação PCPE</title>
</svelte:head>

<div class="space-y-6">
	<header class="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
		<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
			<BrainCircuit class="h-4 w-4" />
			<span class="text-xs font-extrabold uppercase">
				Durable Object StudyCoachAgent + Fila de Revisão Espaçada (+24h / +7d / +21d)
			</span>
		</div>
		<h1 class="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
			Central de Revisão Automática (&lt; 75%) &amp; Simulador Certo/Errado CEBRASPE
		</h1>
		<p class="text-xs text-slate-500 dark:text-slate-400">
			Toda sessão com acerto inferior a 75% ou caderno marcado "Em revisão" entra automaticamente nesta fila para treino dirigido.
		</p>
	</header>

	<div class="grid gap-6 lg:grid-cols-12">
		<!-- Fila de Revisão Espaçada -->
		<section class="space-y-3 lg:col-span-5">
			<h2 class="text-xs font-extrabold tracking-wide text-slate-600 uppercase dark:text-slate-300">
				Revisões Pendentes ({data.pendingItems.length})
			</h2>

			{#if data.pendingItems.length === 0}
				<div class="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
					Nenhum tema pendente de revisão! Excelente desempenho (&ge; 75%).
				</div>
			{:else}
				{#each data.pendingItems as item (item.id)}
					<div class="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
						<div class="flex items-center justify-between text-xs">
							<span class="font-bold text-navy-800 dark:text-amber-400">
								{item.discipline?.name ?? 'Disciplina'}
							</span>
							<span class="rounded bg-rose-100 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-300">
								Ciclo {item.stage}/3 · Vence {formatIsoToBrDate(item.dueDate)}
							</span>
						</div>

						<div class="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
							{item.topicLabel}
						</div>

						{#if item.triggerAccuracy != null}
							<p class="mt-1 text-xs text-rose-600 dark:text-rose-400">
								Disparado por bateria com {formatPercentPtBr(item.triggerAccuracy, 1)} de acerto (&lt; 75%)
							</p>
						{/if}

						<div class="mt-3 flex flex-wrap items-center gap-2">
							<button
								type="button"
								onclick={() =>
									generateDrill(
										item.discipline?.slug ?? selectedDiscSlug,
										item.topicLabel
									)}
								class="inline-flex items-center gap-1 rounded-lg bg-navy-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-navy-700 dark:bg-amber-600"
							>
								<Sparkles class="h-3.5 w-3.5" />
								Gerar 5 Itens CEBRASPE
							</button>
							<button
								type="button"
								onclick={() => advanceRevision(item.id, 'complete_and_advance')}
								class="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
							>
								<CheckCircle2 class="h-3.5 w-3.5" />
								Concluir Revisão
							</button>
							<button
								type="button"
								onclick={() => advanceRevision(item.id, 'dismiss')}
								class="rounded-lg px-2 py-1.5 text-xs text-slate-400 hover:text-slate-600"
							>
								Dispensar
							</button>
						</div>
					</div>
				{/each}
			{/if}
		</section>

		<!-- Simulador Certo/Errado CEBRASPE & Chat Mentor IA -->
		<section class="space-y-5 lg:col-span-7">
			<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
				<h2 class="text-sm font-extrabold text-navy-800 uppercase dark:text-white">
					Simulador Rápido Banca CEBRASPE (Certo / Errado)
				</h2>
				<div class="mt-3 grid gap-2.5 sm:grid-cols-12">
					<select
						bind:value={selectedDiscSlug}
						class="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs sm:col-span-4 dark:border-slate-700 dark:bg-slate-800"
					>
						{#each data.disciplines as d (d.id)}
							<option value={d.slug}>{d.shortName}</option>
						{/each}
					</select>
					<input
						type="text"
						bind:value={drillTopic}
						placeholder="Digite qualquer tópico do edital PCPE..."
						class="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-5 dark:border-slate-700 dark:bg-slate-800"
					/>
					<button
						type="button"
						disabled={drillLoading}
						onclick={() => generateDrill(selectedDiscSlug, drillTopic)}
						class="inline-flex items-center justify-center gap-1.5 rounded-lg bg-navy-800 px-3 py-2 text-xs font-bold text-white hover:bg-navy-700 sm:col-span-3 dark:bg-amber-600"
					>
						<Sparkles class="h-3.5 w-3.5" />
						{drillLoading ? 'Gerando...' : 'Gerar Bateria'}
					</button>
				</div>

				{#if drillItems.length > 0}
					<div class="mt-4 space-y-3">
						{#each drillItems as item (item.id)}
							<div class="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
								<p class="leading-relaxed font-medium text-slate-800 dark:text-slate-100">
									<strong>{item.number}.</strong> {item.statement}
								</p>
								<div class="mt-2.5 flex items-center gap-2">
									<button
										type="button"
										onclick={() => (userAnswers[item.id] = 'C')}
										class="rounded-md border px-3 py-1 font-bold transition {userAnswers[item.id] === 'C'
											? 'border-emerald-600 bg-emerald-600 text-white'
											: 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'}"
									>
										CERTO
									</button>
									<button
										type="button"
										onclick={() => (userAnswers[item.id] = 'E')}
										class="rounded-md border px-3 py-1 font-bold transition {userAnswers[item.id] === 'E'
											? 'border-rose-600 bg-rose-600 text-white'
											: 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'}"
									>
										ERRADO
									</button>
									{#if userAnswers[item.id]}
										<button
											type="button"
											onclick={() => {
												const copy = { ...userAnswers };
												delete copy[item.id];
												userAnswers = copy;
											}}
											class="text-[11px] text-slate-400 underline"
										>
											Deixar em branco
										</button>
									{/if}
								</div>

								{#if graded}
									<div
										class="mt-3 rounded border p-2.5 {userAnswers[item.id] === item.answer
											? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
											: 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200'}"
									>
										<div class="font-bold">
											Gabarito Oficial: {item.answer === 'C' ? 'CERTO' : 'ERRADO'}
											{#if !userAnswers[item.id]}(Em branco: 0 pt){:else if userAnswers[item.id] === item.answer}(+1 pt líquido){:else}(-1 pt líquido CEBRASPE){/if}
										</div>
										<p class="mt-1">{item.explanation}</p>
										{#if item.legalBasis}
											<p class="mt-1 font-mono text-[11px] opacity-80">Fundamento: {item.legalBasis}</p>
										{/if}
									</div>
								{/if}
							</div>
						{/each}

						<div class="flex flex-wrap items-center justify-between gap-3 pt-2">
							<div class="flex flex-wrap items-center gap-2">
								<button
									type="button"
									onclick={() => (graded = true)}
									class="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
								>
									Corrigir pelo Critério CEBRASPE (1 Errada Anula 1 Certa)
								</button>
								{#if graded && cebraspeScore.wrong > 0}
									<button
										type="button"
										disabled={savingMistakes}
										onclick={sendMistakesToNotebook}
										class="inline-flex items-center gap-1.5 rounded-lg border border-navy-300 bg-navy-50 px-3 py-2 text-xs font-bold text-navy-800 hover:bg-navy-100 disabled:opacity-50 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300"
									>
										<BookOpen class="h-3.5 w-3.5" />
										{savingMistakes ? 'Enviando...' : `Enviar ${cebraspeScore.wrong} erro(s) p/ Caderno`}
									</button>
								{/if}
							</div>

							{#if graded}
								<div class="tabular-nums rounded-lg bg-navy-800 px-3.5 py-2 font-mono text-xs font-bold text-white dark:bg-amber-500 dark:text-navy-950">
									Certas: {cebraspeScore.correct} | Erradas: {cebraspeScore.wrong} | Branco: {cebraspeScore.blank} → Saldo Líquido: {cebraspeScore.netPoints} pts
								</div>
							{/if}
						</div>
						{#if mistakesNotice}
							<div class="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
								{mistakesNotice}
							</div>
						{/if}
						{#if drillSource}
							<div class="text-[10px] text-slate-400">
								Fonte: StudyCoachAgent Durable Object ({drillSource})
							</div>
						{/if}
					</div>
				{/if}
			</div>

			<!-- Chat Direto com o StudyCoachAgent -->
			<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
				<h3 class="text-xs font-extrabold tracking-wide text-navy-800 uppercase dark:text-amber-400">
					Mentor Tático IA — Diagnóstico de Ciclo &amp; Jurisprudência
				</h3>

				<div class="mt-3 max-h-60 space-y-2.5 overflow-y-auto rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800/50">
					{#if chatMessages.length === 0}
						<p class="text-slate-500 dark:text-slate-400">
							Pergunte ao StudyCoachAgent sobre prioridades de revisão, pegadinhas CEBRASPE em inquérito policial, ou equilíbrio entre Núcleo Duro e Complementares.
						</p>
					{:else}
						{#each chatMessages as msg (msg.id)}
							<div
								class="rounded-lg p-2.5 {msg.role === 'user'
									? 'ml-8 bg-navy-800 text-white'
									: 'mr-8 border border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'}"
							>
								<p class="whitespace-pre-line">{msg.content}</p>
							</div>
						{/each}
					{/if}
				</div>

				<form onsubmit={sendCoachChat} class="mt-3 flex gap-2">
					<input
						type="text"
						bind:value={chatInput}
						placeholder="Pergunte ao Mentor CEBRASPE..."
						class="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
					/>
					<button
						type="submit"
						disabled={chatLoading}
						class="inline-flex items-center gap-1.5 rounded-lg bg-navy-800 px-4 py-2 text-xs font-bold text-white hover:bg-navy-700 disabled:opacity-50 dark:bg-amber-600"
					>
						<Send class="h-3.5 w-3.5" />
						{chatLoading ? '...' : 'Enviar'}
					</button>
				</form>
			</div>
		</section>
	</div>
</div>
