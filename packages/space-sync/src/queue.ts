export type QueueOptions = {
	concurrency: number;
	onError?: (key: string, error: unknown) => void;
};

export type PushOptions = {
	urgent?: boolean;
};

export type QueueStats = {
	pending: number;
	running: number;
	dirty: number;
};

export class KeyedWorkQueue {
	private readonly waiting: string[] = [];
	private readonly urgentWaiting: string[] = [];
	private readonly queued = new Set<string>();
	private readonly running = new Set<string>();
	private readonly dirty = new Set<string>();
	private readonly dirtyUrgent = new Set<string>();
	private readonly idleWaiters: Array<() => void> = [];
	private draining = false;
	private stopped = false;

	constructor(
		private readonly run: (key: string) => Promise<void>,
		private readonly options: QueueOptions,
	) {}

	get stats(): QueueStats {
		return {
			pending: this.waiting.length + this.urgentWaiting.length,
			running: this.running.size,
			dirty: this.dirty.size,
		};
	}

	push(key: string, options: PushOptions = {}): void {
		if (this.stopped) return;

		if (this.running.has(key)) {
			this.dirty.add(key);

			if (options.urgent) this.dirtyUrgent.add(key);

			return;
		}

		if (this.queued.has(key)) {
			if (options.urgent) this.promote(key);

			return;
		}

		this.enqueue(key, options.urgent ?? false);
		this.drain();
	}

	pushAll(keys: Iterable<string>, options: PushOptions = {}): void {
		for (const key of keys) this.push(key, options);
	}

	async onIdle(): Promise<void> {
		if (this.isIdle()) return;

		await new Promise<void>((resolve) => this.idleWaiters.push(resolve));
	}

	resume(): void {
		this.stopped = false;
	}

	stop(): void {
		this.stopped = true;
		this.waiting.length = 0;
		this.urgentWaiting.length = 0;
		this.queued.clear();
		this.dirty.clear();
		this.dirtyUrgent.clear();
		this.settleIfIdle();
	}

	private enqueue(key: string, urgent: boolean): void {
		this.queued.add(key);

		if (urgent) {
			this.urgentWaiting.push(key);
		} else {
			this.waiting.push(key);
		}
	}

	private promote(key: string): void {
		const index = this.waiting.indexOf(key);

		if (index === -1) return;

		this.waiting.splice(index, 1);
		this.urgentWaiting.push(key);
	}

	private nextKey(): string | undefined {
		return this.urgentWaiting.shift() ?? this.waiting.shift();
	}

	private isIdle(): boolean {
		return this.waiting.length === 0 && this.urgentWaiting.length === 0 && this.running.size === 0;
	}

	private settleIfIdle(): void {
		if (!this.isIdle()) return;

		while (this.idleWaiters.length) this.idleWaiters.pop()?.();
	}

	private drain(): void {
		if (this.draining) return;

		this.draining = true;

		queueMicrotask(() => {
			this.draining = false;
			this.fill();
		});
	}

	private fill(): void {
		while (this.running.size < this.options.concurrency) {
			const key = this.nextKey();

			if (key === undefined) break;

			this.queued.delete(key);
			this.running.add(key);
			void this.execute(key);
		}

		this.settleIfIdle();
	}

	private async execute(key: string): Promise<void> {
		try {
			await this.run(key);
		} catch (error) {
			this.options.onError?.(key, error);
		} finally {
			const urgent = this.dirtyUrgent.delete(key);

			if (this.dirty.delete(key) && !this.stopped) this.enqueue(key, urgent);

			this.running.delete(key);
			this.fill();
		}
	}
}
