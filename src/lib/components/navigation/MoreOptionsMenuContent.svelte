<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import Archive from 'lucide-svelte/icons/archive';
	import Compass from 'lucide-svelte/icons/compass';
	import Eye from 'lucide-svelte/icons/eye';
	import EyeOff from 'lucide-svelte/icons/eye-off';
	import Keyboard from 'lucide-svelte/icons/keyboard';
	import Minus from 'lucide-svelte/icons/minus';
	import Plus from 'lucide-svelte/icons/plus';
	import Printer from 'lucide-svelte/icons/printer';
	import Settings from 'lucide-svelte/icons/settings';
	import { t } from '$lib/i18n';
	import { uiStore, ZOOM_MAX, ZOOM_MIN } from '$lib/stores/ui.svelte';

	let {
		side = 'bottom',
		sideOffset = 8
	}: {
		side?: 'top' | 'bottom';
		sideOffset?: number;
	} = $props();

	const isMac =
		typeof navigator !== 'undefined' &&
		/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
	const modPrefix = isMac ? '⌘' : 'Ctrl+';
</script>

<DropdownMenu.Portal>
	<DropdownMenu.Content
		align="end"
		{side}
		{sideOffset}
		collisionPadding={8}
		preventScroll={false}
		class="z-50 min-w-[13.5rem] rounded-xl border bg-popover p-1 text-popover-foreground shadow-md outline-none"
	>
		<div class="hidden items-center justify-between gap-2 px-2.5 py-1.5 text-xs sm:flex">
			<span class="text-muted-foreground">{t('zoom')}</span>
			<div class="inline-flex items-center gap-0.5 rounded-lg border border-border/70 bg-muted/40 p-0.5">
				<button
					type="button"
					aria-label={t('zoomOut')}
					title={`${t('zoomOut')} (${modPrefix}-)`}
					disabled={uiStore.zoomLevel <= ZOOM_MIN}
					onclick={() => uiStore.zoomOut()}
					class="inline-flex size-5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
				>
					<Minus class="size-3" />
				</button>
				<button
					type="button"
					title={`${t('zoomReset')} (${modPrefix}0)`}
					onclick={() => uiStore.resetZoom()}
					class="min-w-[2.75rem] rounded-md px-1 py-0.5 text-center font-mono text-[11px] font-medium tabular-nums text-foreground transition-colors hover:bg-background cursor-pointer"
				>
					{uiStore.zoomLevel}%
				</button>
				<button
					type="button"
					aria-label={t('zoomIn')}
					title={`${t('zoomIn')} (${modPrefix}+)`}
					disabled={uiStore.zoomLevel >= ZOOM_MAX}
					onclick={() => uiStore.zoomIn()}
					class="inline-flex size-5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
				>
					<Plus class="size-3" />
				</button>
			</div>
		</div>
		<DropdownMenu.Separator class="my-1 hidden h-px bg-border/60 sm:block" />
		<DropdownMenu.Item
			onSelect={() => uiStore.toggleHideCompleted()}
			class="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent"
		>
			<span class="flex items-center gap-2">
				{#if uiStore.hideCompleted}
					<Eye class="size-3.5 text-muted-foreground" />
					<span>{t('showCompleted')}</span>
				{:else}
					<EyeOff class="size-3.5 text-muted-foreground" />
					<span>{t('hideCompleted')}</span>
				{/if}
			</span>
		</DropdownMenu.Item>
		<DropdownMenu.Item
			onSelect={() => uiStore.openArchive()}
			class="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent"
		>
			<span class="flex items-center gap-2">
				<Archive class="size-3.5 text-muted-foreground" />
				<span>{t('archiveTitle')}</span>
			</span>
		</DropdownMenu.Item>
		<DropdownMenu.Item
			onSelect={() => {
				uiStore.openPrintPreview();
			}}
			class="hidden cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent sm:flex"
		>
			<span class="flex items-center gap-2">
				<Printer class="size-3.5 text-muted-foreground" />
				<span>{t('print')}</span>
			</span>
			<span class="font-mono text-[10px] text-muted-foreground">{modPrefix}P</span>
		</DropdownMenu.Item>
		<DropdownMenu.Item
			onSelect={() => {
				uiStore.setSettingsSection('shortcuts');
				uiStore.openSettings();
			}}
			class="hidden cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent sm:flex"
		>
			<span class="flex items-center gap-2">
				<Keyboard class="size-3.5 text-muted-foreground" />
				<span>{t('sectionShortcuts')}</span>
			</span>
		</DropdownMenu.Item>
		<DropdownMenu.Item
			onSelect={() => uiStore.startTour(0)}
			class="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent"
		>
			<span class="flex items-center gap-2">
				<Compass class="size-3.5 text-muted-foreground" />
				<span>{t('quickGuide')}</span>
			</span>
		</DropdownMenu.Item>
		<DropdownMenu.Separator class="my-1 h-px bg-border/60" />
		<DropdownMenu.Item
			onSelect={() => uiStore.openSettings()}
			class="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent"
		>
			<span class="flex items-center gap-2">
				<Settings class="size-3.5 text-muted-foreground" />
				<span>{t('settings')}</span>
			</span>
			<span class="hidden font-mono text-[10px] text-muted-foreground sm:inline">{modPrefix},</span>
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Portal>
