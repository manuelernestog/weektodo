<script lang="ts">
	import { getCurrentWindow } from '@tauri-apps/api/window';
	import { isLinuxDesktopPlatform } from '$lib/domain/window-drag';
	import { cn } from '$lib/utils';
	import '../app.css';
	let { children } = $props();

	const isLinuxFrameless = isLinuxDesktopPlatform();
	let isMaximized = $state(false);

	$effect(() => {
		if (!isLinuxFrameless) return;
		document.documentElement.classList.add('linux-frameless');

		const win = getCurrentWindow();
		let disposed = false;
		let unlisten: (() => void) | undefined;

		const syncMaximized = async () => {
			try {
				const maximized = await win.isMaximized();
				if (!disposed) isMaximized = maximized;
			} catch {
				// Ignore transient window state errors
			}
		};

		void syncMaximized();
		void win.onResized(() => {
			void syncMaximized();
		}).then((fn) => {
			if (disposed) {
				fn();
			} else {
				unlisten = fn;
			}
		});

		return () => {
			disposed = true;
			unlisten?.();
			document.documentElement.classList.remove('linux-frameless');
		};
	});

	$effect(() => {
		if (import.meta.env.DEV) return;

		const handleContextMenu = (e: MouseEvent) => {
			const el = e.target instanceof Element ? e.target : null;
			if (el?.closest('input, textarea, [contenteditable="true"]')) {
				return;
			}
			e.preventDefault();
		};

		window.addEventListener('contextmenu', handleContextMenu);
		return () => window.removeEventListener('contextmenu', handleContextMenu);
	});
</script>

{#if isLinuxFrameless}
	<div class={cn('flex h-dvh flex-col', !isMaximized ? 'bg-transparent p-2.5' : 'bg-background')}>
		<div
			class={cn(
				'flex min-h-0 flex-1 flex-col bg-background text-foreground',
				!isMaximized &&
					'overflow-hidden rounded-xl border border-border/75 shadow-[0_10px_28px_rgba(0,0,0,0.24)] dark:border-white/12 dark:shadow-[0_12px_34px_rgba(0,0,0,0.58)]'
			)}
		>
			{@render children()}
		</div>
	</div>
{:else}
	<div class="min-h-dvh bg-background text-foreground flex flex-col">
		{@render children()}
	</div>
{/if}
