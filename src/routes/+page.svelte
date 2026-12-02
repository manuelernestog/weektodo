<script lang="ts">
	import { onMount } from 'svelte';
	import { mcpStore } from '$lib/ai/mcp.svelte';
	import AiAssistantDrawer from '$lib/components/ai/AiAssistantDrawer.svelte';
	import ListsPanel from '$lib/components/lists/ListsPanel.svelte';
	import DeleteSpaceDialog from '$lib/components/navigation/DeleteSpaceDialog.svelte';
	import MobileNavPill from '$lib/components/navigation/MobileNavPill.svelte';
	import TopNavbar from '$lib/components/navigation/TopNavbar.svelte';
	import SearchCommandDialog from '$lib/components/search/SearchCommandDialog.svelte';
	import SettingsSheet from '$lib/components/settings/SettingsSheet.svelte';
	import RecurringDeleteDialog from '$lib/components/tasks/RecurringDeleteDialog.svelte';
	import TaskDetailSheet from '$lib/components/tasks/TaskDetailSheet.svelte';
	import ToastHost from '$lib/components/ui/toast/ToastHost.svelte';
	import WeekPanel from '$lib/components/week/WeekPanel.svelte';
	import { todayDateKey } from '$lib/domain/dates';
	import { checkDueReminders, sendTaskReminder } from '$lib/domain/notifications';
	import { printCurrentView } from '$lib/domain/print';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { syncStore } from '$lib/stores/sync.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	let splitContainer = $state<HTMLElement | null>(null);
	let isResizing = $state(false);
	let hasDraggedSplit = $state(false);
	let splitDragStartY = 0;
	const notifiedReminderKeys = new Set<string>();

	function dismissAppSplash() {
		const splash = document.getElementById('app-splash');
		if (!splash || splash.dataset.dismissed === 'true') return;
		splash.dataset.dismissed = 'true';
		requestAnimationFrame(() => {
			splash.classList.add('is-hidden');
			const remove = () => splash.remove();
			splash.addEventListener('transitionend', remove, { once: true });
			setTimeout(remove, 320);
		});
	}

	onMount(() => {
		void plannerStore
			.init()
			.then(async () => {
				dismissAppSplash();
				if (uiStore.startupSummaryNotification) {
					const todayPendingCount = plannerStore
						.getRootTasksForDay(todayDateKey())
						.filter((task) => !task.completed && !task.isSkipped).length;
					if (todayPendingCount > 0) {
						const body =
							todayPendingCount === 1
								? t('todaySummarySingle')
								: t('todaySummaryPlural').replace('{count}', String(todayPendingCount));
						await sendTaskReminder('WeekToDo', body);
					}
				}
				await checkDueReminders(plannerStore.weekTasks, notifiedReminderKeys);
				await syncStore.init(async () => {
					await Promise.all([plannerStore.refreshSpaces(), plannerStore.refreshAllTaskViews()]);
				});
				await mcpStore.init();
			})
			.catch(() => {
				dismissAppSplash();
			});
		const timer = setInterval(() => {
			void checkDueReminders(plannerStore.weekTasks, notifiedReminderKeys);
		}, 30_000);
		const syncTimer = setInterval(() => {
			if (syncStore.enabled) {
				void syncStore.syncNow();
			}
		}, 120_000);
		const handleBoardTabCapture = (event: KeyboardEvent) => {
			if (!event.ctrlKey || event.metaKey || event.altKey || event.key !== 'Tab') return;
			if (
				uiStore.selectedTaskId !== null ||
				uiStore.settingsOpen ||
				uiStore.searchOpen ||
				uiStore.aiOpen ||
				uiStore.pendingRecurringDeleteTaskId !== null ||
				uiStore.pendingDeleteSpaceId !== null
			) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			cycleBoard(event.shiftKey ? -1 : 1);
		};
		window.addEventListener('keydown', handleBoardTabCapture, { capture: true });
		return () => {
			clearInterval(timer);
			clearInterval(syncTimer);
			window.removeEventListener('keydown', handleBoardTabCapture, { capture: true });
			mcpStore.destroy();
		};
	});

	function cycleBoard(step: 1 | -1) {
		const boardIds: (string | null)[] = [null, ...plannerStore.spaces.map((s) => s.id)];
		if (boardIds.length <= 1) return;
		const currentIdx = boardIds.indexOf(uiStore.activeSpaceId);
		const baseIdx = currentIdx >= 0 ? currentIdx : 0;
		const nextIdx = (baseIdx + step + boardIds.length) % boardIds.length;
		const nextId = boardIds[nextIdx] ?? null;
		if (nextId !== uiStore.activeSpaceId) {
			void plannerStore.setActiveSpace(nextId);
		}
	}

	function isEditableElement(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		const tag = target.tagName;
		return (
			tag === 'INPUT' ||
			tag === 'TEXTAREA' ||
			tag === 'SELECT' ||
			target.isContentEditable
		);
	}

	function handleGlobalKeydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
			event.preventDefault();
			uiStore.toggleSearch();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'j') {
			event.preventDefault();
			uiStore.toggleAi();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key === ',') {
			event.preventDefault();
			uiStore.toggleSettings();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && (event.key === '+' || event.key === '=')) {
			event.preventDefault();
			uiStore.zoomIn();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && (event.key === '-' || event.key === '_')) {
			event.preventDefault();
			uiStore.zoomOut();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key === '0') {
			event.preventDefault();
			uiStore.resetZoom();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && (event.key === 'p' || event.key === 'P')) {
			event.preventDefault();
			void printCurrentView();
			return;
		}
		if (event.ctrlKey || event.metaKey) return;
		if (
			uiStore.selectedTaskId !== null ||
			uiStore.settingsOpen ||
			uiStore.searchOpen ||
			uiStore.aiOpen
		) {
			return;
		}
		if (isEditableElement(event.target)) return;

		if (event.altKey && event.key === 'ArrowLeft') {
			event.preventDefault();
			void plannerStore.prevWeek();
			return;
		}
		if (event.altKey && event.key === 'ArrowRight') {
			event.preventDefault();
			void plannerStore.nextWeek();
			return;
		}
		if (event.altKey) return;

		if (event.key === '1') {
			uiStore.setLayoutMode('week');
		} else if (event.key === '2') {
			uiStore.setLayoutMode('split');
		} else if (event.key === '3') {
			uiStore.setLayoutMode('lists');
		} else if (event.key === 'v' || event.key === 'V') {
			uiStore.setWeekViewMode(uiStore.weekViewMode === 'list' ? 'blocks' : 'list');
		} else if (event.key === 't' || event.key === 'T') {
			void plannerStore.goToToday();
		} else if (event.key === '/') {
			event.preventDefault();
			uiStore.openSearch();
		}
	}

	function startSplitResize(event: PointerEvent) {
		event.preventDefault();
		isResizing = true;
		hasDraggedSplit = false;
		splitDragStartY = event.clientY;
	}

	function handlePointerMove(event: PointerEvent) {
		if (!isResizing || !splitContainer) return;
		if (!hasDraggedSplit) {
			if (Math.abs(event.clientY - splitDragStartY) < 3) return;
			hasDraggedSplit = true;
		}
		const rect = splitContainer.getBoundingClientRect();
		if (rect.height <= 0) return;
		const ratio = (event.clientY - rect.top) / rect.height;
		uiStore.setSplitRatio(ratio);
	}

	function stopSplitResize() {
		isResizing = false;
		hasDraggedSplit = false;
	}

	function resetSplitRatio() {
		isResizing = false;
		hasDraggedSplit = false;
		uiStore.setSplitRatio(0.5);
	}
