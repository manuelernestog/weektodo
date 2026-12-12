<script lang="ts">
	import { onMount } from 'svelte';
	import { mcpStore } from '$lib/ai/mcp.svelte';
	import AiAssistantDrawer from '$lib/components/ai/AiAssistantDrawer.svelte';
	import ListsPanel from '$lib/components/lists/ListsPanel.svelte';
	import ArchiveDialog from '$lib/components/navigation/ArchiveDialog.svelte';
	import DeleteSpaceDialog from '$lib/components/navigation/DeleteSpaceDialog.svelte';
	import MobileNavPill from '$lib/components/navigation/MobileNavPill.svelte';
	import TopNavbar from '$lib/components/navigation/TopNavbar.svelte';
	import InteractiveTour from '$lib/components/onboarding/InteractiveTour.svelte';
	import OnboardingModal from '$lib/components/onboarding/OnboardingModal.svelte';
	import SearchCommandDialog from '$lib/components/search/SearchCommandDialog.svelte';
	import SettingsSheet from '$lib/components/settings/SettingsSheet.svelte';
	import RecurringDeleteDialog from '$lib/components/tasks/RecurringDeleteDialog.svelte';
	import TaskDetailSheet from '$lib/components/tasks/TaskDetailSheet.svelte';
	import ToastHost from '$lib/components/ui/toast/ToastHost.svelte';
	import PrintPreviewDialog from '$lib/components/week/PrintPreviewDialog.svelte';
	import WeekPanel from '$lib/components/week/WeekPanel.svelte';
	import { initBackNavigation } from '$lib/domain/back-navigation';
	import { todayDateKey } from '$lib/domain/dates';
	import { syncBackendErrorReporting } from '$lib/domain/error-reporting';
	import {
		checkDueDailyReminders,
		checkDueReminders,
		isMobileTauriRuntime
	} from '$lib/domain/notifications';
	import { isLinuxDesktopPlatform } from '$lib/domain/window-drag';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { aiStore } from '$lib/stores/ai.svelte';
	import { backupStore } from '$lib/stores/backup.svelte';
	import { syncStore } from '$lib/stores/sync.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { updaterStore } from '$lib/stores/updater.svelte';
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
		void syncBackendErrorReporting(uiStore.errorReportingEnabled);
		void plannerStore
			.init()
			.then(async () => {
				dismissAppSplash();
				if (!uiStore.onboardingCompleted) {
					const hasExistingData =
						plannerStore.lists.length > 0 ||
						plannerStore.weekTasks.length > 0 ||
						plannerStore.spaces.length > 0;
					if (hasExistingData && !uiStore.onboardingExplicitlyReset) {
						uiStore.completeOnboarding();
					} else {
						uiStore.openOnboarding();
					}
				}
				if (isMobileTauriRuntime()) {
					uiStore.syncDailyReminders();
				} else {
					await checkDueReminders(plannerStore.weekTasks, notifiedReminderKeys);
					await checkDueDailyReminders(
						{
							enabled: uiStore.dailyReminderEnabled,
							time: uiStore.dailyReminderTime,
							visibleDays: uiStore.visibleDays
						},
						notifiedReminderKeys
					);
				}
				await syncStore.init(async () => {
					await Promise.all([plannerStore.refreshSpaces(), plannerStore.refreshAllTaskViews()]);
				});
				await backupStore.init();
				await aiStore.init();
				await mcpStore.init();
				if (uiStore.autoCheckUpdates) {
					void updaterStore.checkForUpdates({ silent: true });
				}
			})
			.catch(() => {
				dismissAppSplash();
				if (!uiStore.onboardingCompleted) {
					const hasExistingData =
						plannerStore.lists.length > 0 ||
						plannerStore.weekTasks.length > 0 ||
						plannerStore.spaces.length > 0;
					if (hasExistingData && !uiStore.onboardingExplicitlyReset) {
						uiStore.completeOnboarding();
					} else {
						uiStore.openOnboarding();
					}
				}
			});
		const timer = setInterval(() => {
			if (!isMobileTauriRuntime()) {
				void checkDueReminders(plannerStore.weekTasks, notifiedReminderKeys);
				void checkDueDailyReminders(
					{
						enabled: uiStore.dailyReminderEnabled,
						time: uiStore.dailyReminderTime,
						visibleDays: uiStore.visibleDays
					},
					notifiedReminderKeys
				);
			}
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
		const cleanupBackNavigation = initBackNavigation();
		return () => {
			clearInterval(timer);
			clearInterval(syncTimer);
			window.removeEventListener('keydown', handleBoardTabCapture, { capture: true });
			cleanupBackNavigation();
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
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'e') {
			event.preventDefault();
			uiStore.toggleAddKind();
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
			if (uiStore.printPreviewOpen) return;
			uiStore.openPrintPreview();
			return;
		}
		if (event.ctrlKey || event.metaKey) return;
		if (
			uiStore.selectedTaskId !== null ||
			uiStore.settingsOpen ||
			uiStore.searchOpen ||
			uiStore.aiOpen ||
			(typeof document !== 'undefined' &&
				document.querySelector('[role="dialog"], [role="alertdialog"]') !== null)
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
	onpointercancel={stopSplitResize}
	onblur={stopSplitResize}
/>

<div
	class={cn(
		'flex flex-col overflow-hidden bg-background print:hidden',
		isLinuxDesktopPlatform() ? 'h-full' : 'h-dvh',
		isResizing && 'select-none'
	)}
>
	<TopNavbar />

	{#if !uiStore.isMobile}
		<main
			bind:this={splitContainer}
			class={cn(
				'flex min-h-0 flex-1 flex-col print:flex',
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
					aria-label={t('resizePanels')}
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
	{:else}
		<main
			class={cn(
				'flex min-h-0 flex-1 flex-col print:hidden',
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
	{/if}

	<TaskDetailSheet />
	<RecurringDeleteDialog />
	<DeleteSpaceDialog />
	<ArchiveDialog />
	<SearchCommandDialog />
	<AiAssistantDrawer />
	<SettingsSheet />
	<OnboardingModal />
	<InteractiveTour />
	<ToastHost />
</div>

<PrintPreviewDialog />
