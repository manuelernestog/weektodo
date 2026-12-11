<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import CalendarDays from 'lucide-svelte/icons/calendar-days';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Columns3 from 'lucide-svelte/icons/columns-3';
	import Ellipsis from 'lucide-svelte/icons/ellipsis';
	import Kanban from 'lucide-svelte/icons/kanban';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import Rows2 from 'lucide-svelte/icons/rows-2';
	import Search from 'lucide-svelte/icons/search';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import { Button } from '$lib/components/ui/button';
	import WeekDatePicker from '$lib/components/week/WeekDatePicker.svelte';
	import { isTauriRuntime } from '$lib/db';
	import { handleOverlayWindowDrag } from '$lib/domain/window-drag';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';
	import MoreOptionsMenuContent from './MoreOptionsMenuContent.svelte';
	import PlannerMenuContent from './PlannerMenuContent.svelte';
	import SpaceMenuContent from './SpaceMenuContent.svelte';

	const isMac =
		typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
	const isMacDesktop = isTauriRuntime() && isMac;
	const modPrefix = isMac ? '⌘' : 'Ctrl+';

	let plannerMenuOpen = $state(false);
	let boardMenuOpen = $state(false);
	let wasTourOpen = false;
	let tablistContainer = $state<HTMLElement | null>(null);
	let spaceMenuRef = $state<ReturnType<typeof SpaceMenuContent> | null>(null);

	const activeSpaceLabel = $derived.by(() => {
		if (uiStore.activeSpaceId === null) return t('principalSpace');
		return (
			plannerStore.spaces.find((s) => s.id === uiStore.activeSpaceId)?.title ??
			t('principalSpace')
		);
	});
	const showPlannerDatesDesktop = $derived(uiStore.layoutMode !== 'lists');
	const showPlannerDatesMobile = $derived(uiStore.mobileTab !== 'lists');

	function closeMenus() {
		plannerMenuOpen = false;
		boardMenuOpen = false;
	}

	$effect(() => {
		if (uiStore.tourOpen) {
			wasTourOpen = true;
			plannerMenuOpen = uiStore.tourOpenDropdown === 'planner';
			boardMenuOpen = uiStore.tourOpenDropdown === 'board';
		} else if (wasTourOpen) {
			wasTourOpen = false;
			plannerMenuOpen = false;
			boardMenuOpen = false;
		}
	});

	function handleWindowPointerDown(event: PointerEvent) {
		if (uiStore.tourOpen) return;
		const target = event.target as Node | null;
		if ((plannerMenuOpen || boardMenuOpen) && !(tablistContainer?.contains(target) ?? false)) {
			closeMenus();
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || (!plannerMenuOpen && !boardMenuOpen)) return;
		if (spaceMenuRef?.cancelInline()) return;
		closeMenus();
	}
</script>

<svelte:window onpointerdown={handleWindowPointerDown} onkeydown={handleWindowKeydown} />

