<script lang="ts">
	import type { ComputedDisciplineRow } from '@planilhaestudos/shared/domain';

	interface Props {
		rows: ComputedDisciplineRow[];
	}

	let { rows }: Props = $props();
	let hoveredSlug = $state<string | null>(null);

	const palette = [
		'#1B365D',
		'#25487A',
		'#1D4ED8',
		'#0369A1',
		'#0F766E',
		'#D97706',
		'#B45309',
		'#7C3AED',
		'#9333EA',
		'#059669',
		'#4F46E5',
		'#15803D'
	];

	const radius = 64;
	const circumference = 2 * Math.PI * radius;

	let segments = $derived.by(() => {
		const total = rows.reduce((s, r) => s + r.examQuestions, 0) || 100;
		let offsetAcc = 0;
		return rows.map((r, idx) => {
			const ratio = r.examQuestions / total;
			const dash = ratio * circumference;
			const seg = {
				...r,
				color: palette[idx % palette.length],
				dash,
				gap: circumference - dash,
				offset: -offsetAcc
			};
			offsetAcc += dash;
			return seg;
		});
	});

	let activeSegment = $derived(segments.find((s) => s.slug === hoveredSlug) ?? null);
	let totalQuestions = $derived(rows.reduce((s, r) => s + r.examQuestions, 0));
</script>

<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
	<div class="mb-4">
		<h3 class="text-sm font-bold tracking-tight text-navy-800 uppercase dark:text-white">
			Distribuição da Prova ({totalQuestions} Questões)
		</h3>
		<p class="text-xs text-slate-500 dark:text-slate-400">
			Núcleo Duro (64%) + Complementares (36%) — Banca CEBRASPE
		</p>
	</div>

	<div class="flex flex-col items-center gap-5 sm:flex-row">
		<div class="relative flex h-44 w-44 shrink-0 items-center justify-center">
			<svg viewBox="0 0 160 160" class="h-full w-full -rotate-90">
				{#each segments as seg (seg.slug)}
					<circle
						cx="80"
						cy="80"
						r={radius}
						fill="transparent"
						stroke={seg.color}
						stroke-width={hoveredSlug === seg.slug ? 24 : 20}
						stroke-dasharray="{seg.dash} {seg.gap}"
						stroke-dashoffset={seg.offset}
						class="cursor-pointer transition-all duration-150"
						role="img"
						aria-label="{seg.name}: {seg.examQuestions} questões"
						onmouseenter={() => (hoveredSlug = seg.slug)}
						onmouseleave={() => (hoveredSlug = null)}
					/>
				{/each}
			</svg>
			<div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
				{#if activeSegment}
					<span class="max-w-24 truncate text-[11px] font-semibold text-slate-500 dark:text-slate-400">
						{activeSegment.shortName}
					</span>
					<span class="tabular-nums text-xl font-extrabold text-navy-800 dark:text-white">
						{activeSegment.examQuestions}q
					</span>
					<span class="tabular-nums text-[11px] text-slate-500">
						{(activeSegment.examWeight * 100).toFixed(0)}%
					</span>
				{:else}
					<span class="text-[11px] font-medium text-slate-500 dark:text-slate-400">CEBRASPE</span>
					<span class="tabular-nums text-2xl font-extrabold text-navy-800 dark:text-white">
						{totalQuestions}
					</span>
					<span class="text-[10px] text-slate-400 uppercase">Questões</span>
				{/if}
			</div>
		</div>

		<div class="grid w-full grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
			{#each segments as seg (seg.slug)}
				<div
					class="flex items-center justify-between rounded px-1.5 py-1 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70"
					role="listitem"
					onmouseenter={() => (hoveredSlug = seg.slug)}
					onmouseleave={() => (hoveredSlug = null)}
				>
					<span class="flex items-center gap-1.5 truncate">
						<span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background:{seg.color}"></span>
						<span class="truncate text-slate-700 dark:text-slate-200">{seg.shortName}</span>
					</span>
					<span class="tabular-nums font-mono font-semibold text-slate-600 dark:text-slate-300">
						{seg.examQuestions}
					</span>
				</div>
			{/each}
		</div>
	</div>
</div>
