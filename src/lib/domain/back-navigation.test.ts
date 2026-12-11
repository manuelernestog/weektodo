import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	createBackLayerId,
	initBackNavigation,
	pushBackLayer,
	removeBackLayer,
	resetBackNavigationForTests
} from './back-navigation';

interface MockHistoryController {
	pushCalls: unknown[];
	backCalls: number;
	triggerSystemBack: () => void;
	cleanup: () => void;
}

function installMockWindow(): MockHistoryController {
	const listeners = new Set<(event: PopStateEvent) => void>();
	const entries: unknown[] = [null];
	let index = 0;
	const pushCalls: unknown[] = [];
	let backCalls = 0;

	const dispatchPopstate = () => {
		const event = { state: entries[index] } as PopStateEvent;
		for (const listener of [...listeners]) {
			listener(event);
		}
	};

	const mockWindow = {
		history: {
			get state() {
				return entries[index];
			},
			pushState(state: unknown) {
				pushCalls.push(state);
				entries.splice(index + 1);
				entries.push(state);
				index = entries.length - 1;
			},
			back() {
				backCalls += 1;
				if (index > 0) {
					index -= 1;
					queueMicrotask(dispatchPopstate);
				}
			}
		},
		addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
			if (type === 'popstate' && typeof listener === 'function') {
				listeners.add(listener as (event: PopStateEvent) => void);
			}
		},
		removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
			if (type === 'popstate' && typeof listener === 'function') {
				listeners.delete(listener as (event: PopStateEvent) => void);
			}
		}
	};

	vi.stubGlobal('window', mockWindow);

	return {
		pushCalls,
		get backCalls() {
			return backCalls;
		},
		triggerSystemBack() {
			if (index > 0) {
				index -= 1;
				dispatchPopstate();
			}
		},
		cleanup() {
			listeners.clear();
		}
	};
}

describe('back-navigation', () => {
	let mock: MockHistoryController;
	let teardownInit: () => void;

	beforeEach(() => {
		resetBackNavigationForTests();
		mock = installMockWindow();
		teardownInit = initBackNavigation();
	});

	afterEach(() => {
		teardownInit();
		mock.cleanup();
		resetBackNavigationForTests();
		vi.unstubAllGlobals();
	});

	it('pushes one sentinel on open and pops it via history.back() when closed from UI', async () => {
		const onBack = vi.fn();
		const dispose = pushBackLayer('settings-sheet', onBack);

		expect(mock.pushCalls).toHaveLength(1);
		expect(window.history.state).toEqual({ __wtdBackSentinel: true });

		dispose();
		expect(mock.backCalls).toBe(1);

		await Promise.resolve();
		expect(onBack).not.toHaveBeenCalled();
		expect(window.history.state).toBeNull();
	});

	it('closes the topmost layer on system back without calling history.back()', async () => {
		const onBack = vi.fn(() => {
			removeBackLayer('settings-sheet');
		});
		pushBackLayer('settings-sheet', onBack);

		mock.triggerSystemBack();
		await tick();

		expect(onBack).toHaveBeenCalledTimes(1);
		expect(mock.backCalls).toBe(0);
		expect(mock.pushCalls).toHaveLength(1);
		expect(window.history.state).toBeNull();
	});

	it('handles nested layers with a single sentinel and re-pushes until stack is empty', async () => {
		const closeSettings = vi.fn(() => removeBackLayer('settings-sheet'));
		const closeConfirm = vi.fn(() => removeBackLayer('confirm-dialog'));

		pushBackLayer('settings-sheet', closeSettings);
		pushBackLayer('confirm-dialog', closeConfirm);

		// Only one sentinel pushed for multiple stacked layers
		expect(mock.pushCalls).toHaveLength(1);

		// First system back closes only the topmost layer (confirm) and restores sentinel
		mock.triggerSystemBack();
		await tick();
		expect(closeConfirm).toHaveBeenCalledTimes(1);
		expect(closeSettings).not.toHaveBeenCalled();
		expect(mock.pushCalls).toHaveLength(2);
		expect(window.history.state).toEqual({ __wtdBackSentinel: true });

		// Second system back closes settings and leaves history clean
		mock.triggerSystemBack();
		await tick();
		expect(closeSettings).toHaveBeenCalledTimes(1);
		expect(mock.pushCalls).toHaveLength(2);
		expect(window.history.state).toBeNull();
	});

	it('keeps sentinel alive when system back steps backward inside a multi-step sheet', async () => {
		let historyDepth = 1;
		const onBack = vi.fn(() => {
			if (historyDepth > 0) {
				historyDepth -= 1;
			} else {
				removeBackLayer('task-detail');
			}
		});

		pushBackLayer('task-detail', onBack);

		// First back steps from linked task back to parent task without closing sheet
		mock.triggerSystemBack();
		await tick();
		expect(onBack).toHaveBeenCalledTimes(1);
		expect(mock.pushCalls).toHaveLength(2);
		expect(window.history.state).toEqual({ __wtdBackSentinel: true });

		// Second back closes the sheet
		mock.triggerSystemBack();
		await tick();
		expect(onBack).toHaveBeenCalledTimes(2);
		expect(window.history.state).toBeNull();
	});

	it('re-establishes sentinel if another layer opens before async history.back() popstate fires', async () => {
		const disposeFirst = pushBackLayer('settings-sheet', vi.fn());
		disposeFirst(); // queues async popstate via history.back()

		const onSecondBack = vi.fn();
		pushBackLayer('task-detail', onSecondBack);

		// Flush the queued popstate from disposeFirst()
		await Promise.resolve();

		expect(onSecondBack).not.toHaveBeenCalled();
		expect(window.history.state).toEqual({ __wtdBackSentinel: true });
	});

	it('generates unique ids via createBackLayerId', () => {
		const a = createBackLayerId('confirm-dialog');
		const b = createBackLayerId('confirm-dialog');
		expect(a).not.toBe(b);
	});
});
