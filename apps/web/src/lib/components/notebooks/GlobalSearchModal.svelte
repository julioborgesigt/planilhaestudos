<script lang="ts">
	import { Search, Sparkles, X } from '@lucide/svelte';
	import { searchNotebooksQuery } from '$lib/remote/notebooks.remote';

	interface Props {
		open: boolean;
		planId: string;
		onClose: () => void;
	}

	let { open, planId, onClose }: Props = $props();

	let searchTerm = $state('');
	let loading = $state(false);
	let modeUsed = $state<string>('');
	let results = $state<
		Array<{
			id: string;
			studyDate: string;
			topicText: string;
			leiSecaArticles: string;
			jurisprudencia: string;
			summaryNotes: string;
			discipline: { name: string; slug: string } | null;
			score: number;
		}>
	>([]);

	async function runSearch() {
		if (searchTerm.trim().length < 2) {
			results = [];
			return;
		}
		loading = true;
		try {
			const res = await searchNotebooksQuery({
				planId,
				query: searchTerm.trim(),
				topK: 8
			});
			results = res.results;
			modeUsed = res.mode;
		} catch {
			results = [];
		} finally {
			loading = false;
		}
	}
</script>

{#if open}
	<div class="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-16 backdrop-blur-xs">
		<div class="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
			<div class="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
				<Search class="h-4 w-4 text-slate-400" />
				<input
					type="text"
					bind:value={searchTerm}
					onkeydown={(e) => e.key === 'Enter' && runSearch()}
					placeholder="Buscar nos 12 cadernos (Lei Seca, STF/STJ, resumos)... Pressione Enter"
					class="w-full bg-transparent text-sm text-slate-900 focus:outline-hidden dark:text-white"
				/>
				<button
					type="button"
					onclick={runSearch}
					class="rounded-md bg-navy-800 px-3 py-1 text-xs font-semibold text-white hover:bg-navy-700 dark:bg-amber-600"
				>
					{loading ? '...' : 'Buscar'}
				</button>
				<button
					type="button"
					onclick={onClose}
					class="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
				>
					<X class="h-4 w-4" />
				</button>
			</div>

			<div class="max-h-96 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
				{#if results.length === 0}
					<div class="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
						<Sparkles class="mx-auto mb-2 h-5 w-5 text-amber-500" />
						Busca híbrida via <strong>Cloudflare Vectorize (@cf/baai/bge-m3)</strong> + D1 SQL.
						Digite um tema, artigo ou súmula e pressione Enter.
					</div>
				{:else}
					{#each results as item (item.id)}
						<a
							href="/cadernos?disciplina={item.discipline?.slug ?? ''}&entry={encodeURIComponent(item.id)}"
							onclick={onClose}
							class="block px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70"
						>
							<div class="flex items-center justify-between text-xs">
								<span class="font-bold text-navy-800 dark:text-amber-400">
									{item.discipline?.name ?? 'Caderno'}
								</span>
								<span class="font-mono text-[11px] text-slate-400">{item.studyDate}</span>
							</div>
							<div class="mt-0.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
								{item.topicText}
							</div>
							{#if item.jurisprudencia || item.summaryNotes || item.leiSecaArticles}
								<p class="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
									{item.jurisprudencia || item.summaryNotes || item.leiSecaArticles}
								</p>
							{/if}
						</a>
					{/each}
				{/if}
			</div>

			{#if modeUsed}
				<div class="border-t border-slate-100 bg-slate-50 px-4 py-1.5 text-[11px] text-slate-400 dark:border-slate-800 dark:bg-slate-950">
					Motor utilizado: {modeUsed === 'hybrid_vectorize' ? 'Cloudflare Vectorize Semântico + D1' : 'Cloudflare D1 Full-Text'}
				</div>
			{/if}
		</div>
	</div>
{/if}
