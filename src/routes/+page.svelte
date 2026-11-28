<script lang="ts">
	import CalendarDays from 'lucide-svelte/icons/calendar-days';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Columns3 from 'lucide-svelte/icons/columns-3';
	import LayoutPanelTop from 'lucide-svelte/icons/layout-panel-top';
	import ListChecks from 'lucide-svelte/icons/list-checks';
	import ListTodo from 'lucide-svelte/icons/list-todo';
	import Moon from 'lucide-svelte/icons/moon';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import Settings from 'lucide-svelte/icons/settings';
	import Sun from 'lucide-svelte/icons/sun';
	import { onMount } from 'svelte';
	import ListsPanel from '$lib/components/lists/ListsPanel.svelte';
	import SettingsSheet from '$lib/components/settings/SettingsSheet.svelte';
	import TaskDetailSheet from '$lib/components/tasks/TaskDetailSheet.svelte';
	import { Button } from '$lib/components/ui/button';
	import WeekPanel from '$lib/components/week/WeekPanel.svelte';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	let splitContainer = $state<HTMLElement | null>(null);
	let isResizing = $state(false);

	onMount(() => {
		void plannerStore.init();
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
		if (event.ctrlKey || event.metaKey) return;
		if (uiStore.selectedTaskId !== null || uiStore.settingsOpen) return;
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
</script>

<svelte:window
	onkeydown={handleGlobalKeydown}
	onpointermove={handlePointerMove}
	onpointerup={stopSplitResize}
/>

<div class={cn('flex h-dvh flex-col overflow-hidden bg-background', isResizing && 'select-none')}>
	<header class="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4">
		<div class="flex items-center gap-1.5">
			<span class="mr-2 text-sm font-semibold tracking-tight">{t('appName')}</span>
			<Button
				variant="ghost"
				size="icon"
				aria-label={t('prevWeek')}
				onclick={() => void plannerStore.prevWeek()}
			>
				<ChevronLeft class="size-4" />
			</Button>
			<Button
				variant="ghost"
				size="icon"
				aria-label={t('nextWeek')}
				onclick={() => void plannerStore.nextWeek()}
			>
				<ChevronRight class="size-4" />
			</Button>
			<Button
				variant="outline"
				size="sm"
				class="hidden sm:inline-flex"
				onclick={() => void plannerStore.goToToday()}
			>
				{t('today')}
			</Button>
			<span class="ml-1 hidden text-xs font-medium text-muted-foreground md:inline">
				{plannerStore.weekRangeLabel}
			</span>
		</div>

		<div class="flex items-center gap-1.5 sm:gap-2">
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
					<span class="hidden md:inline">{t('toToday')}</span>
				</Button>
			{/if}

			<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
				<Button
					variant={uiStore.weekViewMode === 'list' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => uiStore.setWeekViewMode('list')}
				>
					<ListTodo class="size-3.5" />
					<span class="hidden sm:inline">{t('viewList')}</span>
				</Button>
				<Button
					variant={uiStore.weekViewMode === 'blocks' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => uiStore.setWeekViewMode('blocks')}
				>
					<Columns3 class="size-3.5" />
					<span class="hidden sm:inline">{t('viewBlocks')}</span>
				</Button>
			</div>

			<div class="hidden rounded-md border bg-muted/40 p-0.5 sm:inline-flex">
				<Button
					variant={uiStore.layoutMode === 'week' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2 text-xs"
					onclick={() => uiStore.setLayoutMode('week')}
				>
					<CalendarDays class="size-3.5" />
					{t('layoutWeek')}
				</Button>
				<Button
					variant={uiStore.layoutMode === 'split' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2 text-xs"
					onclick={() => uiStore.setLayoutMode('split')}
				>
					<LayoutPanelTop class="size-3.5" />
					{t('layoutSplit')}
				</Button>
				<Button
					variant={uiStore.layoutMode === 'lists' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2 text-xs"
					onclick={() => uiStore.setLayoutMode('lists')}
				>
					{t('layoutLists')}
				</Button>
			</div>

			<Button
				variant="ghost"
				size="icon"
				aria-label={t('toggleTheme')}
				onclick={() => uiStore.toggleDarkMode()}
			>
				{#if uiStore.darkMode}
					<Sun class="size-4" />
				{:else}
					<Moon class="size-4" />
				{/if}
			</Button>

			<Button
				variant="ghost"
				size="icon"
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
	<SettingsSheet />
</div>
