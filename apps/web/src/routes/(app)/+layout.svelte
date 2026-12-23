<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import {
		BarChart3,
		BookMarked,
		BrainCircuit,
		CalendarCheck2,
		CalendarDays,
		Flame,
		LogOut,
		Moon,
		Search,
		Settings2,
		Shield,
		Sun,
		Table2
	} from '@lucide/svelte';
	import type { LayoutData } from './$types';
	import PomodoroBar from '$lib/components/pomodoro/PomodoroBar.svelte';
	import GlobalSearchModal from '$lib/components/notebooks/GlobalSearchModal.svelte';
	import { offlineQueue } from '$lib/stores/offline-queue.svelte';
	import { updateStudyBlockCommand } from '$lib/remote/blocks.remote';
	import { saveNotebookEntryCommand } from '$lib/remote/notebooks.remote';
	import { switchActivePlanCommand } from '$lib/remote/plan.remote';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();

	let searchOpen = $state(false);
	let isDark = $state(false);
	let mobileMenuOpen = $state(false);

	const navItems = [
		{ href: '/', label: 'Dashboard', icon: BarChart3 },
		{ href: '/hoje', label: 'Estação Hoje', icon: Flame },
		{ href: '/sessoes', label: 'Sessões (496)', icon: Table2 },
		{ href: '/cronograma', label: 'Cronograma (84d)', icon: CalendarDays },
		{ href: '/agenda', label: 'Agenda & iCal', icon: CalendarCheck2 },
		{ href: '/cadernos', label: '12 Cadernos IA', icon: BookMarked },
		{ href: '/revisoes', label: 'Revisões & Coach', icon: BrainCircuit },
		{ href: '/plano', label: 'Ciclos & Edital', icon: Settings2 }
	];

	$effect(() => {
		if (typeof document !== 'undefined') {
			isDark = document.documentElement.classList.contains('dark');
		}
		offlineQueue.init(async (item) => {
			if (item.kind === 'block_update') {
				await updateStudyBlockCommand(item.payload as Parameters<typeof updateStudyBlockCommand>[0]);
			} else if (item.kind === 'notebook_save') {
				await saveNotebookEntryCommand(item.payload as Parameters<typeof saveNotebookEntryCommand>[0]);
			}
		});
	});

	function toggleTheme() {
		if (typeof document === 'undefined') return;
		isDark = !isDark;
		document.documentElement.classList.toggle('dark', isDark);
		localStorage.setItem('pcpe-theme', isDark ? 'dark' : 'light');
	}

	function handleGlobalKeydown(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			searchOpen = !searchOpen;
		}
	}

	async function handleLogout() {
		await Promise.allSettled([
			fetch('/api/auth/demo', { method: 'DELETE' }),
			fetch('/api/auth/sign-out', { method: 'POST' })
		]);
		window.location.href = '/login';
	}

	async function handlePlanSwitch(ev: Event) {
		const target = ev.currentTarget as HTMLSelectElement;
		await switchActivePlanCommand({ planId: target.value });
		await invalidateAll();
	}

	async function onPomodoroBlockCompleted(blockId: string, minutesSaved: number) {
		try {
			await updateStudyBlockCommand({
				blockId,
				minutesStudied: minutesSaved
			});
			await invalidateAll();
		} catch {
			// Persistido também pelo alarm() do Durable Object
		}
	}

	function isActiveRoute(href: string, pathname: string): boolean {
		if (href === '/') return pathname === '/';
		return pathname === href || pathname.startsWith(`${href}/`);
	}
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<div class="flex min-h-screen bg-slate-50 dark:bg-slate-950">
	<!-- Sidebar Desktop Institucional #1B365D -->
	<aside
		class="hidden w-64 shrink-0 flex-col border-r border-navy-900 bg-navy-800 text-white lg:flex dark:border-slate-800 dark:bg-slate-900"
	>
		<div class="border-b border-white/10 p-5">
			<div class="flex items-center gap-2.5">
				<div class="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500 text-navy-950 shadow-sm">
					<Shield class="h-5 w-5" />
				</div>
				<div>
					<div class="text-sm font-extrabold tracking-tight">OPERAÇÃO PCPE</div>
					<div class="text-[11px] text-slate-300">84 Dias · Pomodoro 45/15</div>
				</div>
			</div>

			{#if data.plans.length > 1}
				<select
					value={data.activePlanId}
					onchange={handlePlanSwitch}
					aria-label="Selecionar plano ativo"
					class="mt-3 w-full rounded-lg border border-white/15 bg-navy-900 px-2.5 py-1.5 text-xs text-white"
				>
					{#each data.plans as p (p.id)}
						<option value={p.id}>{p.name}</option>
					{/each}
				</select>
			{/if}
		</div>

		<div class="px-3 pt-3">
			<button
				type="button"
				onclick={() => (searchOpen = true)}
				class="flex w-full items-center justify-between rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-xs text-slate-200 transition hover:bg-white/15"
			>
				<span class="flex items-center gap-2">
					<Search class="h-3.5 w-3.5 text-amber-300" />
					Buscar nos Cadernos...
				</span>
				<kbd class="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px]">Ctrl+K</kbd>
			</button>
		</div>

		<nav class="flex-1 space-y-1 px-3 py-4">
			{#each navItems as item (item.href)}
				{@const active = isActiveRoute(item.href, page.url.pathname)}
				{@const Icon = item.icon}
				<a
					href={item.href}
					class="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition {active
						? 'bg-amber-500 text-navy-950 shadow-sm'
						: 'text-slate-200 hover:bg-white/10 hover:text-white'}"
				>
					<Icon class="h-4 w-4 shrink-0" />
					{item.label}
				</a>
			{/each}
		</nav>

		<div class="border-t border-white/10 p-4 text-xs">
			<div class="mb-3 truncate font-medium text-slate-200" title={data.user.email}>
				{data.user.name}
			</div>
			<div class="flex items-center justify-between gap-2">
				<button
					type="button"
					onclick={toggleTheme}
					class="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-slate-200 hover:bg-white/10"
					title="Alternar Modo Noturno (04:00 AM)"
				>
					{#if isDark}
						<Sun class="h-3.5 w-3.5 text-amber-300" />
						Claro
					{:else}
						<Moon class="h-3.5 w-3.5" />
						Modo 04h
					{/if}
				</button>
				<button
					type="button"
					onclick={handleLogout}
					class="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-slate-200 hover:bg-rose-500/20 hover:text-rose-200"
				>
					<LogOut class="h-3.5 w-3.5" />
					Sair
				</button>
			</div>
		</div>
	</aside>

	<!-- Conteúdo Principal + Barra Pomodoro Sticky -->
	<div class="flex min-w-0 flex-1 flex-col pb-16 lg:pb-0">
		<PomodoroBar planId={data.activePlanId} onCompleted={onPomodoroBlockCompleted} />

		<!-- Topbar Mobile -->
		<div class="flex items-center justify-between border-b border-slate-200 bg-navy-800 px-4 py-2.5 text-white lg:hidden dark:border-slate-800">
			<span class="text-xs font-extrabold tracking-wide uppercase">Operação PCPE 84d</span>
			<div class="flex items-center gap-2">
				<button
					type="button"
					onclick={() => (searchOpen = true)}
					class="rounded p-1.5 hover:bg-white/10"
					aria-label="Buscar nos cadernos"
				>
					<Search class="h-4 w-4" />
				</button>
				<button
					type="button"
					onclick={toggleTheme}
					class="rounded p-1.5 hover:bg-white/10"
					aria-label="Alternar tema"
				>
					{#if isDark}
						<Sun class="h-4 w-4 text-amber-300" />
					{:else}
						<Moon class="h-4 w-4" />
					{/if}
				</button>
			</div>
		</div>

		<main class="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
			{@render children()}
		</main>
	</div>

	<!-- Navegação Inferior Mobile com acesso completo -->
	<nav
		class="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white/95 py-1.5 text-[10px] font-semibold backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
	>
		{#each [navItems[0], navItems[1], navItems[2], navItems[5]] as mItem (mItem.href)}
			{@const active = isActiveRoute(mItem.href, page.url.pathname)}
			{@const Icon = mItem.icon}
			<a
				href={mItem.href}
				onclick={() => (mobileMenuOpen = false)}
				class="flex flex-col items-center gap-0.5 py-1 {active
					? 'text-navy-800 dark:text-amber-400'
					: 'text-slate-500 dark:text-slate-400'}"
			>
				<Icon class="h-4 w-4" />
				<span class="truncate">{mItem.label.split(' ')[0]}</span>
			</a>
		{/each}
		<button
			type="button"
			onclick={() => (mobileMenuOpen = !mobileMenuOpen)}
			class="flex flex-col items-center gap-0.5 py-1 {mobileMenuOpen
				? 'text-navy-800 dark:text-amber-400'
				: 'text-slate-500 dark:text-slate-400'}"
		>
			<Settings2 class="h-4 w-4" />
			<span>Mais</span>
		</button>
	</nav>

	{#if mobileMenuOpen}
		<div class="fixed inset-0 z-40 flex items-end bg-slate-950/50 lg:hidden">
			<div class="w-full rounded-t-2xl border-t border-slate-200 bg-white p-4 pb-20 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
				<div class="mb-3 flex items-center justify-between">
					<span class="text-xs font-extrabold tracking-wide text-navy-800 uppercase dark:text-amber-400">
						Todas as Telas
					</span>
					<button
						type="button"
						onclick={() => (mobileMenuOpen = false)}
						class="rounded-md px-2 py-1 text-xs font-semibold text-slate-500"
					>
						Fechar
					</button>
				</div>
				<div class="grid grid-cols-2 gap-2">
					{#each [navItems[3], navItems[4], navItems[6], navItems[7]] as extraItem (extraItem.href)}
						{@const Icon = extraItem.icon}
						<a
							href={extraItem.href}
							onclick={() => (mobileMenuOpen = false)}
							class="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
						>
							<Icon class="h-4 w-4 text-navy-700 dark:text-amber-400" />
							{extraItem.label}
						</a>
					{/each}
				</div>
				<div class="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
					<span class="truncate text-xs text-slate-500">{data.user.name}</span>
					<button
						type="button"
						onclick={handleLogout}
						class="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
					>
						<LogOut class="h-3.5 w-3.5" />
						Sair
					</button>
				</div>
			</div>
		</div>
	{/if}
</div>

<GlobalSearchModal
	open={searchOpen}
	planId={data.activePlanId}
	onClose={() => (searchOpen = false)}
/>
