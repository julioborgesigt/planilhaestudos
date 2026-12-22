import type {
	PomodoroClientEvent,
	PomodoroPhase,
	PomodoroServerEvent,
	PomodoroStateSnapshot
} from '@planilhaestudos/shared/types';

export class PomodoroReactiveController {
	planId = $state<string>('');
	connectedWs = $state<boolean>(false);
	activeBlockId = $state<string | null>(null);
	activeBlockTitle = $state<string | null>(null);
	disciplineName = $state<string | null>(null);
	plannedMinutes = $state<number>(45);
	studyDurationSec = $state<number>(45 * 60);
	breakDurationSec = $state<number>(15 * 60);
	phase = $state<PomodoroPhase>('idle');
	pausedFromPhase = $state<'focus_running' | 'break_running' | null>(null);
	currentPomodoroIndex = $state<number>(1);
	totalPomodorosTarget = $state<number>(1);
	accumulatedFocusSec = $state<number>(0);
	remainingSecOnPause = $state<number | null>(null);
	phaseEndsAtMs = $state<number | null>(null);
	clockOffsetMs = $state<number>(0);
	nowTickMs = $state<number>(Date.now());

	private ws: WebSocket | null = null;
	private tickTimer: ReturnType<typeof setInterval> | null = null;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private onBlockCompletedCallback: ((blockId: string, minutesSaved: number) => void) | null = null;

	remainingSeconds = $derived.by(() => {
		if (this.phase === 'paused' && this.remainingSecOnPause != null) {
			return Math.max(0, this.remainingSecOnPause);
		}
		if (
			(this.phase === 'focus_running' || this.phase === 'break_running') &&
			this.phaseEndsAtMs != null
		) {
			const adjustedNow = this.nowTickMs + this.clockOffsetMs;
			return Math.max(0, Math.ceil((this.phaseEndsAtMs - adjustedNow) / 1000));
		}
		if (this.phase === 'idle') return this.studyDurationSec;
		return 0;
	});

	formattedCountdown = $derived.by(() => {
		const total = this.remainingSeconds;
		const mm = String(Math.floor(total / 60)).padStart(2, '0');
		const ss = String(total % 60).padStart(2, '0');
		return `${mm}:${ss}`;
	});

	connect(planId: string, onCompleted?: (blockId: string, minutesSaved: number) => void) {
		this.planId = planId;
		this.onBlockCompletedCallback = onCompleted ?? null;

		if (typeof window === 'undefined') return;

		if (!this.tickTimer) {
			this.tickTimer = setInterval(() => {
				this.nowTickMs = Date.now();
				this.checkLocalPhaseExpiryFallback();
			}, 1000);
		}

		this.openWebSocket();
	}

	disconnect() {
		if (this.tickTimer) {
			clearInterval(this.tickTimer);
			this.tickTimer = null;
		}
		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
		if (this.ws) {
			try {
				this.ws.close();
			} catch {
				// ignore
			}
			this.ws = null;
		}
		this.connectedWs = false;
	}

	private openWebSocket() {
		if (typeof window === 'undefined' || !this.planId) return;
		try {
			const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
			const url = `${proto}//${window.location.host}/api/pomodoro/${encodeURIComponent(this.planId)}/ws`;
			const socket = new WebSocket(url);
			this.ws = socket;

			socket.onopen = () => {
				this.connectedWs = true;
			};

			socket.onmessage = (ev) => {
				try {
					const msg = JSON.parse(String(ev.data)) as PomodoroServerEvent;
					if (msg.type === 'STATE_SYNC') {
						this.applySnapshot(msg.state);
					} else if (msg.type === 'PHASE_TRANSITION') {
						this.applySnapshot(msg.state);
						this.playChimeAndNotify(msg.nextPhase, msg.minutesCredited);
						if (msg.nextPhase === 'completed' && this.activeBlockId) {
							this.onBlockCompletedCallback?.(this.activeBlockId, msg.minutesCredited);
						}
					}
				} catch {
					// ignore malformed message
				}
			};

			socket.onclose = () => {
				this.connectedWs = false;
				this.ws = null;
				this.reconnectTimer = setTimeout(() => this.openWebSocket(), 4000);
			};

			socket.onerror = () => {
				this.connectedWs = false;
			};
		} catch {
			this.connectedWs = false;
		}
	}

	private applySnapshot(snap: PomodoroStateSnapshot) {
		this.activeBlockId = snap.activeBlockId;
		this.activeBlockTitle = snap.activeBlockTitle;
		this.disciplineName = snap.disciplineName;
		this.plannedMinutes = snap.plannedMinutes;
		this.studyDurationSec = snap.studyDurationSec;
		this.breakDurationSec = snap.breakDurationSec;
		this.phase = snap.phase;
		this.pausedFromPhase = snap.pausedFromPhase;
		this.currentPomodoroIndex = snap.currentPomodoroIndex;
		this.totalPomodorosTarget = snap.totalPomodorosTarget;
		this.accumulatedFocusSec = snap.accumulatedFocusSec;
		this.remainingSecOnPause = snap.remainingSecOnPause;
		this.phaseEndsAtMs = snap.phaseEndsAtMs;
		if (snap.serverNowMs) {
			this.clockOffsetMs = snap.serverNowMs - Date.now();
		}
		this.nowTickMs = Date.now();
	}

