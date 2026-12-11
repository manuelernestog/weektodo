<script lang="ts">
	import Calendar from 'lucide-svelte/icons/calendar';
	import Check from 'lucide-svelte/icons/check';
	import CornerDownRight from 'lucide-svelte/icons/corner-down-right';
	import ListChecks from 'lucide-svelte/icons/list-checks';
	import Repeat from 'lucide-svelte/icons/repeat';
	import Search from 'lucide-svelte/icons/search';
	import X from 'lucide-svelte/icons/x';
	import type { SearchResults, SearchTaskMatch } from '$lib/db';
	import { pushBackLayer } from '$lib/domain/back-navigation';
	import { formatMinutes, todayDateKey } from '$lib/domain/dates';
	import { formatRecurrenceSummary } from '$lib/domain/recurrence';
	import type { RecurrenceRule, TaskList } from '$lib/domain/types';
	import { i18n, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	type FilterMode = 'all' | 'pending' | 'completed';
	type FlatItem =
		| { kind: 'task'; key: string; match: SearchTaskMatch }
		| { kind: 'rule'; key: string; rule: RecurrenceRule }
		| { kind: 'list'; key: string; list: TaskList };

	let query = $state('');
	let filter = $state<FilterMode>('all');
	let results = $state<SearchResults>({ tasks: [], recurrenceRules: [], lists: [] });
	let isSearching = $state(false);
	let activeIndex = $state(0);
	let inputEl = $state<HTMLInputElement | null>(null);
	let requestSeq = 0;

	const filteredTasks = $derived.by(() => {
		if (filter === 'pending') return results.tasks.filter((m) => !m.task.completed);
		if (filter === 'completed') return results.tasks.filter((m) => m.task.completed);
		return results.tasks;
	});

	const visibleRules = $derived(filter === 'completed' ? [] : results.recurrenceRules);
	const visibleLists = $derived(filter === 'completed' ? [] : results.lists);

	const flatItems = $derived.by<FlatItem[]>(() => {
		const out: FlatItem[] = [];
		for (const match of filteredTasks) {
			out.push({ kind: 'task', key: `task:${match.task.id}`, match });
		}
		for (const rule of visibleRules) {
			out.push({ kind: 'rule', key: `rule:${rule.id}`, rule });
		}
		for (const list of visibleLists) {
			out.push({ kind: 'list', key: `list:${list.id}`, list });
		}
		return out;
	});

	const hasQuery = $derived(query.trim().length > 0);
	const hasAnyResult = $derived(flatItems.length > 0);

	$effect(() => {
		if (!uiStore.searchOpen) {
			query = '';
			filter = 'all';
			results = { tasks: [], recurrenceRules: [], lists: [] };
			isSearching = false;
			activeIndex = 0;
			return;
		}
		queueMicrotask(() => {
			inputEl?.focus();
			inputEl?.select();
		});
	});

	$effect(() => {
		if (!uiStore.searchOpen) return;
		const currentQuery = query.trim();
		if (!currentQuery) {
			requestSeq++;
			results = { tasks: [], recurrenceRules: [], lists: [] };
			isSearching = false;
			activeIndex = 0;
			return;
		}

		const seq = ++requestSeq;
		isSearching = true;
		const timer = setTimeout(() => {
			void plannerStore
				.search(currentQuery)
				.then((res) => {
					if (seq !== requestSeq) return;
					results = res;
					activeIndex = 0;
				})
				.finally(() => {
					if (seq === requestSeq) {
						isSearching = false;
					}
				});
		}, 120);

		return () => clearTimeout(timer);
	});

	$effect(() => {
		if (activeIndex >= flatItems.length) {
			activeIndex = Math.max(0, flatItems.length - 1);
		}
	});

	function formatTaskLocation(match: SearchTaskMatch): string {
		const root = match.parentTask ?? match.task;
		const today = todayDateKey();
		if (root.scheduledDate) {
			const datePart = root.scheduledDate === today ? t('today') : root.scheduledDate;
			if (root.startMinute !== null) {
				return `${datePart} · ${formatMinutes(root.startMinute, uiStore.timeFormat)}`;
			}
			return datePart;
		}
		if (root.listId) {
			const listTitle = plannerStore.getListTitleById(root.listId);
			return listTitle ?? t('layoutLists');
		}
		return t('noDate');
	}

	async function selectItem(item: FlatItem) {
		uiStore.closeSearch();
		if (item.kind === 'task') {
			await plannerStore.openSearchTaskResult(item.match);
		} else if (item.kind === 'rule') {
			await plannerStore.openSearchRuleResult(item.rule);
		} else {
			await plannerStore.openSearchListResult(item.list);
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (!uiStore.searchOpen) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			uiStore.closeSearch();
		}
	}

	$effect(() => {
		if (!uiStore.searchOpen) return;
		return pushBackLayer('search-dialog', () => uiStore.closeSearch());
	});

	function handleInputKeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			if (flatItems.length > 0) {
				activeIndex = (activeIndex + 1) % flatItems.length;
			}
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			if (flatItems.length > 0) {
				activeIndex = (activeIndex - 1 + flatItems.length) % flatItems.length;
			}
		} else if (event.key === 'Enter' && flatItems.length > 0) {
			event.preventDefault();
			const selected = flatItems[activeIndex] ?? flatItems[0];
			if (selected) {
				void selectItem(selected);
			}
		}
	}

	function indexForKey(key: string): number {
		return flatItems.findIndex((item) => item.key === key);
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if uiStore.searchOpen}
	<div class="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[10vh] sm:pt-[14vh]">
		<button
			type="button"
			aria-label={t('close')}
			onclick={() => uiStore.closeSearch()}
			class="fixed inset-0 bg-black/45 sm:bg-black/35 sm:backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={t('search')}
			class="relative z-10 flex max-h-[72dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border bg-background shadow-2xl"
		>
			<div class="flex items-center gap-2 border-b px-3.5 py-2.5">
				<Search class="size-4 shrink-0 text-muted-foreground" />
				<input
					bind:this={inputEl}
					type="text"
					bind:value={query}
					placeholder={t('searchPlaceholder')}
					onkeydown={handleInputKeydown}
					class="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
				/>
				{#if hasQuery}
					<button
						type="button"
						aria-label={t('close')}
						onclick={() => {
							query = '';
							inputEl?.focus();
						}}
						class="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
					>
						<X class="size-3.5" />
					</button>
				{/if}
			</div>

			<div class="flex items-center justify-between gap-2 border-b bg-muted/20 px-3.5 py-1.5">
				<div class="inline-flex rounded-md border bg-background p-0.5">
					<button
						type="button"
						onclick={() => (filter = 'all')}
						class={cn(
							'rounded px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
							filter === 'all'
								? 'bg-secondary text-foreground'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						{t('searchFilterAll')}
					</button>
					<button
						type="button"
						onclick={() => (filter = 'pending')}
						class={cn(
							'rounded px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
							filter === 'pending'
								? 'bg-secondary text-foreground'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						{t('searchFilterPending')}
					</button>
					<button
						type="button"
						onclick={() => (filter = 'completed')}
						class={cn(
							'rounded px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
							filter === 'completed'
								? 'bg-secondary text-foreground'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						{t('searchFilterCompleted')}
					</button>
				</div>
				<span class="hidden text-[10px] text-muted-foreground sm:inline">↑↓ · ↵ · Esc</span>
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto p-1.5">
				{#if !hasQuery}
					<p class="px-3 py-8 text-center text-xs text-muted-foreground">
						{t('searchEmptyHint')}
					</p>
				{:else if !hasAnyResult && !isSearching}
					<p class="px-3 py-8 text-center text-xs text-muted-foreground">
						{t('searchNoResults')}
					</p>
				{:else}
					{#if filteredTasks.length > 0}
						<div class="mb-1">
							<p class="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
								{t('searchSectionTasks')}
							</p>
							{#each filteredTasks as match (match.task.id)}
								{@const itemIdx = indexForKey(`task:${match.task.id}`)}
								<button
									type="button"
									onmouseenter={() => (activeIndex = itemIdx)}
									onclick={() =>
										void selectItem({ kind: 'task', key: `task:${match.task.id}`, match })}
									class={cn(
										'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
										activeIndex === itemIdx ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
									)}
								>
									<div class="flex min-w-0 flex-1 items-start gap-2">
										<span
											class={cn(
												'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border',
												match.task.completed
													? 'border-primary bg-primary text-primary-foreground'
													: 'border-muted-foreground/40'
											)}
										>
											{#if match.task.completed}
												<Check class="size-2.5" />
											{/if}
										</span>
										<div class="min-w-0 flex-1">
											<div class="flex items-center gap-1.5">
												{#if match.task.color}
													<span
														class="size-2 shrink-0 rounded-full"
														style={`background-color: ${match.task.color};`}
													></span>
												{/if}
												<span
													class={cn(
														'truncate font-medium',
														match.task.completed && 'text-muted-foreground line-through'
													)}
												>
													{match.task.title}
												</span>
											</div>
											{#if match.parentTask}
												<p class="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground">
													<CornerDownRight class="size-3 shrink-0" />
													<span class="truncate">{match.parentTask.title}</span>
												</p>
											{:else if match.task.notes}
												<p class="mt-0.5 truncate text-[11px] text-muted-foreground">
													{match.task.notes}
												</p>
											{/if}
										</div>
									</div>
									<span class="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
										{#if (match.parentTask ?? match.task).scheduledDate}
											<Calendar class="size-3" />
										{:else}
											<ListChecks class="size-3" />
										{/if}
										{formatTaskLocation(match)}
									</span>
								</button>
							{/each}
						</div>
					{/if}

					{#if visibleRules.length > 0}
						<div class="mb-1">
							<p class="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
								{t('searchSectionRecurring')}
							</p>
							{#each visibleRules as rule (rule.id)}
								{@const itemIdx = indexForKey(`rule:${rule.id}`)}
								<button
									type="button"
									onmouseenter={() => (activeIndex = itemIdx)}
									onclick={() =>
										void selectItem({ kind: 'rule', key: `rule:${rule.id}`, rule })}
									class={cn(
										'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
										activeIndex === itemIdx ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
									)}
								>
									<div class="flex min-w-0 flex-1 items-center gap-2">
										<Repeat class="size-3.5 shrink-0 text-muted-foreground" />
										{#if rule.color}
											<span
												class="size-2 shrink-0 rounded-full"
												style={`background-color: ${rule.color};`}
											></span>
										{/if}
										<span class="truncate font-medium">{rule.title}</span>
									</div>
									<span class="shrink-0 text-[11px] text-muted-foreground">
										{formatRecurrenceSummary(rule.rrule, i18n.locale)}
									</span>
								</button>
							{/each}
						</div>
					{/if}

					{#if visibleLists.length > 0}
						<div>
							<p class="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
								{t('searchSectionLists')}
							</p>
							{#each visibleLists as list (list.id)}
								{@const itemIdx = indexForKey(`list:${list.id}`)}
								<button
									type="button"
									onmouseenter={() => (activeIndex = itemIdx)}
									onclick={() =>
										void selectItem({ kind: 'list', key: `list:${list.id}`, list })}
									class={cn(
										'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
										activeIndex === itemIdx ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
									)}
								>
									<div class="flex min-w-0 flex-1 items-center gap-2">
										<ListChecks class="size-3.5 shrink-0 text-muted-foreground" />
										{#if list.color}
											<span
												class="size-2 shrink-0 rounded-full"
												style={`background-color: ${list.color};`}
											></span>
										{/if}
										<span class="truncate font-medium">{list.title}</span>
									</div>
									<span class="shrink-0 text-[11px] text-muted-foreground">
										{list.spaceId
											? (plannerStore.getSpaceTitleById(list.spaceId) ?? t('principalSpace'))
											: t('principalSpace')}
									</span>
								</button>
							{/each}
						</div>
					{/if}
				{/if}
			</div>
		</div>
	</div>
{/if}
