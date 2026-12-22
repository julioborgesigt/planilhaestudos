import { DurableObject } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { ensureD1Schema } from '@planilhaestudos/shared/db/migrate';
import * as schema from '@planilhaestudos/shared/db/schema';
import type {
	PomodoroClientEvent,
	PomodoroPhase,
	PomodoroServerEvent,
	PomodoroStateSnapshot
} from '@planilhaestudos/shared/types';

type PomodoroSqlRow = {
	id: number;
	plan_id: string;
	active_block_id: string | null;
	active_block_title: string | null;
	discipline_name: string | null;
	planned_minutes: number;
	study_duration_sec: number;
	break_duration_sec: number;
	phase: string;
	paused_from_phase: string | null;
	current_pomodoro_index: number;
	total_pomodoros_target: number;
	accumulated_focus_sec: number;
	remaining_sec_on_pause: number | null;
	phase_started_at_ms: number | null;
	phase_ends_at_ms: number | null;
};

interface InternalPomodoroState {
	planId: string;
	activeBlockId: string | null;
	activeBlockTitle: string | null;
	disciplineName: string | null;
	plannedMinutes: number;
	studyDurationSec: number;
	breakDurationSec: number;
	phase: PomodoroPhase;
	pausedFromPhase: 'focus_running' | 'break_running' | null;
	currentPomodoroIndex: number;
	totalPomodorosTarget: number;
	accumulatedFocusSec: number;
	remainingSecOnPause: number | null;
	phaseStartedAtMs: number | null;
	phaseEndsAtMs: number | null;
}