	async dispatch(event: PomodoroClientEvent) {
		// Atualiza estado otimista local imediatamente para resposta < 5ms
		this.applyOptimisticEvent(event);

		if (this.ws && this.ws.readyState === WebSocket.OPEN) {
			this.ws.send(JSON.stringify(event));
			return;
		}

		if (!this.planId) return;
		try {
			const res = await fetch(`/api/pomodoro/${encodeURIComponent(this.planId)}/command`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(event)
			});
			if (res.ok) {
				const snap = (await res.json()) as PomodoroStateSnapshot;
				if (snap && typeof snap.phase === 'string') {
					this.applySnapshot(snap);
				}
			}
		} catch {
			// Mantém execução local resiliente offline
		}
	}

	private applyOptimisticEvent(event: PomodoroClientEvent) {
		const now = Date.now();
		if (event.type === 'START_BLOCK') {
			const studySec = (event.studyMinutes ?? 45) * 60;
			const breakSec = (event.breakMinutes ?? 15) * 60;
			this.activeBlockId = event.blockId;
			this.activeBlockTitle = event.blockTitle;
			this.disciplineName = event.disciplineName ?? null;
			this.plannedMinutes = event.plannedMinutes;
			this.studyDurationSec = studySec;
			this.breakDurationSec = breakSec;
			this.currentPomodoroIndex = 1;
			this.totalPomodorosTarget = event.plannedMinutes >= 90 ? 2 : 1;
			this.accumulatedFocusSec = 0;
			this.phase = 'focus_running';
			this.pausedFromPhase = null;
			this.remainingSecOnPause = null;
			this.phaseEndsAtMs = now + studySec * 1000;
		} else if (event.type === 'PAUSE') {
			if (this.phase === 'focus_running' || this.phase === 'break_running') {
				const rem = this.remainingSeconds;
				if (this.phase === 'focus_running') {
					this.accumulatedFocusSec += Math.max(0, this.studyDurationSec - rem);
				}
				this.pausedFromPhase = this.phase;
				this.remainingSecOnPause = rem;
				this.phase = 'paused';
				this.phaseEndsAtMs = null;
			}
		} else if (event.type === 'RESUME') {
			if (this.phase === 'paused' && this.pausedFromPhase && this.remainingSecOnPause != null) {
				this.phase = this.pausedFromPhase;
				this.phaseEndsAtMs = now + this.remainingSecOnPause * 1000;
				this.pausedFromPhase = null;
				this.remainingSecOnPause = null;
			}
		} else if (event.type === 'SKIP_BREAK') {
			if (this.phase === 'break_running') {
				this.currentPomodoroIndex = Math.min(
					this.totalPomodorosTarget,
					this.currentPomodoroIndex + 1
				);
				this.phase = 'focus_running';
				this.phaseEndsAtMs = now + this.studyDurationSec * 1000;
			}
		} else if (event.type === 'COMPLETE_NOW') {
			const blk = this.activeBlockId;
			const mins = event.saveMinutes ?? this.plannedMinutes;
			this.phase = 'completed';
			this.phaseEndsAtMs = null;
			if (blk) {
				this.onBlockCompletedCallback?.(blk, mins);
			}
		} else if (event.type === 'RESET') {
			this.phase = 'idle';
			this.activeBlockId = null;
			this.activeBlockTitle = null;
			this.disciplineName = null;
			this.phaseEndsAtMs = null;
			this.remainingSecOnPause = null;
		}
	}

	private checkLocalPhaseExpiryFallback() {
		if (this.connectedWs || !this.phaseEndsAtMs) return;
		if (Date.now() < this.phaseEndsAtMs) return;

		if (this.phase === 'focus_running') {
			const credited = Math.round(this.studyDurationSec / 60);
			if (this.currentPomodoroIndex < this.totalPomodorosTarget) {
				this.phase = 'break_running';
				this.phaseEndsAtMs = Date.now() + this.breakDurationSec * 1000;
				this.playChimeAndNotify('break_running', credited);
			} else {
				this.phase = 'completed';
				this.phaseEndsAtMs = null;
				this.playChimeAndNotify('completed', this.plannedMinutes);
				if (this.activeBlockId) {
					this.onBlockCompletedCallback?.(this.activeBlockId, this.plannedMinutes);
				}
			}
		} else if (this.phase === 'break_running') {
			this.currentPomodoroIndex += 1;
			this.phase = 'focus_running';
			this.phaseEndsAtMs = Date.now() + this.studyDurationSec * 1000;
			this.playChimeAndNotify('focus_running', 0);
		}
	}

	private playChimeAndNotify(nextPhase: PomodoroPhase, minutesCredited: number) {
		if (typeof window === 'undefined') return;
		try {
			const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
			if (Ctx) {
				const ctx = new Ctx();
				const osc = ctx.createOscillator();
				const gain = ctx.createGain();
				osc.type = 'sine';
				osc.frequency.setValueAtTime(nextPhase === 'break_running' ? 660 : 880, ctx.currentTime);
				gain.gain.setValueAtTime(0.08, ctx.currentTime);
				gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
				osc.connect(gain);
				gain.connect(ctx.destination);
				osc.start();
				osc.stop(ctx.currentTime + 0.6);
			}
		} catch {
			// Audio blocked by browser policy
		}

		if ('Notification' in window && Notification.permission === 'granted') {
			const title =
				nextPhase === 'break_running'
					? `Pausa 15 min! (+${minutesCredited} min líquidos)`
					: nextPhase === 'completed'
						? 'Bloco Pomodoro Concluído!'
						: 'Hora de voltar ao foco (45 min)!';
			new Notification(title, {
				body: this.activeBlockTitle ?? 'Operação Delegado PCPE 84 Dias'
			});
		}
	}
}

export const pomodoroStore = new PomodoroReactiveController();
