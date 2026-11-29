<script lang="ts">
	import CalendarDays from 'lucide-svelte/icons/calendar-days';
	import Check from 'lucide-svelte/icons/check';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Columns3 from 'lucide-svelte/icons/columns-3';
	import ListChecks from 'lucide-svelte/icons/list-checks';
	import ListTodo from 'lucide-svelte/icons/list-todo';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import Search from 'lucide-svelte/icons/search';
	import Settings from 'lucide-svelte/icons/settings';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import { onMount } from 'svelte';
	import AiAssistantDrawer from '$lib/components/ai/AiAssistantDrawer.svelte';
	import FocusDrawer from '$lib/components/lists/FocusDrawer.svelte';
	import ListsPanel from '$lib/components/lists/ListsPanel.svelte';
	import SearchCommandDialog from '$lib/components/search/SearchCommandDialog.svelte';
	import SettingsSheet from '$lib/components/settings/SettingsSheet.svelte';
	import RecurringDeleteDialog from '$lib/components/tasks/RecurringDeleteDialog.svelte';
	import TaskDetailSheet from '$lib/components/tasks/TaskDetailSheet.svelte';
	import { Button } from '$lib/components/ui/button';
	import ToastHost from '$lib/components/ui/toast/ToastHost.svelte';
	import WeekDatePicker from '$lib/components/week/WeekDatePicker.svelte';
	import WeekPanel from '$lib/components/week/WeekPanel.svelte';
	import { todayDateKey } from '$lib/domain/dates';
	import { checkDueReminders, sendTaskReminder } from '$lib/domain/notifications';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { syncStore } from '$lib/stores/sync.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	let splitContainer = $state<HTMLElement | null>(null);
	let isResizing = $state(false);
	let plannerMenuOpen = $state(false);
	let plannerMenuContainer = $state<HTMLElement | null>(null);
	const notifiedReminderKeys = new Set<string>();

	onMount(() => {
		void plannerStore.init().then(async () => {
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
		});
		const timer = setInterval(() => {
			void checkDueReminders(plannerStore.weekTasks, notifiedReminderKeys);
		}, 30_000);
		const syncTimer = setInterval(() => {
			if (syncStore.enabled) {
				void syncStore.syncNow();
			}
		}, 120_000);
		return () => {
			clearInterval(timer);
			clearInterval(syncTimer);
		};
	});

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
	}

	function handlePointerMove(event: PointerEvent) {
		if (!isResizing || !splitContainer) return;
		const rect = splitContainer.getBoundingClientRect();
		if (rect.height <= 0) return;
		const ratio = (event.clientY - rect.top) / rect.height;
		uiStore.setSplitRatio(ratio);
	}

	function stopSplitResize() {
		isResizing = false;
	}

	function handleWindowClick(event: MouseEvent) {
		if (
			plannerMenuOpen &&
			plannerMenuContainer &&
			!plannerMenuContainer.contains(event.target as Node | null)
		) {
			plannerMenuOpen = false;
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && plannerMenuOpen) {
			plannerMenuOpen = false;
		}
		handleGlobalKeydown(e);
	}}
	onfocus={() => {
		if (syncStore.enabled) {
			void syncStore.syncNow();
		}
	}}
	onclick={handleWindowClick}
	onpointermove={handlePointerMove}
	onpointerup={stopSplitResize}
/>

