import { LogicalPosition } from '@tauri-apps/api/dpi';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isTauriRuntime } from '$lib/db';

const NON_DRAG_SELECTOR =
	'button, a, input, select, textarea, [role="button"], [role="menuitem"], [role="menu"], [data-no-drag]';

export function isMacPlatform(): boolean {
	return (
		typeof navigator !== 'undefined' &&
		/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)
	);
}

export function isMobilePlatform(): boolean {
	return typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function isMacDesktopPlatform(): boolean {
	return isTauriRuntime() && isMacPlatform();
}

export function isCustomTitlebarDesktop(): boolean {
	return isTauriRuntime() && !isMacPlatform() && !isMobilePlatform();
}

export function isLinuxDesktopPlatform(): boolean {
	return (
		isCustomTitlebarDesktop() &&
		typeof navigator !== 'undefined' &&
		/Linux/i.test(navigator.platform || navigator.userAgent)
	);
}

/**
 * Handles dragging and double-click maximize on macOS / Desktop overlay header bars.
 */
export function handleOverlayWindowDrag(e: MouseEvent): void {
	if (!isTauriRuntime() || e.button !== 0) return;
	const target = e.target as HTMLElement | null;
	if (target?.closest(NON_DRAG_SELECTOR)) {
		return;
	}
	e.preventDefault();

	const win = getCurrentWindow();
	if (e.detail === 2) {
		void win.toggleMaximize();
		return;
	}

	let pointerUp = false;
	const onEarlyUp = () => {
		pointerUp = true;
	};
	window.addEventListener('mouseup', onEarlyUp, { once: true });

	void (async () => {
		try {
			const maximized = await win.isMaximized();
			window.removeEventListener('mouseup', onEarlyUp);
			if (pointerUp) return;

			if (!maximized) {
				await win.startDragging();
				return;
			}

			const startX = e.clientX;
			const startY = e.clientY;
			const ratioX = Math.min(0.9, Math.max(0.1, startX / Math.max(1, window.innerWidth)));

			const cleanup = () => {
				window.removeEventListener('mousemove', onMouseMove);
				window.removeEventListener('mouseup', cleanup);
				window.removeEventListener('blur', cleanup);
			};

			const onMouseMove = (moveEvent: MouseEvent) => {
				if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4) {
					return;
				}
				cleanup();
				void (async () => {
					try {
						await win.unmaximize();
						const [scale, size] = await Promise.all([win.scaleFactor(), win.outerSize()]);
						const logicalWidth = size.width / scale;
						const targetX = Math.round(moveEvent.screenX - logicalWidth * ratioX);
						const targetY = Math.round(moveEvent.screenY - startY);
						await win.setPosition(new LogicalPosition(targetX, targetY));
						await win.startDragging();
					} catch {
						// Ignore window errors if user released quickly
					}
				})();
			};

			window.addEventListener('mousemove', onMouseMove);
			window.addEventListener('mouseup', cleanup);
			window.addEventListener('blur', cleanup);
		} catch {
			window.removeEventListener('mouseup', onEarlyUp);
		}
	})();
}
