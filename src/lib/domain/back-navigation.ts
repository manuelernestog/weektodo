import { tick } from 'svelte';

const SENTINEL_KEY = '__wtdBackSentinel';

interface BackLayer {
	id: string;
	onBack: () => void;
}

let stack: BackLayer[] = [];
let hasSentinel = false;
let ignoringNextPopstate = false;
let nextLayerSeq = 0;

function isSentinelState(state: unknown): boolean {
	return Boolean(state && typeof state === 'object' && (state as Record<string, unknown>)[SENTINEL_KEY]);
}

function syncSentinel(): void {
	if (typeof window === 'undefined') return;

	if (stack.length > 0 && !hasSentinel) {
		hasSentinel = true;
		const currentState =
			window.history.state && typeof window.history.state === 'object'
				? (window.history.state as Record<string, unknown>)
				: {};
		window.history.pushState({ ...currentState, [SENTINEL_KEY]: true }, '');
	} else if (stack.length === 0 && hasSentinel) {
		hasSentinel = false;
		ignoringNextPopstate = true;
		window.history.back();
	}
}

function handlePopstate(event: PopStateEvent): void {
	hasSentinel = isSentinelState(event.state);

	if (ignoringNextPopstate) {
		ignoringNextPopstate = false;
		if (stack.length > 0 && !hasSentinel) {
			syncSentinel();
		}
		return;
	}

	if (stack.length === 0) return;

	const top = stack[stack.length - 1];
	top.onBack();
	void tick().then(() => {
		syncSentinel();
	});
}

export function createBackLayerId(prefix: string): string {
	nextLayerSeq += 1;
	return `${prefix}-${nextLayerSeq}`;
}

export function pushBackLayer(id: string, onBack: () => void): () => void {
	stack = [...stack.filter((layer) => layer.id !== id), { id, onBack }];
	syncSentinel();
	return () => removeBackLayer(id);
}

export function removeBackLayer(id: string): void {
	const next = stack.filter((layer) => layer.id !== id);
	if (next.length === stack.length) return;
	stack = next;
	syncSentinel();
}

export function initBackNavigation(): () => void {
	if (typeof window === 'undefined') return () => {};
	hasSentinel = isSentinelState(window.history.state);
	window.addEventListener('popstate', handlePopstate);
	return () => {
		window.removeEventListener('popstate', handlePopstate);
	};
}

export function resetBackNavigationForTests(): void {
	stack = [];
	hasSentinel = false;
	ignoringNextPopstate = false;
	nextLayerSeq = 0;
}
