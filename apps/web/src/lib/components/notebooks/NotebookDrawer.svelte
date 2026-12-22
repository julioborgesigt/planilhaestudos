<script lang="ts">
	import { BookOpen, Check, Scale, AlertTriangle, FileText, X } from '@lucide/svelte';
	import type { NotebookReviewStatus, StudyTypeCode } from '@planilhaestudos/shared/types';
	import { saveNotebookEntryCommand } from '$lib/remote/notebooks.remote';

	interface Props {
		open: boolean;
		planId: string;
		disciplineId: string;
		disciplineName: string;
		studyBlockId: string | null;
		editalTopicId: string | null;
		studyDate: string;
		topicText: string;
		studyType: StudyTypeCode | null;
		initialEntry?: {
			id: string;
			leiSecaArticles: string;
			jurisprudencia: string;
			summaryNotes: string;
			doubtsAttention: string;
			reviewStatus: NotebookReviewStatus;
		} | null;
		onClose: () => void;
		onSaved?: () => void;
	}

	let {
		open,
		planId,
		disciplineId,
		disciplineName,
		studyBlockId,
		editalTopicId,
		studyDate,
		topicText,
		studyType,
		initialEntry = null,
		onClose,
		onSaved
	}: Props = $props();

	let entryId = $state<string | undefined>(undefined);
	let leiSecaArticles = $state('');
	let jurisprudencia = $state('');
	let summaryNotes = $state('');
	let doubtsAttention = $state('');
	let reviewStatus = $state<NotebookReviewStatus>('nao');
	let saving = $state(false);
	let savedFlash = $state(false);
	let errorMsg = $state('');

	$effect(() => {
		if (open) {
			entryId = initialEntry?.id;
			leiSecaArticles = initialEntry?.leiSecaArticles ?? '';
			jurisprudencia = initialEntry?.jurisprudencia ?? '';
			summaryNotes = initialEntry?.summaryNotes ?? '';
			doubtsAttention = initialEntry?.doubtsAttention ?? '';
			reviewStatus = initialEntry?.reviewStatus ?? 'nao';
			errorMsg = '';
		}
	});

	async function handleSave() {
		if (!topicText.trim()) {
			errorMsg = 'Defina o Assunto / Tópico no bloco antes de salvar no caderno.';
			return;
		}
		saving = true;
		errorMsg = '';
		try {
			const res = await saveNotebookEntryCommand({
				entryId,
				planId,
				disciplineId,
				studyBlockId,
				editalTopicId,
				studyDate,
				topicText: topicText.trim(),
				studyType,
				leiSecaArticles,
				jurisprudencia,
				summaryNotes,
				doubtsAttention,
				reviewStatus
			});
			entryId = res.entryId;
			savedFlash = true;
			setTimeout(() => (savedFlash = false), 2000);
			onSaved?.();
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Erro ao salvar anotação.';
		} finally {
			saving = false;
		}
	}
</script>

{#if open}
	<div class="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
		<div
			class="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
		>
			<div class="flex items-center justify-between border-b border-slate-200 bg-navy-800 px-5 py-4 text-white dark:border-slate-800">
				<div>
					<span class="text-[11px] font-semibold tracking-wider text-amber-300 uppercase">
						Caderno Sincronizado — {disciplineName}
					</span>
					<h3 class="mt-0.5 line-clamp-1 text-base font-bold">
						{topicText || 'Defina o tópico da sessão'}
					</h3>
				</div>
				<button
					type="button"
					onclick={onClose}
					class="rounded-lg p-1.5 text-slate-200 hover:bg-white/10"
					aria-label="Fechar caderno"
				>
					<X class="h-5 w-5" />
				</button>
			</div>

			<div class="flex-1 space-y-4 overflow-y-auto p-5">
				{#if errorMsg}
					<div class="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
						{errorMsg}
					</div>
				{/if}

				<div>
					<label for="nb-leiseca" class="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase dark:text-slate-300">
						<BookOpen class="h-3.5 w-3.5 text-navy-700 dark:text-amber-400" />
						Subtópico / Artigos (Lei Seca)
					</label>
					<textarea
						id="nb-leiseca"
						rows="3"
						bind:value={leiSecaArticles}
						placeholder="Ex.: Arts. 13 a 25 do CP; Art. 5º, XI, CF/88..."
						class="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm focus:border-navy-700 focus:bg-white focus:outline-hidden dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
					></textarea>
				</div>

				<div>
					<label for="nb-juris" class="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase dark:text-slate-300">
						<Scale class="h-3.5 w-3.5 text-navy-700 dark:text-amber-400" />
						Jurisprudência (STF / STJ / Súmulas)
					</label>
					<textarea
						id="nb-juris"
						rows="3"
						bind:value={jurisprudencia}
						placeholder="Ex.: STF Tema 280 (entrada forçada em domicílio exige fundadas razões devidamente justificadas)..."
						class="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm focus:border-navy-700 focus:bg-white focus:outline-hidden dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
					></textarea>
				</div>

				<div>
					<label for="nb-resumo" class="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase dark:text-slate-300">
						<FileText class="h-3.5 w-3.5 text-navy-700 dark:text-amber-400" />
						Anotações / Resumo do Dia
					</label>
					<textarea
						id="nb-resumo"
						rows="6"
						bind:value={summaryNotes}
						placeholder="Síntese objetiva focada nas pegadinhas CEBRASPE..."
						class="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm focus:border-navy-700 focus:bg-white focus:outline-hidden dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
					></textarea>
				</div>

				<div>
					<label for="nb-duvidas" class="mb-1 flex items-center gap-1.5 text-xs font-bold text-rose-700 uppercase dark:text-rose-400">
						<AlertTriangle class="h-3.5 w-3.5" />
						Dúvidas / Pontos de Atenção
					</label>
					<textarea
						id="nb-duvidas"
						rows="2"
						bind:value={doubtsAttention}
						placeholder="Exceções de prazos, divergência STF vs. STJ, itens errados..."
						class="w-full rounded-lg border border-rose-200 bg-rose-50/40 px-3 py-2 text-sm focus:border-rose-500 focus:bg-white focus:outline-hidden dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-slate-100"
					></textarea>
				</div>

				<div class="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
					<span class="text-xs font-semibold text-slate-700 dark:text-slate-300">Revisado? (Coluna H)</span>
					<select
						bind:value={reviewStatus}
						class="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
					>
						<option value="nao">Não</option>
						<option value="em_revisao">Em revisão (enviar p/ fila)</option>
						<option value="sim">Sim</option>
					</select>
				</div>
			</div>

			<div class="flex items-center justify-between border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
				<span class="text-xs text-slate-500">
					Indexado automaticamente no Cloudflare Vectorize
				</span>
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={onClose}
						class="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
					>
						Fechar
					</button>
					<button
						type="button"
						disabled={saving}
						onclick={handleSave}
						class="inline-flex items-center gap-1.5 rounded-lg bg-navy-800 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-700 disabled:opacity-50 dark:bg-amber-600 dark:hover:bg-amber-500"
					>
						{#if savedFlash}
							<Check class="h-4 w-4" />
							Salvo!
						{:else}
							{saving ? 'Salvando...' : 'Salvar no Caderno'}
						{/if}
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}
