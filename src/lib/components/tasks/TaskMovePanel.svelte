<script lang="ts">
	import Check from 'lucide-svelte/icons/check';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Kanban from 'lucide-svelte/icons/kanban';
	import List from 'lucide-svelte/icons/list';
	import {
		Select,
		SelectContent,
		SelectItem,
		SelectTrigger
	} from '$lib/components/ui/select';
	import {
		addDays,
		formatMonthYear,
		getMonthCalendarGrid,
		getWeekdayHeaders,
		parseDateKey,
		todayDateKey
	} from '$lib/domain/dates';
	import type { Task } from '$lib/domain/types';
	import { i18n, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { DEFAULT_SPACE_VALUE, uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	interface Props {
		task: Task;
		onClosePanel: () => void;
	}

	let { task, onClosePanel }: Props = $props();

	let activeTab = $state<'date' | 'list'>('date');
	let selectedSpaceValue = $state<string>(DEFAULT_SPACE_VALUE);
	let viewYear = $state(new Date().getFullYear());
	let viewMonth = $state(new Date().getMonth());
	let lastInitializedTaskId = $state<string | null>(null);

	$effect(() => {
		if (task.id !== lastInitializedTaskId) {
			lastInitializedTaskId = task.id;
			activeTab = task.listId && task.kind !== 'event' ? 'list' : 'date';
			const refDate = task.scheduledDate ? parseDateKey(task.scheduledDate) : new Date();
			viewYear = refDate.getFullYear();
			viewMonth = refDate.getMonth();
			if (task.listId) {
				const currentList = plannerStore.allLists.find((l) => l.id === task.listId);
				selectedSpaceValue = currentList?.spaceId ?? DEFAULT_SPACE_VALUE;
			} else {
				selectedSpaceValue = uiStore.activeSpaceId ?? DEFAULT_SPACE_VALUE;
			}
		}
	});

	const todayKey = $derived(todayDateKey());
	const tomorrowKey = $derived(addDays(todayKey, 1));

	const weekdayHeaders = $derived(getWeekdayHeaders(uiStore.weekStartsOn, i18n.locale));
	const cells = $derived(getMonthCalendarGrid(viewYear, viewMonth, uiStore.weekStartsOn));
	const monthLabel = $derived(formatMonthYear(viewYear, viewMonth, i18n.locale));

	const hasMultipleSpaces = $derived(plannerStore.spaces.length > 0);
	const targetSpaceId = $derived(
		hasMultipleSpaces && selectedSpaceValue !== DEFAULT_SPACE_VALUE ? selectedSpaceValue : null
	);
	const selectedSpaceLabel = $derived(
		targetSpaceId === null
			? t('principalSpace')
			: (plannerStore.spaces.find((s) => s.id === targetSpaceId)?.title ?? t('principalSpace'))
	);
	const listsForSelectedSpace = $derived(
		plannerStore.allLists.filter((l) => (l.spaceId ?? null) === targetSpaceId)
	);

	function shiftMonth(delta: number) {
		const d = new Date(viewYear, viewMonth + delta, 1, 12, 0, 0, 0);
		viewYear = d.getFullYear();
		viewMonth = d.getMonth();
	}

	async function handleMoveToDate(dateKey: string) {
		if (!dateKey) return;
		onClosePanel();
		await plannerStore.moveTaskToDay(task.id, dateKey);
	}

	async function handleMoveToList(listId: string) {
		if (!listId || listId === task.listId) return;
		onClosePanel();
		await plannerStore.moveTaskToList(task.id, listId);
	}
</script>

<div class="space-y-3">
	{#if task.kind !== 'event'}
		<div class="grid grid-cols-2 rounded-lg border bg-muted/40 p-0.5">
			<button
				type="button"
				onclick={() => (activeTab = 'date')}
				class={cn(
					'rounded-md py-1 text-center text-xs font-medium transition-colors cursor-pointer',
					activeTab === 'date'
						? 'bg-background text-foreground shadow-xs'
						: 'text-muted-foreground hover:text-foreground'
				)}
			>
				{t('moveTabDate')}
			</button>
			<button
				type="button"
				onclick={() => (activeTab = 'list')}
				class={cn(
					'rounded-md py-1 text-center text-xs font-medium transition-colors cursor-pointer',
					activeTab === 'list'
						? 'bg-background text-foreground shadow-xs'
						: 'text-muted-foreground hover:text-foreground'
				)}
			>
				{t('moveTabList')}
			</button>
		</div>
	{/if}

	{#if activeTab === 'date' || task.kind === 'event'}
		<div class="grid grid-cols-2 gap-1.5">
			{#each [
				{ label: t('today'), dateKey: todayKey },
				{ label: t('tomorrow'), dateKey: tomorrowKey }
			] as preset (preset.dateKey)}
				<button
					type="button"
					onclick={() => void handleMoveToDate(preset.dateKey)}
					class={cn(
						'flex h-9 sm:h-8 items-center justify-center rounded-lg border text-xs font-medium transition-colors cursor-pointer',
						task.scheduledDate === preset.dateKey
							? 'border-transparent bg-secondary text-foreground shadow-xs'
							: 'border-border/60 bg-background text-foreground/80 hover:bg-accent hover:text-foreground'
					)}
				>
					{preset.label}
				</button>
			{/each}
		</div>

		<div>
			<div class="mb-2 flex items-center justify-between">
				<button
					type="button"
					aria-label={t('prevMonth')}
					onclick={() => shiftMonth(-1)}
					class="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
				>
					<ChevronLeft class="size-3.5" />
				</button>
				<span class="text-xs font-semibold capitalize">{monthLabel}</span>
				<button
					type="button"
					aria-label={t('nextMonth')}
					onclick={() => shiftMonth(1)}
					class="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
				>
					<ChevronRight class="size-3.5" />
				</button>
			</div>

			<div class="mb-1 grid grid-cols-7 gap-0.5 text-center">
				{#each weekdayHeaders as header, idx (idx)}
					<span class="text-[11px] font-medium text-muted-foreground">{header}</span>
				{/each}
			</div>

			<div class="grid grid-cols-7 gap-0.5">
				{#each cells as cell (cell.dateKey)}
					{@const isSelected = task.scheduledDate === cell.dateKey}
					<button
						type="button"
						onclick={() => void handleMoveToDate(cell.dateKey)}
						class={cn(
							'mx-auto flex size-9 sm:size-7 items-center justify-center rounded-full text-xs transition-colors cursor-pointer',
							!cell.inCurrentMonth && 'text-muted-foreground/45',
							cell.isToday && !isSelected && 'border border-foreground/35 font-semibold text-foreground',
							isSelected ? 'bg-primary font-semibold text-primary-foreground' : 'hover:bg-accent'
						)}
					>
						{cell.dayNumber}
					</button>
				{/each}
			</div>
		</div>
	{:else}
		<div class="space-y-2">
			{#if hasMultipleSpaces}
				<Select
					type="single"
					value={selectedSpaceValue}
					onValueChange={(val) => {
						if (val) selectedSpaceValue = val;
					}}
				>
					<SelectTrigger class="w-full rounded-lg">
						<span class="flex min-w-0 items-center gap-2">
							<Kanban class="size-3.5 shrink-0 text-muted-foreground" />
							<span class="truncate">{selectedSpaceLabel}</span>
						</span>
					</SelectTrigger>
					<SelectContent class="z-[70] max-h-52 overflow-y-auto">
						<SelectItem value={DEFAULT_SPACE_VALUE}>{t('principalSpace')}</SelectItem>
						{#each plannerStore.spaces as space (space.id)}
							<SelectItem value={space.id}>{space.title}</SelectItem>
						{/each}
					</SelectContent>
				</Select>
			{/if}

			{#if listsForSelectedSpace.length === 0}
				<p class="py-4 text-center text-xs text-muted-foreground">{t('noListsInSpace')}</p>
			{:else}
				<div class="max-h-52 space-y-0.5 overflow-y-auto">
					{#each listsForSelectedSpace as list (list.id)}
						{@const isCurrent = task.listId === list.id}
						<button
							type="button"
							disabled={isCurrent}
							onclick={() => void handleMoveToList(list.id)}
							class={cn(
								'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2.5 sm:py-1.5 text-left text-xs font-medium transition-colors',
								isCurrent
									? 'bg-secondary text-foreground cursor-default'
									: 'text-foreground/85 hover:bg-accent hover:text-foreground cursor-pointer'
							)}
						>
							<span class="flex min-w-0 items-center gap-2">
								<List class="size-3.5 shrink-0 text-muted-foreground" />
								<span class="truncate">{list.title}</span>
							</span>
							{#if isCurrent}
								<Check class="size-3.5 shrink-0 text-foreground" />
							{/if}
						</button>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>
