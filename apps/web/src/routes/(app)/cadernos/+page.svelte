<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import {
		BookMarked,
		Check,
		FileDown,
		Mic,
		Paperclip,
		Plus,
		Printer,
		Trash2,
		Upload
	} from '@lucide/svelte';
	import {
		NOTEBOOK_REVIEW_LABELS,
		STUDY_TYPE_LABELS,
		type NotebookReviewStatus,
		type StudyTypeCode
	} from '@planilhaestudos/shared/types';
	import { formatIsoToBrDate } from '@planilhaestudos/shared/domain';
	import type { PageData } from './$types';
	import {
		deleteNotebookAttachmentCommand,
		deleteNotebookEntryCommand,
		saveNotebookEntryCommand
	} from '$lib/remote/notebooks.remote';

	let { data }: { data: PageData } = $props();

	let reviewFilter = $state<'all' | NotebookReviewStatus>('all');
	let selectedEntryId = $state<string | null>(null);

	// Formulário de edição / nova anotação
	let formEntryId = $state<string | undefined>(undefined);
	let formDate = $state(new Date().toISOString().slice(0, 10));
	let formTopic = $state('');
	let formStudyType = $state<StudyTypeCode>('teoria_questoes');
	let formLeiSeca = $state('');
	let formJuris = $state('');
	let formSummary = $state('');
	let formDoubts = $state('');
	let formReviewStatus = $state<NotebookReviewStatus>('nao');
	let saving = $state(false);
	let savedFlash = $state(false);
	let uploading = $state(false);
	let recording = $state(false);
	let statusNotice = $state('');

	let filteredEntries = $derived(
		data.entries.filter((e) => reviewFilter === 'all' || e.reviewStatus === reviewFilter)
	);

	function selectEntry(entry: (typeof data.entries)[number]) {
		selectedEntryId = entry.id;
		formEntryId = entry.id;
		formDate = entry.studyDate;
		formTopic = entry.topicText;
		formStudyType = entry.studyType ?? 'teoria_questoes';
		formLeiSeca = entry.leiSecaArticles;
		formJuris = entry.jurisprudencia;
		formSummary = entry.summaryNotes;
		formDoubts = entry.doubtsAttention;
		formReviewStatus = entry.reviewStatus;
		statusNotice = '';
	}

	function startNewNote() {
		selectedEntryId = null;
		formEntryId = undefined;
		formDate = data.plan.startDate;
		formTopic = '';
		formStudyType = 'teoria_questoes';
		formLeiSeca = '';
		formJuris = '';
		formSummary = '';
		formDoubts = '';
		formReviewStatus = 'nao';
		statusNotice = '';
	}

	$effect(() => {
		const requestedId = page.url.searchParams.get('entry');
		if (requestedId && selectedEntryId !== requestedId) {
			const match = data.entries.find((e) => e.id === requestedId);
			if (match) {
				selectEntry(match);
				return;
			}
		}
		if (data.entries.length > 0 && !selectedEntryId && formEntryId === undefined && !formTopic) {
			selectEntry(data.entries[0]);
		}
	});

	async function handleDeleteEntry() {
		if (!formEntryId) return;
		if (!confirm('Excluir esta anotação do caderno e seus anexos no R2?')) return;
		try {
			await deleteNotebookEntryCommand({ entryId: formEntryId });
			startNewNote();
			statusNotice = 'Anotação excluída e removida do índice Vectorize.';
			await invalidateAll();
		} catch (e) {
			statusNotice = e instanceof Error ? e.message : 'Erro ao excluir anotação.';
		}
	}

	async function handleDeleteAttachment(attachmentId: string) {
		try {
			await deleteNotebookAttachmentCommand({ attachmentId });
			statusNotice = 'Anexo removido do Cloudflare R2.';
			await invalidateAll();
		} catch (e) {
			statusNotice = e instanceof Error ? e.message : 'Erro ao remover anexo.';
		}
	}

	async function handleSaveNote(ev: SubmitEvent) {
		ev.preventDefault();
		if (!data.activeDiscipline || !formTopic.trim()) return;
		saving = true;
		statusNotice = '';
		try {
			const res = await saveNotebookEntryCommand({
				entryId: formEntryId,
				planId: data.plan.id,
				disciplineId: data.activeDiscipline.id,
				studyDate: formDate,
				topicText: formTopic.trim(),
				studyType: formStudyType,
				leiSecaArticles: formLeiSeca,
				jurisprudencia: formJuris,
				summaryNotes: formSummary,
				doubtsAttention: formDoubts,
				reviewStatus: formReviewStatus
			});
			formEntryId = res.entryId;
			selectedEntryId = res.entryId;
			savedFlash = true;
			setTimeout(() => (savedFlash = false), 1800);
			await invalidateAll();
		} catch (e) {
			statusNotice = e instanceof Error ? e.message : 'Erro ao salvar caderno.';
		} finally {
			saving = false;
		}
	}

	async function handleFileUpload(ev: Event) {
		const input = ev.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file || !formEntryId) return;
		uploading = true;
		statusNotice = '';
		try {
			const fd = new FormData();
			fd.set('file', file);
			const res = await fetch(`/api/notebooks/${encodeURIComponent(formEntryId)}/attachments`, {
				method: 'POST',
				body: fd
			});
			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { error?: string };
				throw new Error(err.error || 'Falha no upload para Cloudflare R2.');
			}
			statusNotice = `Arquivo "${file.name}" salvo no Cloudflare R2!`;
			await invalidateAll();
		} catch (e) {
			statusNotice = e instanceof Error ? e.message : 'Erro no upload R2.';
		} finally {
			uploading = false;
			input.value = '';
		}
	}

	let mediaRecorder: MediaRecorder | null = null;
	let audioChunks: Blob[] = [];

	async function toggleVoiceDictation() {
		if (typeof window === 'undefined') return;

		// Se já está gravando via MediaRecorder (Workers AI Whisper), encerra e envia
		if (mediaRecorder && mediaRecorder.state === 'recording') {
			mediaRecorder.stop();
			return;
		}

		// Tenta gravar via MediaRecorder → /api/voice/transcribe (Workers AI Whisper)
		if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
			try {
				const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
				audioChunks = [];
				mediaRecorder = new MediaRecorder(stream);
				recording = true;
				statusNotice = 'Gravando áudio... clique novamente em "Parar e Transcrever" para enviar ao Workers AI Whisper.';
				mediaRecorder.ondataavailable = (ev) => {
					if (ev.data.size > 0) audioChunks.push(ev.data);
				};
				mediaRecorder.onstop = async () => {
					recording = false;
					stream.getTracks().forEach((t) => t.stop());
					const blob = new Blob(audioChunks, { type: mediaRecorder?.mimeType || 'audio/webm' });
					statusNotice = 'Transcrevendo com Workers AI Whisper...';
					try {
						const res = await fetch('/api/voice/transcribe', {
							method: 'POST',
							body: await blob.arrayBuffer()
						});
						const json = (await res.json()) as { ok?: boolean; text?: string; error?: string };
						if (json.ok && json.text) {
							formSummary = formSummary ? `${formSummary}\n${json.text}` : json.text;
							statusNotice = 'Áudio transcrito via Workers AI Whisper!';
						} else {
							statusNotice = json.error || 'Não foi possível transcrever o áudio.';
						}
					} catch {
						statusNotice = 'Erro ao enviar áudio para transcrição.';
					}
					mediaRecorder = null;
				};
				mediaRecorder.start();
				return;
			} catch {
				// Cai para Web Speech API caso microfone/MediaRecorder falhe
			}
		}

		const SpeechRec =
			(window as unknown as { SpeechRecognition?: new () => SpeechRecognition; webkitSpeechRecognition?: new () => SpeechRecognition })
				.SpeechRecognition ||
			(window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognition }).webkitSpeechRecognition;

		interface SpeechRecognition {
			lang: string;
			interimResults: boolean;
			onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
			onend: () => void;
			onerror: () => void;
			start: () => void;
		}

		if (!SpeechRec) {
			statusNotice = 'Seu navegador não suporta gravação de voz.';
			return;
		}

		const rec = new SpeechRec();
		rec.lang = 'pt-BR';
		rec.interimResults = false;
		recording = true;
		rec.onresult = (ev) => {
			const text = ev.results[0]?.[0]?.transcript ?? '';
			if (text) {
				formSummary = formSummary ? `${formSummary}\n${text}` : text;
			}
		};
		rec.onend = () => (recording = false);
		rec.onerror = () => (recording = false);
		rec.start();
	}

	let activeEntryAttachments = $derived(
		data.entries.find((e) => e.id === formEntryId)?.attachments ?? []
	);
