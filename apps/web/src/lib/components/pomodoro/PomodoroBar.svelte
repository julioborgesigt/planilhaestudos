<script lang="ts">
	import {
		CheckCircle2,
		Coffee,
		Pause,
		Play,
		RotateCcw,
		SkipForward,
		Timer,
		Volume2,
		VolumeX,
		Wifi,
		WifiOff
	} from '@lucide/svelte';
	import { pomodoroStore } from '$lib/stores/pomodoro.svelte';
	import { offlineQueue } from '$lib/stores/offline-queue.svelte';

	interface Props {
		planId: string;
		onCompleted?: (blockId: string, minutesSaved: number) => void;
	}

	let { planId, onCompleted }: Props = $props();
	let soundEnabled = $state(true);
	let lastPhase = $state('');

	function playChime() {
		if (!soundEnabled || typeof window === 'undefined') return;
		try {
			const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
			const ctx = new AudioCtx();
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'sine';
			osc.frequency.setValueAtTime(660, ctx.currentTime);
			osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.25);
			gain.gain.setValueAtTime(0.08, ctx.currentTime);
			gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
			osc.connect(gain);
			gain.connect(ctx.destination);
			osc.start();
			osc.stop(ctx.currentTime + 0.6);
		} catch {
			// Ignora se autoplay estiver bloqueado
		}
	}

	$effect(() => {
		const p = pomodoroStore.phase;
		if (lastPhase && lastPhase !== p && (p === 'break_running' || p === 'completed')) {
			playChime();
		}
		lastPhase = p;
	});

	$effect(() => {
		if (planId) {
			pomodoroStore.connect(planId, onCompleted);
		}
		return () => {
			pomodoroStore.disconnect();
		};
	});

	function requestNotificationPermission() {
		if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
			void Notification.requestPermission();
		}
	}
</script>

<div
	class="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95"
>
	<div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
		<div class="flex items-center gap-3">
			<div
				class="flex h-9 w-9 items-center justify-center rounded-lg {pomodoroStore.phase ===
				'break_running'
					? 'bg-emerald-600 text-white'
					: pomodoroStore.phase === 'focus_running'
						? 'bg-navy-800 text-white dark:bg-amber-600'
						: 'bg-slate-100 text-navy-800 dark:bg-slate-800 dark:text-slate-200'}"
			>
				{#if pomodoroStore.phase === 'break_running'}
					<Coffee class="h-4 w-4" />
				{:else}
					<Timer class="h-4 w-4" />
				{/if}
			</div>

			<div>
				<div class="flex items-center gap-2">
					<span class="font-mono text-lg font-bold tracking-tight tabular-nums text-slate-900 dark:text-white">
						{pomodoroStore.formattedCountdown}
					</span>
					<span
						class="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300"
					>
						{#if pomodoroStore.phase === 'focus_running'}
							Foco 45m · Giro {pomodoroStore.currentPomodoroIndex}/{pomodoroStore.totalPomodorosTarget}
						{:else if pomodoroStore.phase === 'break_running'}
							Pausa 15m
						{:else if pomodoroStore.phase === 'paused'}
							Pausado ({pomodoroStore.currentPomodoroIndex}/{pomodoroStore.totalPomodorosTarget})
						{:else if pomodoroStore.phase === 'completed'}
							Bloco Concluído
						{:else}
							Pomodoro 45/15 Pronto
						{/if}
					</span>
				</div>
				<p class="max-w-xs truncate text-xs text-slate-500 sm:max-w-md dark:text-slate-400">
					{#if pomodoroStore.activeBlockTitle}
						<span class="font-medium text-slate-700 dark:text-slate-200">{pomodoroStore.activeBlockTitle}</span>
						{#if pomodoroStore.disciplineName}
							— {pomodoroStore.disciplineName}
						{/if}
					{:else}
						Selecione "Iniciar Pomodoro" em qualquer bloco na Estação Hoje
					{/if}
				</p>
			</div>
		</div>

		<div class="flex items-center gap-2">
			{#if pomodoroStore.phase === 'focus_running' || pomodoroStore.phase === 'break_running'}
				<button
					type="button"
					onclick={() => pomodoroStore.dispatch({ type: 'PAUSE' })}
					class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
				>
					<Pause class="h-3.5 w-3.5" />
					Pausar
				</button>
			{:else if pomodoroStore.phase === 'paused'}
				<button
					type="button"
					onclick={() => {
						requestNotificationPermission();
						void pomodoroStore.dispatch({ type: 'RESUME' });
					}}
					class="inline-flex items-center gap-1.5 rounded-lg bg-navy-800 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-navy-700 dark:bg-amber-600 dark:hover:bg-amber-500"
				>
					<Play class="h-3.5 w-3.5" />
					Retomar
				</button>
			{/if}

			{#if pomodoroStore.phase === 'break_running'}
				<button
					type="button"
					onclick={() => pomodoroStore.dispatch({ type: 'SKIP_BREAK' })}
					class="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
				>
					<SkipForward class="h-3.5 w-3.5" />
					Pular Pausa
				</button>
			{/if}

			{#if pomodoroStore.activeBlockId && pomodoroStore.phase !== 'idle' && pomodoroStore.phase !== 'completed'}
				<button
					type="button"
					onclick={() =>
						pomodoroStore.dispatch({
							type: 'COMPLETE_NOW',
							saveMinutes: pomodoroStore.plannedMinutes
						})}
					class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-emerald-500"
					title="Concluir bloco e lançar os minutos líquidos planejados no D1"
				>
					<CheckCircle2 class="h-3.5 w-3.5" />
					Concluir ({pomodoroStore.plannedMinutes}m)
				</button>
				<button
					type="button"
					onclick={() => pomodoroStore.dispatch({ type: 'RESET' })}
					class="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
					title="Resetar cronômetro"
				>
					<RotateCcw class="h-3.5 w-3.5" />
				</button>
			{/if}

			<button
				type="button"
				onclick={() => (soundEnabled = !soundEnabled)}
				class="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
				title={soundEnabled ? 'Silenciar alerta sonoro do Pomodoro' : 'Ativar alerta sonoro do Pomodoro'}
				aria-label={soundEnabled ? 'Silenciar som' : 'Ativar som'}
			>
				{#if soundEnabled}
					<Volume2 class="h-3.5 w-3.5" />
				{:else}
					<VolumeX class="h-3.5 w-3.5 text-slate-400" />
				{/if}
			</button>

			<div
				class="hidden items-center gap-1.5 border-l border-slate-200 pl-2.5 text-[11px] sm:flex dark:border-slate-800"
				title={pomodoroStore.connectedWs
					? 'Sincronizado via WebSocket Durable Object na borda Cloudflare'
					: 'Modo autônomo local / HTTP'}
			>
				{#if offlineQueue.isOnline}
					<Wifi class="h-3.5 w-3.5 {pomodoroStore.connectedWs ? 'text-emerald-500' : 'text-slate-400'}" />
					<span class="text-slate-500 dark:text-slate-400">
						{pomodoroStore.connectedWs ? 'DO Live' : 'Online'}
					</span>
				{:else}
					<WifiOff class="h-3.5 w-3.5 text-amber-500" />
					<span class="font-medium text-amber-600">
						Offline ({offlineQueue.pendingCount})
					</span>
				{/if}
			</div>
		</div>
	</div>
</div>
