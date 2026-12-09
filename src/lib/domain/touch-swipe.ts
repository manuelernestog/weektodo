export interface HorizontalSwipeOptions {
	/** Return true when swipe tracking should be ignored or cancelled (e.g. active drag, resize, or open menu/input). */
	isBlocked: () => boolean;
	/** Called with `1` for swipe-left (next) or `-1` for swipe-right (prev). */
	onSwipe: (direction: -1 | 1) => void;
}

export interface HorizontalSwipeHandlers {
	onTouchStart: (event: TouchEvent) => void;
	onTouchMove: (event: TouchEvent) => void;
	onTouchEnd: (event: TouchEvent) => void;
	reset: () => void;
}

/**
 * Creates touch event handlers for detecting horizontal swipes without interfering
 * with vertical scrolling or active touch drag/resize interactions.
 */
export function createHorizontalSwipeHandler(
	options: HorizontalSwipeOptions
): HorizontalSwipeHandlers {
	let tracking = false;
	let axisLocked: 'x' | 'y' | null = null;
	let startX = 0;
	let startY = 0;
	let startTime = 0;

	function reset() {
		tracking = false;
		axisLocked = null;
	}

	function onTouchStart(event: TouchEvent) {
		if (event.touches.length !== 1 || options.isBlocked()) {
			reset();
			return;
		}
		const touch = event.touches[0];
		tracking = true;
		axisLocked = null;
		startX = touch.clientX;
		startY = touch.clientY;
		startTime = Date.now();
	}

	function onTouchMove(event: TouchEvent) {
		if (!tracking || event.touches.length !== 1) return;
		if (options.isBlocked()) {
			reset();
			return;
		}
		const touch = event.touches[0];
		const dx = touch.clientX - startX;
		const dy = touch.clientY - startY;

		if (axisLocked === null) {
			if (Math.hypot(dx, dy) < 10) return;
			if (Math.abs(dy) >= Math.abs(dx)) {
				reset();
				return;
			}
			axisLocked = 'x';
		}
	}

	function onTouchEnd(event: TouchEvent) {
		if (!tracking) return;
		const touch = event.changedTouches[0];
		const dx = touch ? touch.clientX - startX : 0;
		const dy = touch ? touch.clientY - startY : 0;
		const elapsed = Date.now() - startTime;
		const wasLockedX = axisLocked === 'x';
		reset();

		if (!touch || options.isBlocked()) return;

		const meetsDistance = Math.abs(dx) > 48 || (Math.abs(dx) > 28 && elapsed < 260);
		const isMostlyHorizontal = Math.abs(dx) > Math.abs(dy) * 1.25;
		if ((wasLockedX || isMostlyHorizontal) && meetsDistance && isMostlyHorizontal) {
			options.onSwipe(dx < 0 ? 1 : -1);
		}
	}

	return {
		onTouchStart,
		onTouchMove,
		onTouchEnd,
		reset
	};
}