{#snippet weekNavControls(className?: string)}
	<div
		data-no-drag
		class={cn(
			'h-9 items-center gap-0.5 rounded-full border border-border/80 bg-card px-1 sm:h-8',
			className
		)}
	>
		<Button
			variant="ghost"
			size="icon"
			class="size-7 touch-manipulation rounded-full text-muted-foreground transition-all duration-150 hover:bg-muted/70 hover:text-foreground active:scale-90 active:bg-accent active:text-accent-foreground sm:size-6"
			aria-label={t('prevWeek')}
			onclick={() => void plannerStore.prevWeek()}
		>
			<ChevronLeft class="size-4 sm:size-3.5" />
		</Button>
		<Button
			variant="ghost"
			size="sm"
			class="h-7 touch-manipulation rounded-full px-2.5 text-[13px] font-medium text-foreground/90 transition-all duration-150 hover:bg-muted/70 hover:text-foreground active:scale-95 active:bg-accent active:text-accent-foreground sm:h-6 sm:text-xs"
			onclick={() => void plannerStore.goToToday()}
		>
			{t('today')}
		</Button>
		<Button
			variant="ghost"
			size="icon"
			class="size-7 touch-manipulation rounded-full text-muted-foreground transition-all duration-150 hover:bg-muted/70 hover:text-foreground active:scale-90 active:bg-accent active:text-accent-foreground sm:size-6"
			aria-label={t('nextWeek')}
			onclick={() => void plannerStore.nextWeek()}
		>
			<ChevronRight class="size-4 sm:size-3.5" />
		</Button>
	</div>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<header
	onmousedown={handleOverlayWindowDrag}
	class={cn(
		'flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background/95 print:hidden sm:h-[52px] lg:grid lg:grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)]',
		isMacDesktop ? 'pl-[86px] pr-3.5' : 'px-5 sm:px-4'
	)}
>
	<div class="flex shrink-0 items-center gap-1 sm:gap-1.5 lg:gap-2">
		{#if !isMacDesktop}
			<span class="mr-0.5 hidden text-sm font-semibold tracking-tight lg:inline">
				{t('appName')}
			</span>
		{/if}

		{#if showPlannerDatesDesktop}
			{@render weekNavControls('hidden sm:inline-flex')}
		{/if}

		{#if !showPlannerDatesMobile}
			<span class="max-w-[210px] truncate text-[17px] font-semibold tracking-tight text-foreground sm:hidden">
				{activeSpaceLabel}
			</span>
		{/if}

		<div
			data-no-drag
			class={cn(
				!showPlannerDatesMobile && 'hidden',
				showPlannerDatesDesktop ? 'sm:block' : 'sm:hidden'
			)}
		>
			<WeekDatePicker />
		</div>
	</div>

	<div bind:this={tablistContainer} data-no-drag data-tour="nav-modes" class="relative hidden shrink-0 justify-self-center sm:block">
		<div
			role="tablist"
			aria-label={t('viewModeLabel')}
			class="inline-flex h-8 items-center gap-0.5 rounded-full border border-border/80 bg-muted/70 p-0.5"
		>
			<div
				data-tour="nav-planner"
				class={cn(
					'inline-flex h-7 items-center rounded-full transition-colors',
					uiStore.layoutMode === 'week'
						? 'bg-card text-foreground shadow-xs'
						: 'text-muted-foreground has-[[data-nav-main]:hover]:bg-foreground/[0.03] has-[[data-nav-main]:hover]:text-foreground'
				)}
			>
				<button
					type="button"
					role="tab"
					data-nav-main
					aria-selected={uiStore.layoutMode === 'week'}
					onclick={() => {
						boardMenuOpen = false;
						if (uiStore.layoutMode === 'week') {
							plannerMenuOpen = !plannerMenuOpen;
						} else {
							uiStore.setLayoutMode('week');
							plannerMenuOpen = false;
						}
					}}
					title={t('layoutWeek')}
					class="inline-flex h-7 items-center gap-1.5 rounded-l-full pl-2 pr-1 text-xs font-medium cursor-pointer lg:pl-2.5"
				>
					{#if uiStore.weekViewMode === 'blocks'}
						<Columns3 class="size-3.5" />
					{:else}
						<CalendarDays class="size-3.5" />
					{/if}
					<span class="hidden md:inline">{t('layoutWeek')}</span>
				</button>
				<button
					type="button"
					aria-label={t('plannerView')}
					aria-expanded={plannerMenuOpen}
					onclick={(e) => {
						e.stopPropagation();
						boardMenuOpen = false;
						plannerMenuOpen = !plannerMenuOpen;
					}}
					class={cn(
						'group/chev mr-0.5 inline-flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground cursor-pointer',
						plannerMenuOpen && 'bg-foreground/[0.06] text-foreground'
					)}
				>
					<ChevronDown
						class={cn(
							'size-3 opacity-75 transition-opacity group-hover/chev:opacity-100',
							plannerMenuOpen && 'opacity-100'
						)}
					/>
				</button>
			</div>

			<button
				type="button"
				role="tab"
				aria-selected={uiStore.layoutMode === 'split'}
				onclick={() => {
					closeMenus();
					uiStore.setLayoutMode('split');
				}}
				title={t('layoutSplit')}
				class={cn(
					'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors cursor-pointer lg:px-3',
					uiStore.layoutMode === 'split'
						? 'bg-card text-foreground shadow-xs'
						: 'text-muted-foreground hover:bg-foreground/[0.03] hover:text-foreground'
				)}
			>
				<Rows2 class="size-3.5" />
				<span class="hidden md:inline">{t('layoutSplit')}</span>
			</button>

			<div
				data-tour="nav-board"
				class={cn(
					'inline-flex h-7 items-center rounded-full transition-colors',
					uiStore.layoutMode === 'lists'
						? 'bg-card text-foreground shadow-xs'
						: 'text-muted-foreground has-[[data-nav-main]:hover]:bg-foreground/[0.03] has-[[data-nav-main]:hover]:text-foreground'
				)}
			>
				<button
					type="button"
					role="tab"
					data-nav-main
					aria-selected={uiStore.layoutMode === 'lists'}
					onclick={() => {
						plannerMenuOpen = false;
						if (uiStore.layoutMode === 'lists') {
							boardMenuOpen = !boardMenuOpen;
						} else {
							uiStore.setLayoutMode('lists');
							boardMenuOpen = false;
						}
					}}
					title={plannerStore.spaces.length > 0 ? `${t('layoutLists')} · ${activeSpaceLabel}` : t('layoutLists')}
					class="inline-flex h-7 items-center gap-1.5 rounded-l-full pl-2 pr-1 text-xs font-medium cursor-pointer lg:pl-2.5"
				>
					<Kanban class="size-3.5" />
					<span class="hidden max-w-[140px] truncate md:inline">
						{t('layoutLists')}{#if plannerStore.spaces.length > 0}<span class="hidden lg:inline"> · {activeSpaceLabel}</span>{/if}
					</span>
				</button>
				<button
					type="button"
					aria-label={t('spaceLabel')}
					aria-expanded={boardMenuOpen}
					onclick={(e) => {
						e.stopPropagation();
						plannerMenuOpen = false;
						boardMenuOpen = !boardMenuOpen;
					}}
					class={cn(
						'group/chev mr-0.5 inline-flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground cursor-pointer',
						boardMenuOpen && 'bg-foreground/[0.06] text-foreground'
					)}
				>
					<ChevronDown
						class={cn(
							'size-3 opacity-75 transition-opacity group-hover/chev:opacity-100',
							boardMenuOpen && 'opacity-100'
						)}
					/>
				</button>
			</div>
		</div>

		{#if plannerMenuOpen}
			<div
				role="menu"
				tabindex="-1"
				data-tour="planner-menu"
				class="absolute left-0 top-full z-40 mt-1.5 w-48 rounded-xl border bg-popover p-1 text-popover-foreground shadow-md"
			>
				<PlannerMenuContent onSelect={closeMenus} />
			</div>
		{/if}

		{#if boardMenuOpen}
			<div
				role="menu"
				tabindex="-1"
				data-tour="board-menu"
				class="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-md"
			>
				<SpaceMenuContent bind:this={spaceMenuRef} onClose={closeMenus} />
			</div>
		{/if}
	</div>

	<div class="flex shrink-0 items-center gap-1 justify-self-end sm:gap-1.5">
		{#if plannerStore.overdueCount > 0}
			<Button
				variant="ghost"
				size="sm"
				class={cn(
					'h-8 rounded-full border border-border/80 bg-card px-2 text-xs hover:bg-muted/60 sm:px-2.5',
					!showPlannerDatesMobile && 'hidden',
					showPlannerDatesDesktop ? 'sm:inline-flex' : 'sm:hidden'
				)}
				title={t('rolloverTitle')}
				onclick={() => void plannerStore.rolloverOverdue()}
			>
				<RotateCcw class="size-3" />
				<span>{plannerStore.overdueCount}</span>
				<span class="hidden lg:inline">{t('toToday')}</span>
			</Button>
		{/if}

		{#if showPlannerDatesMobile}
			{@render weekNavControls('inline-flex sm:hidden')}
		{/if}

		<div
			data-no-drag
			class="hidden h-8 items-center gap-1 rounded-full border border-border/80 bg-card px-1 sm:inline-flex"
		>
			<div data-tour="nav-search-ai" class="inline-flex items-center gap-1">
				<Button
					variant="ghost"
					size="icon"
					data-tour="nav-search"
					class="size-6 rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground"
					aria-label={t('search')}
					title={`${t('search')} (${modPrefix}K)`}
					onclick={() => uiStore.openSearch()}
				>
					<Search class="size-3.5" />
				</Button>

				<Button
					variant="ghost"
					size="icon"
					data-tour="nav-ai"
					class="size-6 rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground"
					aria-label={t('aiAssistant')}
					title={`${t('aiAssistant')} (${modPrefix}J)`}
					onclick={() => uiStore.toggleAi()}
				>
					<Sparkles class="size-3.5" />
				</Button>
			</div>

			<DropdownMenu.Root>
				<DropdownMenu.Trigger
					data-tour="nav-more"
					class="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground cursor-pointer"
					aria-label={t('moreOptions')}
					title={t('moreOptions')}
				>
					<Ellipsis class="size-3.5" />
				</DropdownMenu.Trigger>
				<MoreOptionsMenuContent side="bottom" sideOffset={8} />
			</DropdownMenu.Root>
		</div>
	</div>
</header>
