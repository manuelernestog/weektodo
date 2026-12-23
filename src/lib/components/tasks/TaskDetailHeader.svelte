<script lang="ts">
	import { Popover } from 'bits-ui';
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Calendar from 'lucide-svelte/icons/calendar';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ClipboardCopy from 'lucide-svelte/icons/clipboard-copy';
	import Copy from 'lucide-svelte/icons/copy';
	import EllipsisVertical from 'lucide-svelte/icons/ellipsis-vertical';
	import ListChecks from 'lucide-svelte/icons/list-checks';
	import Maximize2 from 'lucide-svelte/icons/maximize-2';
	import Minimize2 from 'lucide-svelte/icons/minimize-2';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import type { Task } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';
	import TaskMovePanel from './TaskMovePanel.svelte';

	interface Props {
		task: Task;
		containerLabel: string;
		isMobile: boolean;
		movePopoverOpen?: boolean;
		moreMenuOpen?: boolean;
		onDuplicate: () => void;
		onCopyText: () => void;
		onDelete: () => void;
	}

	let {
		task,
		containerLabel,
		isMobile,
		movePopoverOpen = $bindable(false),
		moreMenuOpen = $bindable(false),
		onDuplicate,
		onCopyText,
		onDelete
	}: Props = $props();
</script>

<header class="flex items-center justify-between gap-2 border-b px-4 py-2.5">
	<div class="flex min-w-0 items-center gap-1">
		{#if uiStore.canGoBackTaskDetail}
			<button
				type="button"
				title={t('back')}
				aria-label={t('back')}
				onclick={() => uiStore.goBackTaskDetail()}
				class="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
			>
				<ArrowLeft class="size-3.5" />
			</button>
		{/if}
		{#if isMobile}
			<button
				type="button"
				onclick={() => (movePopoverOpen = !movePopoverOpen)}
				class={cn(
					'inline-flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer',
					movePopoverOpen && 'bg-secondary text-foreground'
				)}
			>
				{#if task.scheduledDate}
					<Calendar class="size-3.5 shrink-0" />
				{:else}
					<ListChecks class="size-3.5 shrink-0" />
				{/if}
				<span class="max-w-44 truncate">{containerLabel}</span>
				<ChevronDown class="size-3 shrink-0 opacity-70" />
			</button>
		{:else}
			<Popover.Root bind:open={movePopoverOpen}>
				<Popover.Trigger
					class={cn(
						'inline-flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer',
						movePopoverOpen && 'bg-secondary text-foreground'
					)}
				>
					{#if task.scheduledDate}
						<Calendar class="size-3.5 shrink-0" />
					{:else}
						<ListChecks class="size-3.5 shrink-0" />
					{/if}
					<span class="max-w-44 truncate">{containerLabel}</span>
					<ChevronDown class="size-3 shrink-0 opacity-70" />
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Content
						sideOffset={6}
						align="start"
						class="z-[60] w-72 rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg outline-none"
					>
						<TaskMovePanel {task} onClosePanel={() => (movePopoverOpen = false)} />
					</Popover.Content>
				</Popover.Portal>
			</Popover.Root>
		{/if}
	</div>

	<div class="flex items-center gap-0.5 sm:gap-1">
		<button
			type="button"
			title={uiStore.taskDetailExpanded ? t('collapseModal') : t('expandModal')}
			aria-label={uiStore.taskDetailExpanded ? t('collapseModal') : t('expandModal')}
			onclick={() => uiStore.toggleTaskDetailExpanded()}
			class="hidden sm:flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
		>
			{#if uiStore.taskDetailExpanded}
				<Minimize2 class="size-3.5" />
			{:else}
				<Maximize2 class="size-3.5" />
			{/if}
		</button>

		<div class="relative">
			<button
				type="button"
				title={t('moreOptions')}
				aria-label={t('moreOptions')}
				aria-haspopup="menu"
				aria-expanded={moreMenuOpen}
				onclick={(e) => {
					e.stopPropagation();
					moreMenuOpen = !moreMenuOpen;
				}}
				class={cn(
					'flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer',
					moreMenuOpen && 'bg-accent text-foreground'
				)}
			>
				<EllipsisVertical class="size-4" />
			</button>

			{#if moreMenuOpen}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div
					role="menu"
					tabindex="-1"
					onclick={(e) => e.stopPropagation()}
					class="absolute right-0 top-full z-30 mt-1 w-48 rounded-xl border bg-popover p-1 text-popover-foreground shadow-md"
				>
					<button
						type="button"
						role="menuitem"
						onclick={onDuplicate}
						class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-accent cursor-pointer"
					>
						<Copy class="size-3.5 text-muted-foreground" />
						<span>{t('duplicateTask')}</span>
					</button>

					<button
						type="button"
						role="menuitem"
						onclick={onCopyText}
						class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-accent cursor-pointer"
					>
						<ClipboardCopy class="size-3.5 text-muted-foreground" />
						<span>{t('copyTask')}</span>
					</button>

					<div class="my-1 border-t border-border/60"></div>

					<button
						type="button"
						role="menuitem"
						onclick={onDelete}
						class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-destructive transition-colors hover:bg-destructive/15 cursor-pointer"
					>
						<Trash2 class="size-3.5" />
						<span>{t('delete')}</span>
					</button>
				</div>
			{/if}
		</div>

		<button
			type="button"
			title={t('close')}
			aria-label={t('close')}
			onclick={() => uiStore.closeTaskDetail()}
			class="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
		>
			<X class="size-4" />
		</button>
	</div>
</header>
