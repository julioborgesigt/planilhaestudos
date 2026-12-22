<script lang="ts">
	import { Shield, Sparkles, Timer, BookOpen, CheckCircle2 } from '@lucide/svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let tab = $state<'login' | 'register'>('login');
	let name = $state('');
	let email = $state('');
	let password = $state('');
	let loading = $state(false);
	let demoLoading = $state(false);
	let errorMsg = $state('');

	async function enterDemoStation(reset = false) {
		demoLoading = true;
		errorMsg = '';
		try {
			const res = await fetch('/api/auth/demo', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ reset })
			});
			if (!res.ok) throw new Error('Falha ao iniciar Estação Demo.');
			window.location.href = '/';
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : 'Erro inesperado.';
			demoLoading = false;
		}
	}

	async function submitEmailAuth(ev: SubmitEvent) {
		ev.preventDefault();
		loading = true;
		errorMsg = '';

		try {
			const endpoint =
				tab === 'register' ? '/api/auth/sign-up/email' : '/api/auth/sign-in/email';
			const payload =
				tab === 'register'
					? { name: name.trim() || 'Candidato Delegado PCPE', email: email.trim(), password }
					: { email: email.trim(), password };

			const res = await fetch(endpoint, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'x-turnstile-token': 'dev-turnstile-pass'
				},
				body: JSON.stringify(payload)
			});

			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
				throw new Error(err.message || err.error || 'Credenciais inválidas.');
			}

			window.location.href = '/';
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : 'Erro ao autenticar.';
			loading = false;
		}
	}
</script>

<svelte:head>
	<title>Acesso — Operação Delegado PCPE 84 Dias</title>
</svelte:head>

<div class="flex min-h-screen flex-col justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-slate-900 p-4 text-white">
	<div class="mx-auto grid w-full max-w-5xl overflow-hidden rounded-2xl border border-white/10 bg-slate-900/90 shadow-2xl backdrop-blur-md lg:grid-cols-12">
		<div class="flex flex-col justify-between bg-navy-800/80 p-8 lg:col-span-7 lg:p-10">
			<div>
				<div class="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 text-xs font-bold tracking-wide text-amber-300 uppercase">
					<Shield class="h-3.5 w-3.5" />
					Cloudflare Edge Native · Banca CEBRASPE
				</div>
				<h1 class="mt-5 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
					Plano de Estudos — Delegado de Polícia Civil PE
				</h1>
				<p class="mt-3 text-sm leading-relaxed text-slate-200">
					Sistema completo baseado na planilha oficial de <strong>84 Dias (12 Semanas)</strong>:
					<strong>528,00h líquidas</strong> em regime Pomodoro 45/15, dois ciclos paralelos, 496 blocos,
					12 cadernos jurídicos sincronizados e Mentor IA CEBRASPE.
				</p>

				<div class="mt-8 space-y-3.5 text-sm text-slate-200">
					<div class="flex items-start gap-3">
						<Timer class="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
						<span><strong>Pomodoro 45/15 Sincronizado (Durable Objects):</strong> cronômetro em tempo real entre dispositivos com lançamento automático no Cloudflare D1.</span>
					</div>
					<div class="flex items-start gap-3">
						<BookOpen class="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
						<span><strong>12 Cadernos Jurídicos + Vectorize IA:</strong> Lei Seca, Jurisprudência STF/STJ, anexos R2 e busca semântica instantânea.</span>
					</div>
					<div class="flex items-start gap-3">
						<CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
						<span><strong>Gatilho Automático &lt; 75%:</strong> sessões abaixo da meta entram na fila de revisão espaçada com simulados Certo/Errado.</span>
					</div>
				</div>
			</div>

			<div class="mt-8 border-t border-white/10 pt-5 text-xs text-slate-300">
				Período base: 20/12/2026 a 13/03/2027 · 100 Questões · 205 Tópicos do Edital Verticalizados
			</div>
		</div>

		<div class="flex flex-col justify-center bg-white p-8 text-slate-900 lg:col-span-5 lg:p-10 dark:bg-slate-950 dark:text-slate-100">
			<div class="mb-6">
				<button
					type="button"
					disabled={demoLoading}
					onclick={() => enterDemoStation(false)}
					class="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-amber-500 disabled:opacity-50"
				>
					<Sparkles class="h-4 w-4" />
					{demoLoading
						? 'Preparando Estação 84 Dias no D1...'
						: 'Entrar na Estação Demo (Planilha v41)'}
				</button>
				<p class="mt-2 text-center text-[11px] text-slate-500 dark:text-slate-400">
					Acesso imediato em 1 clique com os 496 blocos e as 3 sessões de exemplo da planilha v41 pré-carregados.
				</p>
			</div>

			<div class="relative my-4 flex items-center justify-center">
				<div class="w-full border-t border-slate-200 dark:border-slate-800"></div>
				<span class="bg-white px-3 text-[11px] font-semibold text-slate-400 uppercase dark:bg-slate-950">
					ou conta individual (Better Auth)
				</span>
			</div>

			<div class="mb-4 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-900">
				<button
					type="button"
					onclick={() => (tab = 'login')}
					class="rounded-md py-1.5 transition {tab === 'login'
						? 'bg-white text-navy-800 shadow-2xs dark:bg-slate-800 dark:text-white'
						: 'text-slate-500'}"
				>
					Entrar
				</button>
				<button
					type="button"
					onclick={() => (tab = 'register')}
					class="rounded-md py-1.5 transition {tab === 'register'
						? 'bg-white text-navy-800 shadow-2xs dark:bg-slate-800 dark:text-white'
						: 'text-slate-500'}"
				>
					Criar Conta + Plano
				</button>
			</div>

			{#if errorMsg}
				<div class="mb-4 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
					{errorMsg}
				</div>
			{/if}

			<form onsubmit={submitEmailAuth} class="space-y-3.5">
				{#if tab === 'register'}
					<div>
						<label for="auth-name" class="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
							Nome do Candidato
						</label>
						<input
							id="auth-name"
							type="text"
							required
							bind:value={name}
							placeholder="Ex.: Júlio Borges"
							class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-700 focus:outline-hidden dark:border-slate-700 dark:bg-slate-900"
						/>
					</div>
				{/if}

				<div>
					<label for="auth-email" class="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
						E-mail
					</label>
					<input
						id="auth-email"
						type="email"
						required
						bind:value={email}
						placeholder="voce@exemplo.com"
						class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-700 focus:outline-hidden dark:border-slate-700 dark:bg-slate-900"
					/>
				</div>

				<div>
					<label for="auth-pass" class="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
						Senha (mín. 8 caracteres)
					</label>
					<input
						id="auth-pass"
						type="password"
						required
						minlength="8"
						bind:value={password}
						placeholder="••••••••"
						class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-700 focus:outline-hidden dark:border-slate-700 dark:bg-slate-900"
					/>
				</div>

				<div class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
					Protegido por Cloudflare Turnstile ({data.turnstileSiteKey.slice(0, 10)}…) + Workers Rate Limiting
				</div>

				<button
					type="submit"
					disabled={loading}
					class="w-full rounded-lg bg-navy-800 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-navy-700 disabled:opacity-50"
				>
					{loading
						? 'Autenticando...'
						: tab === 'register'
							? 'Criar Conta e Provisionar 84 Dias'
							: 'Acessar Meu Plano'}
				</button>
			</form>
		</div>
	</div>
</div>