</script>

<svelte:window
	onkeydown={handleGlobalKeydown}
	onfocus={() => {
		if (syncStore.enabled) {
			void syncStore.syncNow();
		}
	}}
	onpointermove={handlePointerMove}
	onpointerup={stopSplitResize}
/>

<div class={cn('flex h-dvh flex-col overflow-hidden bg-background', isResizing && 'select-none')}>
	<TopNavbar />

	<div class="hidden items-baseline justify-between border-b border-border/60 px-5 pt-2 pb-1.5 print:flex">
		<div class="flex items-baseline gap-2.5">
			<span class="text-sm font-semibold tracking-tight">{t('appName')}</span>
			{#if uiStore.layoutMode !== 'lists'}
				<span class="text-xs font-medium text-muted-foreground">{plannerStore.weekRangeLabel}</span>
			{/if}
		</div>
		{#if uiStore.layoutMode !== 'week'}
			<span class="text-xs text-muted-foreground">
				{uiStore.activeSpaceId === null
					? t('principalSpace')
					: (plannerStore.spaces.find((s) => s.id === uiStore.activeSpaceId)?.title ?? t('principalSpace'))}
			</span>
		{/if}
	</div>

	<main
		bind:this={splitContainer}
		class={cn(
			'hidden min-h-0 flex-1 flex-col print:flex sm:flex',
			uiStore.uiStyle === 'paper' ? 'bg-background' : 'bg-muted/35 dark:bg-background'
		)}
	>
		{#if uiStore.layoutMode === 'week'}
			<div class="min-h-0 flex-1">
				<WeekPanel mode={uiStore.weekViewMode} />
			</div>
		{:else if uiStore.layoutMode === 'lists'}
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{:else}
			<div
				class={cn(
					'min-h-0',
					!hasDraggedSplit &&
						'transition-[flex-basis] duration-200 ease-out motion-reduce:transition-none'
				)}
				style="flex: 0 0 {uiStore.splitRatio * 100}%"
			>
				<WeekPanel mode={uiStore.weekViewMode} />
			</div>
			<div
				role="separator"
				aria-orientation="horizontal"
				aria-label="Redimensionar paneles"
				onpointerdown={startSplitResize}
				ondblclick={resetSplitRatio}
				class={cn(
					'group flex shrink-0 cursor-row-resize items-center justify-center bg-transparent print:hidden',
					uiStore.uiStyle === 'paper' ? 'mx-4 h-7 sm:mx-6' : 'h-2.5'
				)}
			>
				{#if uiStore.uiStyle === 'paper'}
					<span
						class={cn(
							'h-px w-full bg-foreground/15 transition-colors group-hover:h-[2px] group-hover:bg-foreground/35',
							isResizing && 'h-[2px] bg-primary/60'
						)}
					></span>
				{:else}
					<span
						class={cn(
							'h-1 w-12 rounded-full bg-border/80 transition-colors group-hover:bg-foreground/35',
							isResizing && 'bg-primary/60'
						)}
					></span>
				{/if}
			</div>
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{/if}
	</main>

	<main
		class={cn(
			'flex min-h-0 flex-1 flex-col print:hidden sm:hidden',
			uiStore.uiStyle === 'paper' ? 'bg-background' : 'bg-muted/35 dark:bg-background'
		)}
	>
		{#if uiStore.mobileTab === 'week'}
			<div class="min-h-0 flex-1">
				<WeekPanel mode={uiStore.weekViewMode} />
			</div>
		{:else}
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{/if}
	</main>

	<MobileNavPill />

	<TaskDetailSheet />
	<RecurringDeleteDialog />
	<DeleteSpaceDialog />
	<SearchCommandDialog />
	<AiAssistantDrawer />
	<SettingsSheet />
	<ToastHost />
</div>