export class PomodoroTimerDO extends DurableObject<Env> {
	private sqlInitialized = false;

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		this.ensureSqlTable();
	}

	private ensureSqlTable(): void {
		if (this.sqlInitialized) return;
		this.ctx.storage.sql.exec(`
			CREATE TABLE IF NOT EXISTS pomodoro_state (
				id INTEGER PRIMARY KEY CHECK (id = 1),
				plan_id TEXT NOT NULL DEFAULT '',
				active_block_id TEXT,
				active_block_title TEXT,
				discipline_name TEXT,
				planned_minutes INTEGER NOT NULL DEFAULT 45,
				study_duration_sec INTEGER NOT NULL DEFAULT 2700,
				break_duration_sec INTEGER NOT NULL DEFAULT 900,
				phase TEXT NOT NULL DEFAULT 'idle',
				paused_from_phase TEXT,
				current_pomodoro_index INTEGER NOT NULL DEFAULT 1,
				total_pomodoros_target INTEGER NOT NULL DEFAULT 1,
				accumulated_focus_sec INTEGER NOT NULL DEFAULT 0,
				remaining_sec_on_pause INTEGER,
				phase_started_at_ms INTEGER,
				phase_ends_at_ms INTEGER
			);
		`);
		this.ctx.storage.sql.exec(`
			INSERT OR IGNORE INTO pomodoro_state (
				id, plan_id, planned_minutes, study_duration_sec, break_duration_sec,
				phase, current_pomodoro_index, total_pomodoros_target, accumulated_focus_sec
			) VALUES (1, '', 45, 2700, 900, 'idle', 1, 1, 0);
		`);
		this.sqlInitialized = true;
	}

	private readState(planIdHint?: string | null): InternalPomodoroState {
		this.ensureSqlTable();
		const rows = this.ctx.storage.sql
			.exec<PomodoroSqlRow>('SELECT * FROM pomodoro_state WHERE id = 1 LIMIT 1')
			.toArray();
		const row = rows[0];
		const resolvedPlanId =
			planIdHint && planIdHint.trim().length > 0 ? planIdHint.trim() : (row?.plan_id ?? '');

		if (row && resolvedPlanId && row.plan_id !== resolvedPlanId) {
			this.ctx.storage.sql.exec('UPDATE pomodoro_state SET plan_id = ? WHERE id = 1', resolvedPlanId);
		}

		return {
			planId: resolvedPlanId,
			activeBlockId: row?.active_block_id ?? null,
			activeBlockTitle: row?.active_block_title ?? null,
			disciplineName: row?.discipline_name ?? null,
			plannedMinutes: Number(row?.planned_minutes ?? 45),
			studyDurationSec: Number(row?.study_duration_sec ?? 2700),
			breakDurationSec: Number(row?.break_duration_sec ?? 900),
			phase: (row?.phase as PomodoroPhase) ?? 'idle',
			pausedFromPhase:
				row?.paused_from_phase === 'focus_running' || row?.paused_from_phase === 'break_running'
					? row.paused_from_phase
					: null,
			currentPomodoroIndex: Number(row?.current_pomodoro_index ?? 1),
			totalPomodorosTarget: Number(row?.total_pomodoros_target ?? 1),
			accumulatedFocusSec: Number(row?.accumulated_focus_sec ?? 0),
			remainingSecOnPause:
				row?.remaining_sec_on_pause != null ? Number(row.remaining_sec_on_pause) : null,
			phaseStartedAtMs: row?.phase_started_at_ms != null ? Number(row.phase_started_at_ms) : null,
			phaseEndsAtMs: row?.phase_ends_at_ms != null ? Number(row.phase_ends_at_ms) : null
		};
	}

	private writeState(state: InternalPomodoroState): void {
		this.ensureSqlTable();
		this.ctx.storage.sql.exec(
			`UPDATE pomodoro_state SET
				plan_id = ?,
				active_block_id = ?,
				active_block_title = ?,
				discipline_name = ?,
				planned_minutes = ?,
				study_duration_sec = ?,
				break_duration_sec = ?,
				phase = ?,
				paused_from_phase = ?,
				current_pomodoro_index = ?,
				total_pomodoros_target = ?,
				accumulated_focus_sec = ?,
				remaining_sec_on_pause = ?,
				phase_started_at_ms = ?,
				phase_ends_at_ms = ?
			WHERE id = 1`,
			state.planId,
			state.activeBlockId,
			state.activeBlockTitle,
			state.disciplineName,
			state.plannedMinutes,
			state.studyDurationSec,
			state.breakDurationSec,
			state.phase,
			state.pausedFromPhase,
			state.currentPomodoroIndex,
			state.totalPomodorosTarget,
			state.accumulatedFocusSec,
			state.remainingSecOnPause,
			state.phaseStartedAtMs,
			state.phaseEndsAtMs
		);
	}

	private toSnapshot(state: InternalPomodoroState): PomodoroStateSnapshot {
		return {
			...state,
			serverNowMs: Date.now()
		};
	}

	private broadcast(event: PomodoroServerEvent): void {
		const payload = JSON.stringify(event);
		for (const ws of this.ctx.getWebSockets()) {
			try {
				ws.send(payload);
			} catch {
				// Ignora conexões já encerradas
			}
		}
	}

	private async creditBlockMinutesInD1(params: {
		blockId: string | null;
		planIdHint: string;
		minutesToCredit: number;
		pomodorosDelta: number;
	}): Promise<string> {
		let resolvedPlanId = params.planIdHint;
		if (!params.blockId || params.minutesToCredit <= 0) {
			if (resolvedPlanId) {
				await this.invalidateDashboardCache(resolvedPlanId);
			}
			return resolvedPlanId;
		}

		await ensureD1Schema(this.env.DB);
		const db = drizzle(this.env.DB, { schema });

		const existingRows = await db
			.select()
			.from(schema.studyBlocks)
			.where(eq(schema.studyBlocks.id, params.blockId))
			.limit(1);
		const block = existingRows[0];

		if (block) {
			resolvedPlanId = block.planId || resolvedPlanId;
			const prevMinutes = block.minutesStudied ?? 0;
			const nextMinutes = prevMinutes + params.minutesToCredit;
			const nextPomodoros = (block.pomodorosCompleted ?? 0) + Math.max(0, params.pomodorosDelta);
			const now = new Date();
			const completedAt =
				nextMinutes >= block.plannedMinutes ? (block.completedAt ?? now) : block.completedAt;

			await db
				.update(schema.studyBlocks)
				.set({
					minutesStudied: nextMinutes,
					pomodorosCompleted: nextPomodoros,
					completedAt,
					updatedAt: now
				})
				.where(eq(schema.studyBlocks.id, block.id));
		}

		if (resolvedPlanId) {
			await this.invalidateDashboardCache(resolvedPlanId);
		}
		if (params.planIdHint && params.planIdHint !== resolvedPlanId) {
			await this.invalidateDashboardCache(params.planIdHint);
		}

		return resolvedPlanId;
	}

	private async invalidateDashboardCache(planId: string): Promise<void> {
		if (!planId) return;
		try {
			await this.env.CACHE_KV.delete(`dash:${planId}`);
		} catch {
			// Ignora falha transitória de KV
		}
	}

	private async resolvePlanIdFromBlockIfNeeded(
		blockId: string,
		currentPlanId: string
	): Promise<string> {
		if (currentPlanId) return currentPlanId;
		try {
			await ensureD1Schema(this.env.DB);
			const db = drizzle(this.env.DB, { schema });
			const rows = await db
				.select({ planId: schema.studyBlocks.planId })
				.from(schema.studyBlocks)
				.where(eq(schema.studyBlocks.id, blockId))
				.limit(1);
			return rows[0]?.planId ?? '';
		} catch {
			return currentPlanId;
		}
	}

	async processCommand(
		event: PomodoroClientEvent,
		planIdHint?: string | null
	): Promise<PomodoroStateSnapshot> {
		const state = this.readState(planIdHint);
		const now = Date.now();

		switch (event.type) {
			case 'START_BLOCK': {
				const studyMinutes = Math.max(1, event.studyMinutes ?? 45);
				const breakMinutes = Math.max(1, event.breakMinutes ?? 15);
				const plannedMinutes = Math.max(1, event.plannedMinutes || 45);
				const studyDurationSec = Math.round(studyMinutes * 60);
				const breakDurationSec = Math.round(breakMinutes * 60);
				const totalPomodorosTarget = Math.max(1, Math.round(plannedMinutes / studyMinutes));
				const resolvedPlanId = await this.resolvePlanIdFromBlockIfNeeded(
					event.blockId,
					state.planId
				);

				state.planId = resolvedPlanId;
				state.activeBlockId = event.blockId;
				state.activeBlockTitle = event.blockTitle;
				state.disciplineName = event.disciplineName ?? null;
				state.plannedMinutes = plannedMinutes;
				state.studyDurationSec = studyDurationSec;
				state.breakDurationSec = breakDurationSec;
				state.phase = 'focus_running';
				state.pausedFromPhase = null;
				state.currentPomodoroIndex = 1;
				state.totalPomodorosTarget = totalPomodorosTarget;
				state.accumulatedFocusSec = 0;
				state.remainingSecOnPause = null;
				state.phaseStartedAtMs = now;
				state.phaseEndsAtMs = now + studyDurationSec * 1000;

				this.writeState(state);
				await this.ctx.storage.setAlarm(state.phaseEndsAtMs);
				const snapshot = this.toSnapshot(state);
				this.broadcast({ type: 'STATE_SYNC', state: snapshot });
				return snapshot;
			}

			case 'PAUSE': {
				if (state.phase === 'focus_running' || state.phase === 'break_running') {
					const remainingMs = Math.max(0, (state.phaseEndsAtMs ?? now) - now);
					const remainingSec = Math.max(1, Math.ceil(remainingMs / 1000));
					if (state.phase === 'focus_running' && state.phaseStartedAtMs != null) {
						const elapsedFocusSec = Math.max(
							0,
							Math.min(state.studyDurationSec, Math.floor((now - state.phaseStartedAtMs) / 1000))
						);
						state.accumulatedFocusSec += elapsedFocusSec;
					}
					state.pausedFromPhase = state.phase;
					state.phase = 'paused';
					state.remainingSecOnPause = remainingSec;
					state.phaseStartedAtMs = null;
					state.phaseEndsAtMs = null;

					await this.ctx.storage.deleteAlarm();
					this.writeState(state);
				}
				const snapshot = this.toSnapshot(state);
				this.broadcast({ type: 'STATE_SYNC', state: snapshot });
				return snapshot;
			}

			case 'RESUME': {
				if (state.phase === 'paused' && state.pausedFromPhase) {
					const fallbackSec =
						state.pausedFromPhase === 'focus_running'
							? state.studyDurationSec
							: state.breakDurationSec;
					const resumeSec = Math.max(1, state.remainingSecOnPause ?? fallbackSec);
					state.phase = state.pausedFromPhase;
					state.pausedFromPhase = null;
					state.remainingSecOnPause = null;
					state.phaseStartedAtMs = now;
					state.phaseEndsAtMs = now + resumeSec * 1000;

					this.writeState(state);
					await this.ctx.storage.setAlarm(state.phaseEndsAtMs);
				}
				const snapshot = this.toSnapshot(state);
				this.broadcast({ type: 'STATE_SYNC', state: snapshot });
				return snapshot;
			}

			case 'SKIP_BREAK': {
				const isInBreak =
					state.phase === 'break_running' ||
					(state.phase === 'paused' && state.pausedFromPhase === 'break_running');
				if (isInBreak) {
					if (state.currentPomodoroIndex < state.totalPomodorosTarget) {
						state.currentPomodoroIndex += 1;
						state.phase = 'focus_running';
						state.pausedFromPhase = null;
						state.remainingSecOnPause = null;
						state.phaseStartedAtMs = now;
						state.phaseEndsAtMs = now + state.studyDurationSec * 1000;
						this.writeState(state);
						await this.ctx.storage.setAlarm(state.phaseEndsAtMs);
					} else {
						state.phase = 'completed';
						state.pausedFromPhase = null;
						state.remainingSecOnPause = null;
						state.phaseStartedAtMs = null;
						state.phaseEndsAtMs = null;
						await this.ctx.storage.deleteAlarm();
						this.writeState(state);
					}
				}
				const snapshot = this.toSnapshot(state);
				this.broadcast({ type: 'STATE_SYNC', state: snapshot });
				return snapshot;
			}

			case 'COMPLETE_NOW': {
				let accumulatedSec = state.accumulatedFocusSec;
				if (state.phase === 'focus_running' && state.phaseStartedAtMs != null) {
					const elapsed = Math.max(
						0,
						Math.min(state.studyDurationSec, Math.floor((now - state.phaseStartedAtMs) / 1000))
					);
					accumulatedSec += elapsed;
				}
				const minutesToCredit =
					event.saveMinutes ?? Math.max(1, Math.round(accumulatedSec / 60));
				const studyMinUnit = Math.max(1, Math.round(state.studyDurationSec / 60));
				const pomodorosDelta = Math.max(1, Math.floor(minutesToCredit / studyMinUnit));

				const resolvedPlanId = await this.creditBlockMinutesInD1({
					blockId: state.activeBlockId,
					planIdHint: state.planId,
					minutesToCredit,
					pomodorosDelta
				});

				await this.ctx.storage.deleteAlarm();
				state.planId = resolvedPlanId;
				state.accumulatedFocusSec = Math.max(accumulatedSec, minutesToCredit * 60);
				state.phase = 'completed';
				state.pausedFromPhase = null;
				state.remainingSecOnPause = null;
				state.phaseStartedAtMs = null;
				state.phaseEndsAtMs = null;

				this.writeState(state);
				const snapshot = this.toSnapshot(state);
				this.broadcast({ type: 'STATE_SYNC', state: snapshot });
				return snapshot;
			}

			case 'RESET': {
				await this.ctx.storage.deleteAlarm();
				state.activeBlockId = null;
				state.activeBlockTitle = null;
				state.disciplineName = null;
				state.phase = 'idle';
				state.pausedFromPhase = null;
				state.currentPomodoroIndex = 1;
				state.totalPomodorosTarget = 1;
				state.accumulatedFocusSec = 0;
				state.remainingSecOnPause = null;
				state.phaseStartedAtMs = null;
				state.phaseEndsAtMs = null;

				this.writeState(state);
				const snapshot = this.toSnapshot(state);
				this.broadcast({ type: 'STATE_SYNC', state: snapshot });
				return snapshot;
			}

			case 'PING': {
				return this.toSnapshot(state);
			}
		}
	}

	override async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const planIdParam = url.searchParams.get('planId');

		if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
			const pair = new WebSocketPair();
			const client = pair[0];
			const server = pair[1];

			this.ctx.acceptWebSocket(server);
			const snapshot = this.toSnapshot(this.readState(planIdParam));
			try {
				server.send(JSON.stringify({ type: 'STATE_SYNC', state: snapshot } satisfies PomodoroServerEvent));
			} catch {
				// Conexão ainda em handshake
			}
			return new Response(null, { status: 101, webSocket: client });
		}

		if (request.method === 'GET' && url.pathname === '/state') {
			const snapshot = this.toSnapshot(this.readState(planIdParam));
			return Response.json(snapshot);
		}

		if (request.method === 'POST' && url.pathname === '/command') {
			try {
				const raw = (await request.json()) as PomodoroClientEvent & { planId?: string };
				const snapshot = await this.processCommand(raw, raw.planId ?? planIdParam);
				return Response.json(snapshot);
			} catch (err) {
				const message = err instanceof Error ? err.message : 'Comando Pomodoro inválido';
				return Response.json({ error: message }, { status: 400 });
			}
		}

		return Response.json({ status: 'ok', object: 'PomodoroTimerDO' });
	}

	override async alarm(): Promise<void> {
		const state = this.readState();
		const now = Date.now();

		if (state.phase === 'focus_running') {
			const previousPhase: PomodoroPhase = 'focus_running';
			const minutesCredited = Math.max(1, Math.round(state.studyDurationSec / 60));
			state.accumulatedFocusSec += state.studyDurationSec;

			const resolvedPlanId = await this.creditBlockMinutesInD1({
				blockId: state.activeBlockId,
				planIdHint: state.planId,
				minutesToCredit: minutesCredited,
				pomodorosDelta: 1
			});
			state.planId = resolvedPlanId;

			if (state.currentPomodoroIndex < state.totalPomodorosTarget) {
				state.phase = 'break_running';
				state.pausedFromPhase = null;
				state.remainingSecOnPause = null;
				state.phaseStartedAtMs = now;
				state.phaseEndsAtMs = now + state.breakDurationSec * 1000;
				this.writeState(state);
				await this.ctx.storage.setAlarm(state.phaseEndsAtMs);
			} else {
				state.phase = 'completed';
				state.pausedFromPhase = null;
				state.remainingSecOnPause = null;
				state.phaseStartedAtMs = null;
				state.phaseEndsAtMs = null;
				this.writeState(state);
			}

			const snapshot = this.toSnapshot(state);
			this.broadcast({
				type: 'PHASE_TRANSITION',
				previousPhase,
				nextPhase: state.phase,
				minutesCredited,
				state: snapshot
			});
			return;
		}

		if (state.phase === 'break_running') {
			const previousPhase: PomodoroPhase = 'break_running';
			state.currentPomodoroIndex += 1;
			state.phase = 'focus_running';
			state.pausedFromPhase = null;
			state.remainingSecOnPause = null;
			state.phaseStartedAtMs = now;
			state.phaseEndsAtMs = now + state.studyDurationSec * 1000;

			this.writeState(state);
			await this.ctx.storage.setAlarm(state.phaseEndsAtMs);

			const snapshot = this.toSnapshot(state);
			this.broadcast({
				type: 'PHASE_TRANSITION',
				previousPhase,
				nextPhase: 'focus_running',
				minutesCredited: 0,
				state: snapshot
			});
		}
	}

	override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		try {
			const text =
				typeof message === 'string' ? message : new TextDecoder().decode(new Uint8Array(message));
			const event = JSON.parse(text) as PomodoroClientEvent & { planId?: string };

			if (event.type === 'PING') {
				ws.send(
					JSON.stringify({ type: 'PONG', serverNowMs: Date.now() } satisfies PomodoroServerEvent)
				);
				return;
			}

			await this.processCommand(event, event.planId ?? null);
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'Evento WebSocket inválido';
			try {
				ws.send(JSON.stringify({ type: 'ERROR', message: msg } satisfies PomodoroServerEvent));
			} catch {
				// Ignora falha de envio
			}
		}
	}

	override async webSocketClose(
		ws: WebSocket,
		code: number,
		reason: string,
		_wasClean: boolean
	): Promise<void> {
		try {
			ws.close(code, reason);
		} catch {
			// Socket já encerrado
		}
	}

	override async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
		try {
			ws.close(1011, 'Erro inesperado no WebSocket Pomodoro');
		} catch {
			// Socket já encerrado
		}
	}
}