<div class={cn('flex h-dvh flex-col overflow-hidden bg-background', isResizing && 'select-none')}>
	<header
		class="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:px-4"
	>
		<!-- Izquierda: Marca + Navegación de semana + Mini calendario -->
		<div class="flex min-w-0 items-center gap-1">
			<span class="mr-1.5 text-sm font-semibold tracking-tight">{t('appName')}</span>
			<Button
				variant="ghost"
				size="icon"
				class="size-8"
				aria-label={t('prevWeek')}
				onclick={() => void plannerStore.prevWeek()}
			>
				<ChevronLeft class="size-4" />
			</Button>
			<Button
				variant="ghost"
				size="icon"
				class="size-8"
				aria-label={t('nextWeek')}
				onclick={() => void plannerStore.nextWeek()}
			>
				<ChevronRight class="size-4" />
			</Button>
			<Button
				variant="outline"
				size="sm"
				class="hidden h-7 px-2.5 text-xs md:inline-flex"
				onclick={() => void plannerStore.goToToday()}
			>
				{t('today')}
			</Button>
			<WeekDatePicker />
		</div>

		<!-- Centro (Desktop): Planificador (con dropdown Lista/Bloques) + Tablero combinables -->
		<div class="hidden justify-self-center items-center gap-1 rounded-md border bg-muted/40 p-0.5 sm:inline-flex">
			<div bind:this={plannerMenuContainer} class="relative inline-flex items-center">
				<Button
					variant="ghost"
					size="sm"
					class={cn(
						'h-7 rounded-r-none px-2.5 text-xs',
						uiStore.showPlanner
							? 'bg-foreground/5 font-medium text-foreground shadow-xs hover:bg-foreground/10 hover:text-foreground'
							: 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
					)}
					onclick={() => uiStore.togglePlanner()}
				>
					<CalendarDays class="size-3.5" />
					{t('layoutWeek')}
				</Button>
				<Button
					variant="ghost"
					size="sm"
					aria-label={t('plannerView')}
					aria-expanded={plannerMenuOpen}
					class={cn(
						'h-7 rounded-l-none border-l px-1.5 text-xs',
						uiStore.showPlanner
							? 'border-foreground/10 bg-foreground/5 font-medium text-foreground shadow-xs hover:bg-foreground/15 hover:text-foreground'
							: 'border-border/50 text-muted-foreground hover:bg-accent/60 hover:text-foreground'
					)}
					onclick={(e) => {
						e.stopPropagation();
						plannerMenuOpen = !plannerMenuOpen;
					}}
				>
					<ChevronDown class="size-3" />
				</Button>

				{#if plannerMenuOpen}
					<div
						role="menu"
						class="absolute left-0 top-full z-40 mt-1.5 w-36 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
					>
						<button
							type="button"
							role="menuitem"
							onclick={() => {
								uiStore.setWeekViewMode('list');
								plannerMenuOpen = false;
							}}
							class={cn(
								'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-accent cursor-pointer',
								uiStore.weekViewMode === 'list' && 'font-medium'
							)}
						>
							<span class="flex items-center gap-2">
								<ListTodo class="size-3.5 text-muted-foreground" />
								{t('viewList')}
							</span>
							{#if uiStore.weekViewMode === 'list'}
								<Check class="size-3.5 text-primary" />
							{/if}
						</button>
						<button
							type="button"
							role="menuitem"
							onclick={() => {
								uiStore.setWeekViewMode('blocks');
								plannerMenuOpen = false;
							}}
							class={cn(
								'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-accent cursor-pointer',
								uiStore.weekViewMode === 'blocks' && 'font-medium'
							)}
						>
							<span class="flex items-center gap-2">
								<Columns3 class="size-3.5 text-muted-foreground" />
								{t('viewBlocks')}
							</span>
							{#if uiStore.weekViewMode === 'blocks'}
								<Check class="size-3.5 text-primary" />
							{/if}
						</button>
					</div>
				{/if}
			</div>

			<Button
				variant="ghost"
				size="sm"
				class={cn(
					'h-7 px-2.5 text-xs',
					uiStore.showBoard
						? 'bg-foreground/5 font-medium text-foreground shadow-xs hover:bg-foreground/15 hover:text-foreground'
						: 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
				)}
				onclick={() => uiStore.toggleBoard()}
			>
				<ListChecks class="size-3.5" />
				{t('layoutLists')}
			</Button>
		</div>

		<!-- Derecha: Rollover + Toggle vista Mobile + Buscador + Ajustes -->
		<div class="flex items-center gap-1.5 justify-self-end">
			{#if plannerStore.overdueCount > 0}
				<Button
					variant="outline"
					size="sm"
					class="h-7 px-2 text-xs"
					title={t('rolloverTitle')}
					onclick={() => void plannerStore.rolloverOverdue()}
				>
					<RotateCcw class="size-3" />
					<span>{plannerStore.overdueCount}</span>
					<span class="hidden lg:inline">{t('toToday')}</span>
				</Button>
			{/if}

			{#if uiStore.mobileTab === 'week'}
				<Button
					variant="outline"
					size="sm"
					class="h-7 px-2 text-xs sm:hidden"
					aria-label={t('plannerView')}
					onclick={() =>
						uiStore.setWeekViewMode(uiStore.weekViewMode === 'list' ? 'blocks' : 'list')}
				>
					{#if uiStore.weekViewMode === 'list'}
						<ListTodo class="size-3.5" />
						<span>{t('viewList')}</span>
					{:else}
						<Columns3 class="size-3.5" />
						<span>{t('viewBlocks')}</span>
					{/if}
				</Button>
			{/if}

			<Button
				variant="ghost"
				size="icon"
				class="size-8"
				aria-label={t('search')}
				title={`${t('search')} (⌘K)`}
				onclick={() => uiStore.openSearch()}
			>
				<Search class="size-4" />
			</Button>

			<Button
				variant="ghost"
				size="icon"
				class="size-8"
				aria-label={t('aiAssistant')}
				title={`${t('aiAssistant')} (⌘J)`}
				onclick={() => uiStore.toggleAi()}
			>
				<Sparkles class="size-4" />
			</Button>

			<Button
				variant="ghost"
				size="icon"
				class="size-8"
				aria-label={t('settings')}
				title={t('settings')}
				onclick={() => uiStore.openSettings()}
			>
				<Settings class="size-4" />
			</Button>
		</div>
	</header>

	{#if plannerStore.error}
		<div class="flex items-center justify-between border-b bg-destructive/10 px-4 py-1.5 text-xs text-destructive">
			<span>{plannerStore.error}</span>
			<button
				type="button"
				class="underline cursor-pointer"
				onclick={() => (plannerStore.error = null)}
			>
				{t('close')}
			</button>
		</div>
	{/if}

	<!-- Desktop: 3 modos de layout -->
	<main bind:this={splitContainer} class="hidden min-h-0 flex-1 flex-col sm:flex">
		{#if uiStore.layoutMode === 'week'}
			<div class="min-h-0 flex-1">
				<WeekPanel mode={uiStore.weekViewMode} />
			</div>
		{:else if uiStore.layoutMode === 'lists'}
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{:else}
			<div class="min-h-0" style="flex: 0 0 {uiStore.splitRatio * 100}%">
				<WeekPanel mode={uiStore.weekViewMode} />
			</div>
			<div
				role="separator"
				aria-orientation="horizontal"
				aria-label="Redimensionar paneles"
				onpointerdown={startSplitResize}
				class={cn(
					'group flex h-1.5 shrink-0 cursor-row-resize items-center justify-center border-y bg-muted/40 transition-colors hover:bg-primary/20',
					isResizing && 'bg-primary/25'
				)}
			>
				<span class="h-0.5 w-8 rounded-full bg-border transition-colors group-hover:bg-primary/50"></span>
			</div>
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{/if}
	</main>

	<!-- Mobile: pestaña única + barra inferior -->
	<main class="flex min-h-0 flex-1 flex-col sm:hidden">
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

	<nav class="flex h-12 shrink-0 items-center justify-around border-t bg-background sm:hidden">
		<Button
			variant={uiStore.mobileTab === 'week' ? 'secondary' : 'ghost'}
			size="sm"
			class="mx-2 flex-1"
			onclick={() => uiStore.setMobileTab('week')}
		>
			<CalendarDays class="size-4" />
			{t('layoutWeek')}
		</Button>
		<Button
			variant={uiStore.mobileTab === 'lists' ? 'secondary' : 'ghost'}
			size="sm"
			class="mx-2 flex-1"
			onclick={() => uiStore.setMobileTab('lists')}
		>
			<ListChecks class="size-4" />
			{t('layoutLists')}
		</Button>
	</nav>

	<TaskDetailSheet />
	<RecurringDeleteDialog />
	<FocusDrawer />
	<SearchCommandDialog />
	<AiAssistantDrawer />
	<SettingsSheet />
	<ToastHost />
</div>
