export interface QueuedMutation {
	id: string;
	kind: 'block_update' | 'notebook_save';
	payload: unknown;
	createdAt: number;
}

const STORAGE_KEY = 'pcpe_offline_mutations_v1';

class OfflineSyncController {
	isOnline = $state<boolean>(true);
	pendingCount = $state<number>(0);
	syncing = $state<boolean>(false);

	init(replayHandler: (item: QueuedMutation) => Promise<void>) {
		if (typeof window === 'undefined') return;
		this.isOnline = navigator.onLine;
		this.refreshCount();

		window.addEventListener('online', () => {
			this.isOnline = true;
			void this.flush(replayHandler);
		});
		window.addEventListener('offline', () => {
			this.isOnline = false;
		});

		if (this.isOnline && this.pendingCount > 0) {
			void this.flush(replayHandler);
		}
	}

	enqueue(kind: QueuedMutation['kind'], payload: unknown) {
		if (typeof window === 'undefined') return;
		const items = this.readQueue();
		items.push({
			id: crypto.randomUUID(),
			kind,
			payload,
			createdAt: Date.now()
		});
		localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
		this.pendingCount = items.length;
	}

	async flush(replayHandler: (item: QueuedMutation) => Promise<void>) {
		if (this.syncing || typeof window === 'undefined') return;
		const items = this.readQueue();
		if (items.length === 0) return;

		this.syncing = true;
		const remaining: QueuedMutation[] = [];

		for (const item of items) {
			try {
				await replayHandler(item);
			} catch {
				remaining.push(item);
			}
		}

		localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
		this.pendingCount = remaining.length;
		this.syncing = false;
	}

	private readQueue(): QueuedMutation[] {
		try {
			const raw = localStorage.getItem(STORAGE_KEY);
			return raw ? (JSON.parse(raw) as QueuedMutation[]) : [];
		} catch {
			return [];
		}
	}

	private refreshCount() {
		this.pendingCount = this.readQueue().length;
	}
}

export const offlineQueue = new OfflineSyncController();
