<script lang="ts">
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import { Button } from '$lib/components/ui/button';
	import { pushBackLayer } from '$lib/domain/back-navigation';
	import {
		formatMonthYear,
		getMonthCalendarGrid,
		getWeekdayHeaders,
		parseDateKey
	} from '$lib/domain/dates';
	import { i18n, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	let open = $state(false);
	let viewYear = $state(new Date().getFullYear());
	let viewMonth = $state(new Date().getMonth());
	let scheduledDates = $state<Set<string>>(new Set());
	let containerEl = $state<HTMLElement | null>(null);

	const weekdayHeaders = $derived(getWeekdayHeaders(uiStore.weekStartsOn, i18n.locale));
	const cells = $derived(getMonthCalendarGrid(viewYear, viewMonth, uiStore.weekStartsOn));
	const monthLabel = $derived(formatMonthYear(viewYear, viewMonth, i18n.locale));
	const mobileMonthLabel = $derived.by(() => {
		const refKey = plannerStore.weekDays[0]?.dateKey ?? plannerStore.anchorDate;
		const d = parseDateKey(refKey);
		const monthShort = plannerStore.weekDays[0]?.monthShort ?? '';
		return monthShort ? `${monthShort} ${d.getFullYear()}` : String(d.getFullYear());
	});
	const activeWeekDateSet = $derived(new Set(plannerStore.weekDays.map((d) => d.dateKey)));
	const weekRows = $derived.by(() => {
		const rows = [];
		for (let i = 0; i < cells.length; i += 7) {
			rows.push(cells.slice(i, i + 7));
		}
		return rows;
	});

	async function loadDotsForGrid() {
		if (cells.length === 0) return;
		scheduledDates = await plannerStore.getScheduledDatesInRange(
			cells[0].dateKey,
			cells[cells.length - 1].dateKey
		);
	}

	function togglePopover() {
		open = !open;
		if (open) {
			const anchor = parseDateKey(plannerStore.anchorDate);
			viewYear = anchor.getFullYear();
			viewMonth = anchor.getMonth();
			void loadDotsForGrid();
		}
	}

	function shiftMonth(delta: number) {
		const d = new Date(viewYear, viewMonth + delta, 1, 12, 0, 0, 0);
		viewYear = d.getFullYear();
		viewMonth = d.getMonth();
		void loadDotsForGrid();
	}

	async function selectDate(dateKey: string) {
		open = false;
		await plannerStore.goToDate(dateKey);
	}

	function handleWindowPointerDown(event: PointerEvent) {
		if (!open || !containerEl) return;
		if (!containerEl.contains(event.target as Node | null)) {
			open = false;
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && open) {
			open = false;
		}
	}

	$effect(() => {
		if (!open) return;
		return pushBackLayer('week-date-picker', () => {
			open = false;
		});
	});
</script>

<svelte:window onpointerdown={handleWindowPointerDown} onkeydown={handleWindowKeydown} />

<div bind:this={containerEl} class="relative">
	<Button
		variant="ghost"
		size="sm"
		class="h-8 gap-1 rounded-full border-0 bg-transparent px-0 text-[17px] font-semibold text-foreground hover:bg-muted/60 sm:h-8 sm:gap-1.5 sm:border sm:border-border/80 sm:bg-card sm:px-3 sm:text-xs sm:font-medium sm:text-foreground/90"
		title={t('jumpToDate')}
		aria-label={t('jumpToDate')}
		aria-expanded={open}
		onclick={togglePopover}
	>
		<span class="capitalize sm:hidden">{mobileMonthLabel}</span>
		<span class="hidden tabular-nums sm:inline">{plannerStore.weekRangeLabel}</span>
		<ChevronDown class="size-3.5 opacity-60" />
	</Button>

	{#if open}
		<div
			role="dialog"
			aria-label={t('selectDate')}
			class="absolute left-0 top-full z-40 mt-1.5 w-72 rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg"
		>
			<div class="mb-2.5 flex items-center justify-between">
				<Button
					variant="ghost"
					size="icon"
					class="size-7"
					aria-label={t('prevMonth')}
					onclick={() => shiftMonth(-1)}
				>
					<ChevronLeft class="size-4" />
				</Button>
				<span class="text-xs font-semibold capitalize">{monthLabel}</span>
				<Button
					variant="ghost"
					size="icon"
					class="size-7"
					aria-label={t('nextMonth')}
					onclick={() => shiftMonth(1)}
				>
					<ChevronRight class="size-4" />
				</Button>
			</div>

			<div class="mb-1 grid grid-cols-7 text-center text-[10px] font-medium text-muted-foreground">
				{#each weekdayHeaders as label (label)}
					<div class="py-1">{label}</div>
				{/each}
			</div>

			<div class="space-y-0.5 text-center">
				{#each weekRows as row (row[0]?.dateKey)}
					{@const rowHasActive = row.some((c) => activeWeekDateSet.has(c.dateKey))}
					{@const rowAllActive = row.every((c) => activeWeekDateSet.has(c.dateKey))}
					<div
						class={cn(
							'grid grid-cols-7 rounded-full transition-colors',
							rowAllActive && 'bg-accent/75',
							!rowHasActive && 'hover:bg-accent/45'
						)}
					>
						{#each row as cell, col (cell.dateKey)}
							{@const inActiveWeek = activeWeekDateSet.has(cell.dateKey)}
							{@const prevActive = col > 0 && activeWeekDateSet.has(row[col - 1].dateKey)}
							{@const nextActive =
								col < row.length - 1 && activeWeekDateSet.has(row[col + 1].dateKey)}
							{@const hasTasks = scheduledDates.has(cell.dateKey)}
							<button
								type="button"
								onclick={() => void selectDate(cell.dateKey)}
								class={cn(
									'group relative flex h-8 items-center justify-center text-xs transition-colors cursor-pointer focus-visible:outline-none',
									!cell.inCurrentMonth && 'text-muted-foreground/45',
									inActiveWeek && !cell.isToday && 'font-medium',
									!rowAllActive && inActiveWeek && 'bg-accent/75',
									!rowAllActive && inActiveWeek && !prevActive && 'rounded-l-full',
									!rowAllActive && inActiveWeek && !nextActive && 'rounded-r-full'
								)}
							>
								<span
									class={cn(
										'flex size-7 flex-col items-center justify-center rounded-full transition-colors group-focus-visible:ring-1 group-focus-visible:ring-foreground/35',
										cell.isToday
											? 'bg-primary font-semibold text-primary-foreground group-hover:bg-primary/90'
											: inActiveWeek
												? 'group-hover:bg-foreground/[0.05]'
												: rowHasActive
													? 'group-hover:bg-accent/70'
													: 'group-hover:bg-foreground/[0.04]'
									)}
								>
									<span class="leading-none">{cell.dayNumber}</span>
									<span
										class={cn(
											'mt-0.5 size-1 rounded-full',
											hasTasks
												? cell.isToday
													? 'bg-primary-foreground'
													: 'bg-primary'
												: 'bg-transparent'
										)}
									></span>
								</span>
							</button>
						{/each}
					</div>
				{/each}
			</div>

			<div class="mt-2.5 flex justify-end border-t pt-2">
				<Button
					variant="ghost"
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => {
						open = false;
						void plannerStore.goToToday();
					}}
				>
					{t('today')}
				</Button>
			</div>
		</div>
	{/if}
</div>
