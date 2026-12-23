<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import CalendarDays from 'lucide-svelte/icons/calendar-days';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import Columns3 from 'lucide-svelte/icons/columns-3';
	import Ellipsis from 'lucide-svelte/icons/ellipsis';
	import Kanban from 'lucide-svelte/icons/kanban';
	import Search from 'lucide-svelte/icons/search';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import { pushBackLayer } from '$lib/domain/back-navigation';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';
	import MoreOptionsMenuContent from './MoreOptionsMenuContent.svelte';
	import PlannerMenuContent from './PlannerMenuContent.svelte';
	import SpaceMenuContent from './SpaceMenuContent.svelte';

	let mobilePlannerMenuOpen = $state(false);
	let mobileBoardMenuOpen = $state(false);
	let mobileNavContainer = $state<HTMLElement | null>(null);
	let spaceMenuRef = $state<ReturnType<typeof SpaceMenuContent> | null>(null);
	let wasTourOpen = false;

	const activeSpaceLabel = $derived.by(() => {
		if (uiStore.activeSpaceId === null) return t('principalSpace');
		return (
			plannerStore.spaces.find((s) => s.id === uiStore.activeSpaceId)?.title ??
			t('principalSpace')
		);
	});

	function closeMenus() {
		mobilePlannerMenuOpen = false;
		mobileBoardMenuOpen = false;
	}

	$effect(() => {
		if (uiStore.tourOpen) {
			wasTourOpen = true;
			mobilePlannerMenuOpen = uiStore.tourOpenDropdown === 'planner';
			mobileBoardMenuOpen = uiStore.tourOpenDropdown === 'board';
		} else if (wasTourOpen) {
			wasTourOpen = false;
			mobilePlannerMenuOpen = false;
			mobileBoardMenuOpen = false;
		}
	});

	$effect(() => {
		if (uiStore.tourOpen || (!mobilePlannerMenuOpen && !mobileBoardMenuOpen)) return;
		return pushBackLayer('mobile-nav-menu', () => {
			if (spaceMenuRef?.cancelInline()) return;
			closeMenus();
		});
	});

	function handleWindowPointerDown(event: PointerEvent) {
		if (uiStore.tourOpen) return;
		const target = event.target as Node | null;
		if (
			(mobilePlannerMenuOpen || mobileBoardMenuOpen) &&
			!(mobileNavContainer?.contains(target) ?? false)
		) {
			closeMenus();
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || (!mobilePlannerMenuOpen && !mobileBoardMenuOpen)) return;
		if (spaceMenuRef?.cancelInline()) return;
		closeMenus();
	}
</script>

<svelte:window onpointerdown={handleWindowPointerDown} onkeydown={handleWindowKeydown} />

<nav
	aria-label={t('viewModeLabel')}
	class="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4 print:hidden sm:hidden"
