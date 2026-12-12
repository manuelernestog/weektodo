<script lang="ts">
	import { getCurrentWindow } from '@tauri-apps/api/window';
	import Copy from 'lucide-svelte/icons/copy';
	import Minus from 'lucide-svelte/icons/minus';
	import Square from 'lucide-svelte/icons/square';
	import X from 'lucide-svelte/icons/x';
	import { isCustomTitlebarDesktop } from '$lib/domain/window-drag';
	import { t } from '$lib/i18n';

	const showControls = isCustomTitlebarDesktop();
	let isMaximized = $state(false);

	$effect(() => {
		if (!showControls) return;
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
		};
	});

	async function handleMinimize() {
		try {
			await getCurrentWindow().minimize();
		} catch {
			// Ignore window errors
		}
	}

	async function handleToggleMaximize() {
		try {
			const win = getCurrentWindow();
			await win.toggleMaximize();
			isMaximized = await win.isMaximized();
		} catch {
			// Ignore window errors
		}
	}

	async function handleClose() {
		try {
			await getCurrentWindow().close();
		} catch {
			// Ignore window errors
		}
	}
</script>

{#if showControls}
	<div
		data-no-drag
		class="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-full border border-border/80 bg-card px-1"
	>
		<button
			type="button"
			onclick={() => void handleMinimize()}
			aria-label={t('minimizeWindow')}
			title={t('minimizeWindow')}
			class="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
		>
			<Minus class="size-3.5" />
		</button>
		<button
			type="button"
			onclick={() => void handleToggleMaximize()}
			aria-label={isMaximized ? t('restoreWindow') : t('maximizeWindow')}
			title={isMaximized ? t('restoreWindow') : t('maximizeWindow')}
			class="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
		>
			{#if isMaximized}
				<Copy class="size-3 -scale-x-100" />
			{:else}
				<Square class="size-3" />
			{/if}
		</button>
		<button
			type="button"
			onclick={() => void handleClose()}
			aria-label={t('close')}
			title={t('close')}
			class="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive"
		>
			<X class="size-3.5" />
		</button>
	</div>
{/if}