</script>

<svelte:head>
	<title>Cadernos Jurídicos ({data.activeDiscipline?.shortName ?? '12 Disciplinas'}) — Operação PCPE</title>
</svelte:head>

<div class="space-y-5">
	<header class="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
		<div>
			<div class="flex items-center gap-2 text-navy-800 dark:text-amber-400">
				<BookMarked class="h-4 w-4" />
				<span class="text-xs font-extrabold uppercase">
					Abas 6 a 17 — Cadernos Sincronizados + R2 + Vectorize IA
				</span>
			</div>
			<h1 class="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
				Caderno de Anotações — {data.activeDiscipline?.name ?? 'Disciplinas'}
			</h1>
			<p class="text-xs text-slate-500 dark:text-slate-400">
				Grupo: {data.activeDiscipline?.group === 'nucleo_duro' ? 'Núcleo Duro' : 'Complementares'} |
				Sincronização relacional direta com os blocos estudados (zero risco de desalinhamento de Chave_Sync).
			</p>
		</div>

		<div class="flex items-center gap-2">
			<a
				href="/api/plan/io?planId={data.plan.id}&format=html-print"
				target="_blank"
				rel="noreferrer"
				class="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
			>
				<Printer class="h-3.5 w-3.5" />
				Apostila Geral (PDF / Print)
			</a>
			<button
				type="button"
				onclick={startNewNote}
				class="inline-flex items-center gap-1.5 rounded-xl bg-navy-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-navy-700 dark:bg-amber-600"
			>
				<Plus class="h-3.5 w-3.5" />
				Nova Anotação Avulsa
			</button>
		</div>
	</header>

	<div class="grid gap-5 lg:grid-cols-12">
		<!-- Navegação das 12 Disciplinas -->
		<aside class="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 lg:col-span-3 dark:border-slate-800 dark:bg-slate-900">
			<div class="px-2 py-1 text-[11px] font-bold text-slate-400 uppercase">
				12 Cadernos do Edital
			</div>
			{#each data.disciplines as disc (disc.id)}
				{@const active = data.activeDiscipline?.id === disc.id}
				<a
					href="/cadernos?disciplina={disc.slug}"
					onclick={() => (selectedEntryId = null)}
					class="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-semibold transition {active
						? 'bg-navy-800 text-white dark:bg-amber-500 dark:text-navy-950'
						: 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}"
				>
					<span class="truncate">{disc.shortName}</span>
					<span class="tabular-nums rounded-full bg-black/10 px-2 py-0.5 font-mono text-[10px] dark:bg-white/10">
						{disc.notesCount}
					</span>
				</a>
			{/each}
		</aside>

		<!-- Lista de Tópicos Anotados na Disciplina -->
		<section class="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-3 dark:border-slate-800 dark:bg-slate-900">
			<div class="flex items-center justify-between border-b border-slate-100 p-3 dark:border-slate-800">
				<span class="text-xs font-bold text-slate-700 dark:text-slate-200">
					Entradas ({filteredEntries.length})
				</span>
				<select
					bind:value={reviewFilter}
					class="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
				>
					<option value="all">Todos</option>
					<option value="nao">Não revisados</option>
					<option value="em_revisao">Em revisão</option>
					<option value="sim">Revisados</option>
				</select>
			</div>

			<div class="max-h-[560px] flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
				{#if filteredEntries.length === 0}
					<div class="p-6 text-center text-xs text-slate-400">
						Nenhuma anotação neste caderno ainda. Registre um bloco com tópico ou clique em "Nova Anotação Avulsa".
					</div>
				{:else}
					{#each filteredEntries as entry (entry.id)}
						<button
							type="button"
							onclick={() => selectEntry(entry)}
							class="w-full px-3.5 py-3 text-left transition {formEntryId === entry.id
								? 'bg-navy-50/80 border-l-4 border-navy-800 dark:bg-slate-800/90 dark:border-amber-500'
								: 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}"
						>
							<div class="flex items-center justify-between text-[11px] text-slate-400">
								<span class="font-mono">{formatIsoToBrDate(entry.studyDate)}</span>
								<span
									class="rounded px-1.5 py-0.5 text-[10px] font-bold {entry.reviewStatus === 'sim'
										? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
										: entry.reviewStatus === 'em_revisao'
											? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
											: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}"
								>
									{NOTEBOOK_REVIEW_LABELS[entry.reviewStatus]}
								</span>
							</div>
							<div class="mt-1 line-clamp-2 text-xs font-bold text-slate-800 dark:text-slate-100">
								{entry.topicText}
							</div>
						</button>
					{/each}
				{/if}
			</div>
		</section>

		<!-- Editor Estruturado de 4 Quadrantes (Colunas A..H do Caderno Excel) -->
		<form
			onsubmit={handleSaveNote}
			class="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900"
		>
			{#if statusNotice}
				<div class="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
					{statusNotice}
				</div>
			{/if}

			<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
				<div>
					<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase">Data (Col A)</label>
					<input
						type="date"
						bind:value={formDate}
						required
						class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
					/>
				</div>
				<div>
					<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase">Tipo (Col C)</label>
					<select
						bind:value={formStudyType}
						class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
					>
						{#each Object.entries(STUDY_TYPE_LABELS) as [code, label] (code)}
							<option value={code}>{label}</option>
						{/each}
					</select>
				</div>
				<div>
					<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase">Revisado? (Col H)</label>
					<select
						bind:value={formReviewStatus}
						class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
					>
						<option value="nao">Não</option>
						<option value="em_revisao">Em revisão</option>
						<option value="sim">Sim</option>
					</select>
				</div>
			</div>

			<div>
				<label class="mb-1 block text-[11px] font-bold text-slate-500 uppercase">
					Assunto / Tópico (Col B — Edital ou Livre)
				</label>
				<input
					type="text"
					required
					list="nb-edital-topics"
					bind:value={formTopic}
					placeholder="Selecione um tópico da disciplina ou digite..."
					class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
				/>
				<datalist id="nb-edital-topics">
					{#each data.topics as tp (tp.id)}
						<option value={tp.label}></option>
					{/each}
				</datalist>
			</div>

			<div class="grid gap-3 sm:grid-cols-2">
				<div>
					<label class="mb-1 block text-[11px] font-bold text-navy-800 uppercase dark:text-amber-400">
						Subtópico / Artigos de Lei Seca (Col D)
					</label>
					<textarea
						rows="4"
						bind:value={formLeiSeca}
						placeholder="Dispositivos legais essenciais e prazos..."
						class="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs focus:bg-white dark:border-slate-700 dark:bg-slate-800/70"
					></textarea>
				</div>
				<div>
					<label class="mb-1 block text-[11px] font-bold text-navy-800 uppercase dark:text-amber-400">
						Jurisprudência STF / STJ (Col E)
					</label>
					<textarea
						rows="4"
						bind:value={formJuris}
						placeholder="Súmulas, Informativos e teses de Repercussão Geral..."
						class="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs focus:bg-white dark:border-slate-700 dark:bg-slate-800/70"
					></textarea>
				</div>
			</div>

			<div>
				<div class="mb-1 flex items-center justify-between">
					<label class="text-[11px] font-bold text-slate-700 uppercase dark:text-slate-300">
						Anotações / Resumo do Dia (Col F)
					</label>
					<button
						type="button"
						onclick={toggleVoiceDictation}
						class="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
					>
						<Mic class="h-3 w-3 {recording ? 'text-rose-500 animate-pulse' : ''}" />
						{recording ? 'Ouvindo...' : 'Ditar Resumo'}
					</button>
				</div>
				<textarea
					rows="5"
					bind:value={formSummary}
					placeholder="Resumo estruturado do estudo..."
					class="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs focus:bg-white dark:border-slate-700 dark:bg-slate-800/70"
				></textarea>
			</div>

			<div>
				<label class="mb-1 block text-[11px] font-bold text-rose-700 uppercase dark:text-rose-400">
					Dúvidas / Pontos de Atenção (Col G)
				</label>
				<textarea
					rows="2"
					bind:value={formDoubts}
					placeholder="Pegadinhas recorrentes da banca CEBRASPE..."
					class="w-full rounded-lg border border-rose-200 bg-rose-50/30 px-3 py-2 text-xs focus:bg-white dark:border-rose-900/50 dark:bg-rose-950/20"
				></textarea>
			</div>

			<!-- Anexos no Cloudflare R2 -->
			{#if formEntryId}
				<div class="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
					<div class="flex items-center justify-between">
						<span class="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
							<Paperclip class="h-3.5 w-3.5" />
							Anexos Cloudflare R2 ({activeEntryAttachments.length})
						</span>
						<label class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900">
							<Upload class="h-3 w-3" />
							{uploading ? 'Enviando R2...' : 'Anexar PDF / Mapa Mental'}
							<input type="file" class="hidden" onchange={handleFileUpload} />
						</label>
					</div>

					{#if activeEntryAttachments.length > 0}
						<ul class="mt-2 space-y-1 text-xs">
							{#each activeEntryAttachments as att (att.id)}
								<li class="flex items-center justify-between gap-2">
									<a
										href="/api/files/{att.r2Key}"
										target="_blank"
										rel="noreferrer"
										class="inline-flex items-center gap-1.5 text-navy-700 hover:underline dark:text-amber-400"
									>
										<FileDown class="h-3.5 w-3.5" />
										{att.fileName} ({Math.round(att.sizeBytes / 1024)} KB)
									</a>
									<button
										type="button"
										onclick={() => handleDeleteAttachment(att.id)}
										class="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/60"
										title="Excluir anexo do R2"
									>
										<Trash2 class="h-3.5 w-3.5" />
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			{/if}

			<div class="flex flex-wrap items-center justify-between gap-2">
				{#if formEntryId}
					<button
						type="button"
						onclick={handleDeleteEntry}
						class="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300"
					>
						<Trash2 class="h-3.5 w-3.5" />
						Excluir Anotação
					</button>
				{:else}
					<span></span>
				{/if}
				<button
					type="submit"
					disabled={saving}
					class="inline-flex items-center gap-1.5 rounded-xl bg-navy-800 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-navy-700 disabled:opacity-50 dark:bg-amber-600"
				>
					{#if savedFlash}
						<Check class="h-4 w-4" />
						Caderno Salvo & Enfileirado no Vectorize!
					{:else}
						{saving ? 'Salvando...' : 'Salvar Anotação no Caderno'}
					{/if}
				</button>
			</div>
		</form>
	</div>
</div>