>
	<div
		bind:this={mobileNavContainer}
		data-tour="mobile-nav"
		class="pointer-events-auto relative inline-flex h-11 items-center gap-0.5 rounded-full border border-border/80 bg-card/90 p-1 shadow-lg backdrop-blur-md"
	>
		{#if uiStore.mobileTab === 'week'}
			<div
				data-tour="nav-planner"
				class="inline-flex h-9 items-center rounded-full bg-primary text-primary-foreground transition-colors"
			>
				<button
					type="button"
					onclick={() => {
						mobileBoardMenuOpen = false;
						mobilePlannerMenuOpen = !mobilePlannerMenuOpen;
					}}
					class="inline-flex h-9 items-center gap-1.5 rounded-l-full pl-3.5 pr-1 text-xs font-medium whitespace-nowrap cursor-pointer"
				>
					{#if uiStore.weekViewMode === 'blocks'}
						<Columns3 class="size-3.5" />
					{:else}
						<CalendarDays class="size-3.5" />
					{/if}
					<span>{t('layoutWeek')}</span>
				</button>
				<button
					type="button"
					aria-label={t('plannerView')}
					aria-expanded={mobilePlannerMenuOpen}
					onclick={(e) => {
						e.stopPropagation();
						mobileBoardMenuOpen = false;
						mobilePlannerMenuOpen = !mobilePlannerMenuOpen;
					}}
					class="inline-flex h-9 items-center justify-center rounded-r-full pl-0.5 pr-2.5 text-primary-foreground/80 hover:text-primary-foreground cursor-pointer"
				>
					<ChevronDown
						class={cn(
							'size-3.5 opacity-80 transition-transform duration-150',
							mobilePlannerMenuOpen && 'rotate-180',
						)}
					/>
				</button>
			</div>

			<button
				type="button"
				data-tour="nav-board"
				aria-label={t('layoutLists')}
				title={plannerStore.spaces.length > 0 ? `${t('layoutLists')} · ${activeSpaceLabel}` : t('layoutLists')}
				onclick={() => {
					closeMenus();
					uiStore.setMobileTab('lists');
				}}
				class="inline-flex size-9 touch-manipulation items-center justify-center rounded-full text-muted-foreground transition-all duration-150 hover:bg-muted/60 hover:text-foreground active:scale-90 active:bg-accent active:text-accent-foreground cursor-pointer"
			>
				<Kanban class="size-4" />
			</button>
		{:else}
			<button
				type="button"
				data-tour="nav-planner"
				aria-label={t('layoutWeek')}
				title={t('layoutWeek')}
				onclick={() => {
					closeMenus();
					uiStore.setMobileTab('week');
				}}
				class="inline-flex size-9 touch-manipulation items-center justify-center rounded-full text-muted-foreground transition-all duration-150 hover:bg-muted/60 hover:text-foreground active:scale-90 active:bg-accent active:text-accent-foreground cursor-pointer"
			>
				{#if uiStore.weekViewMode === 'blocks'}
					<Columns3 class="size-4" />
				{:else}
					<CalendarDays class="size-4" />
				{/if}
			</button>

			<div
				data-tour="nav-board"
				class="inline-flex h-9 items-center rounded-full bg-primary text-primary-foreground transition-colors"
			>
				<button
					type="button"
					onclick={() => {
						mobilePlannerMenuOpen = false;
						mobileBoardMenuOpen = !mobileBoardMenuOpen;
					}}
					class="inline-flex h-9 items-center gap-1.5 rounded-l-full pl-3.5 pr-1 text-xs font-medium whitespace-nowrap cursor-pointer"
				>
					<Kanban class="size-3.5 shrink-0" />
					<span>{t('layoutLists')}</span>
				</button>
				<button
					type="button"
					aria-label={t('spaceLabel')}
					aria-expanded={mobileBoardMenuOpen}
					onclick={(e) => {
						e.stopPropagation();
						mobilePlannerMenuOpen = false;
						mobileBoardMenuOpen = !mobileBoardMenuOpen;
					}}
					class="inline-flex h-9 items-center justify-center rounded-r-full pl-0.5 pr-2.5 text-primary-foreground/80 hover:text-primary-foreground cursor-pointer"
				>
					<ChevronDown
						class={cn(
							'size-3.5 opacity-80 transition-transform duration-150',
							mobileBoardMenuOpen && 'rotate-180',
						)}
					/>
				</button>
			</div>
		{/if}

		<div class="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true"></div>

		<div data-tour="nav-search-ai" class="inline-flex items-center gap-0.5">
			<button
				type="button"
				data-tour="nav-search"
				aria-label={t('search')}
				title={t('search')}
				onclick={() => {
					closeMenus();
					uiStore.openSearch();
				}}
				class="inline-flex size-9 touch-manipulation items-center justify-center rounded-full text-muted-foreground transition-all duration-150 hover:bg-muted/60 hover:text-foreground active:scale-90 active:bg-accent active:text-accent-foreground cursor-pointer"
			>
				<Search class="size-4" />
			</button>

			<button
				type="button"
				data-tour="nav-ai"
				aria-label={t('aiAssistant')}
				title={t('aiAssistant')}
				onclick={() => {
					closeMenus();
					uiStore.toggleAi();
				}}
				class="inline-flex size-9 touch-manipulation items-center justify-center rounded-full text-muted-foreground transition-all duration-150 hover:bg-muted/60 hover:text-foreground active:scale-90 active:bg-accent active:text-accent-foreground cursor-pointer"
			>
				<Sparkles class="size-4" />
			</button>
		</div>

		<DropdownMenu.Root>
			<DropdownMenu.Trigger
				data-tour="nav-more"
				onclick={closeMenus}
				aria-label={t('moreOptions')}
				title={t('moreOptions')}
				class="inline-flex size-9 touch-manipulation items-center justify-center rounded-full text-muted-foreground transition-all duration-150 hover:bg-muted/60 hover:text-foreground active:scale-90 active:bg-accent active:text-accent-foreground cursor-pointer"
			>
				<Ellipsis class="size-4" />
			</DropdownMenu.Trigger>
			<MoreOptionsMenuContent side="top" sideOffset={10} />
		</DropdownMenu.Root>

		{#if mobilePlannerMenuOpen}
			<div
				role="menu"
				tabindex="-1"
				data-tour="planner-menu"
				class="absolute bottom-full left-0 z-40 mb-2 w-48 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
			>
				<PlannerMenuContent switchToMobileWeek={true} onSelect={closeMenus} />
			</div>
		{/if}

		{#if mobileBoardMenuOpen}
			<div
				role="menu"
				tabindex="-1"
				data-tour="board-menu"
				class="absolute bottom-full left-0 z-40 mb-2 w-64 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg"
			>
				<SpaceMenuContent bind:this={spaceMenuRef} onClose={closeMenus} />
			</div>
		{/if}
	</div>
</nav>
