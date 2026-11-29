export interface ToastItem {
	id: string;
	message: string;
	variant?: 'default' | 'error';
	undoLabel?: string;
	onUndo?: () => Promise<void> | void;
}

class ToastStore {
	current = $state<ToastItem | null>(null);
	private timer: ReturnType<typeof setTimeout> | null = null;
	private seq = 0;

	show(
		message: string,
		options?: {
			variant?: 'default' | 'error';
			undoLabel?: string;
			onUndo?: () => Promise<void> | void;
			durationMs?: number;
		}
	) {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		const id = String(++this.seq);
		this.current = {
			id,
			message,
			variant: options?.variant ?? 'default',
			undoLabel: options?.undoLabel,
			onUndo: options?.onUndo
		};
		const duration = options?.durationMs ?? 5000;
		this.timer = setTimeout(() => {
			if (this.current?.id === id) {
				this.current = null;
			}
		}, duration);
	}

	dismiss() {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		this.current = null;
	}

	async triggerUndo() {
		const item = this.current;
		if (!item?.onUndo) return;
		this.dismiss();
		await item.onUndo();
	}
}

export const toastStore = new ToastStore();
