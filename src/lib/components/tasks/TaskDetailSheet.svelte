<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Bell from 'lucide-svelte/icons/bell';
	import Calendar from 'lucide-svelte/icons/calendar';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import Clock from 'lucide-svelte/icons/clock';
	import Link2 from 'lucide-svelte/icons/link-2';
	import ListChecks from 'lucide-svelte/icons/list-checks';
	import Repeat from 'lucide-svelte/icons/repeat';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { formatMinutes, formatMinutes24Input, formatTimeRange } from '$lib/domain/dates';
	import { formatRecurrenceSummary } from '$lib/domain/recurrence';
	import { i18n, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';
	import TaskInspectorPanels, { type TaskInspectorPanel } from './TaskInspectorPanels.svelte';
	import TaskLinkedSection from './TaskLinkedSection.svelte';
	import TaskSubtasksSection from './TaskSubtasksSection.svelte';

	const task = $derived(
		uiStore.selectedTaskId ? plannerStore.getTaskByIdFromCache(uiStore.selectedTaskId) : null
	);
	const subtasks = $derived(
		task && task.parentId === null ? plannerStore.getSubtasksFromCache(task.id) : []
	);
	const isRoot = $derived(task !== null && task.parentId === null);
	const hasLink = $derived(
		Boolean(isRoot && task && (task.linkedListId || task.linkedSpaceId))
	);
	const showSubtasksSection = $derived(isRoot && (!hasLink || subtasks.length > 0));
	const activeRule = $derived(task ? plannerStore.getRecurrenceRuleForTask(task) : null);

	const containerLabel = $derived.by(() => {
		if (!task) return '';
		if (task.scheduledDate) return task.scheduledDate;
		if (task.listId) return plannerStore.getListTitleById(task.listId) ?? t('layoutLists');
		return t('noDate');
	});

	const reminderTimeLabel = $derived.by(() => {
		if (!task || task.reminderAt === null) return '';
		const d = new Date(task.reminderAt);
		return formatMinutes(d.getHours() * 60 + d.getMinutes(), uiStore.timeFormat);
	});

	let draftTitle = $state('');
	let draftNotes = $state('');
	let draftDate = $state('');
	let draftStartTime = $state('');
	let subtasksSection = $state<ReturnType<typeof TaskSubtasksSection> | null>(null);
	let activePanel = $state<TaskInspectorPanel | null>(null);
	let editScope = $state<'single' | 'future' | 'all'>('single');
	let lastOpenedRuleId = $state<string | null>(null);
	let lastOffscreenAttemptId = $state<string | null>(null);

	$effect(() => {
		const selectedId = uiStore.selectedTaskId;
		if (!selectedId) {
			lastOffscreenAttemptId = null;
			return;
		}
		if (!task && lastOffscreenAttemptId !== selectedId) {
			lastOffscreenAttemptId = selectedId;
			void plannerStore.refreshOffscreenSelectedTask();
		}
	});

	$effect(() => {
		if (!task) {
			activePanel = null;
			editScope = 'single';
			lastOpenedRuleId = null;
			return;
		}
		if (task.recurrenceId !== lastOpenedRuleId) {
			editScope = 'single';
			lastOpenedRuleId = task.recurrenceId;
		}
		draftTitle = task.title;
		draftNotes = task.notes ?? '';
		draftDate = task.scheduledDate ?? '';
		draftStartTime = task.startMinute !== null ? formatMinutes24Input(task.startMinute) : '';
		if (uiStore.taskDetailFocusSubtasks) {
			queueMicrotask(() => {
				subtasksSection?.focusInput();
				uiStore.taskDetailFocusSubtasks = false;
			});
		}
	});

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && uiStore.selectedTaskId !== null) {
			if (activePanel !== null) {
				activePanel = null;
			} else {
				uiStore.closeTaskDetail();
			}
		}
	}

	function togglePanel(panel: TaskInspectorPanel) {
		activePanel = activePanel === panel ? null : panel;
	}

	async function saveTitle() {
		if (!task) return;
		const trimmed = draftTitle.trim();
		if (!trimmed) {
			draftTitle = task.title;
			return;
		}
		if (trimmed !== task.title) {
			await plannerStore.updateTask(task.id, { title: trimmed }, editScope);
		}
	}

	async function saveNotes() {
		if (!task) return;
		const normalized = draftNotes.trim() ? draftNotes : null;
		if (normalized !== (task.notes ?? null)) {
			await plannerStore.updateTask(task.id, { notes: normalized }, editScope);
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if task}
	<div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
		<button
			type="button"
			aria-label={t('closeTaskEditor')}
			onclick={() => uiStore.closeTaskDetail()}
			class="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={t('taskLabel')}
			class="relative z-10 flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t bg-background shadow-2xl sm:max-w-xl sm:rounded-xl sm:border"
		>
			<!-- Cabecera compacta estilo WeekToDo -->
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
					<button
						type="button"
						onclick={() => togglePanel('move')}
						class="inline-flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
					>
						{#if task.scheduledDate}
							<Calendar class="size-3.5 shrink-0" />
						{:else}
							<ListChecks class="size-3.5 shrink-0" />
						{/if}
						<span class="max-w-32 truncate">{containerLabel}</span>
						<ChevronDown class="size-3 shrink-0 opacity-70" />
					</button>
				</div>

				<div class="flex items-center gap-0.5 sm:gap-1">
					{#if isRoot && task.scheduledDate}
						<button
							type="button"
							title={t('linkListOrSpace')}
							aria-label={t('linkListOrSpace')}
							onclick={() => togglePanel('link')}
							class={cn(
								'flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer',
								(activePanel === 'link' || task.linkedListId || task.linkedSpaceId) &&
									'bg-secondary text-foreground'
							)}
						>
							<Link2 class="size-3.5" />
						</button>

						<button
							type="button"
							title={t('reminder')}
							aria-label={t('reminder')}
							onclick={() => togglePanel('reminder')}
							class={cn(
								'inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer',
								(activePanel === 'reminder' || task.reminderAt !== null) &&
									'bg-secondary text-foreground'
							)}
						>
							<Bell class="size-3.5" />
							{#if task.reminderAt !== null}
								<span class="hidden font-mono text-[10px] sm:inline">{reminderTimeLabel}</span>
							{/if}
						</button>

						<button
							type="button"
							title={t('repeat')}
							aria-label={t('repeat')}
							onclick={() => togglePanel('repeat')}
							class={cn(
								'flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer',
								(activePanel === 'repeat' || activeRule !== null) &&
									'bg-secondary text-foreground'
							)}
						>
							<Repeat class="size-3.5" />
						</button>
					{/if}

					{#if isRoot}
						<button
							type="button"
							title={t('setSchedule')}
							aria-label={t('setSchedule')}
							onclick={() => togglePanel('time')}
							class={cn(
								'inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer',
								(activePanel === 'time' || task.startMinute !== null || task.durationMinutes !== null) &&
									'bg-secondary text-foreground'
							)}
						>
							<Clock class="size-3.5" />
							{#if task.startMinute !== null}
								<span class="hidden font-mono text-[10px] sm:inline">
									{formatTimeRange(task.startMinute, task.durationMinutes, uiStore.timeFormat)}
								</span>
							{:else if task.durationMinutes}
								<span class="hidden font-mono text-[10px] sm:inline">{task.durationMinutes}m</span>
							{/if}
						</button>
					{/if}

					<button
						type="button"
						title={t('color')}
						aria-label={t('color')}
						onclick={() => togglePanel('color')}
						class={cn(
							'flex size-7 items-center justify-center rounded-md transition-colors hover:bg-accent cursor-pointer',
							activePanel === 'color' && 'bg-secondary'
						)}
					>
						<span
							class="size-3.5 rounded-full border border-border"
							style={task.color ? `background-color: ${task.color}; border-color: ${task.color};` : undefined}
						></span>
					</button>

					<button
						type="button"
						title={t('delete')}
						aria-label={t('delete')}
						onclick={() => {
							if (isRoot && task.recurrenceId) {
								uiStore.requestRecurringDelete(task.id);
							} else {
								void plannerStore.deleteTask(task.id);
							}
						}}
						class="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive cursor-pointer"
					>
						<Trash2 class="size-3.5" />
					</button>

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

			{#if isRoot && activeRule}
				<div class="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-4 py-1.5">
					<span class="flex items-center gap-1.5 text-[11px] text-muted-foreground">
						<Repeat class="size-3" />
						{formatRecurrenceSummary(activeRule.rrule, i18n.locale)}
					</span>
					<div class="inline-flex rounded-md border bg-background p-0.5">
						{#each [
							{ id: 'single', labelKey: 'editScopeSingle' },
							{ id: 'future', labelKey: 'editScopeFuture' },
							{ id: 'all', labelKey: 'editScopeAll' }
						] as const as scope (scope.id)}
							<button
								type="button"
								onclick={() => (editScope = scope.id)}
								class={cn(
									'rounded px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
									editScope === scope.id
										? 'bg-secondary text-foreground'
										: 'text-muted-foreground hover:text-foreground'
								)}
							>
								{t(scope.labelKey)}
							</button>
						{/each}
					</div>
				</div>
			{/if}

			<TaskInspectorPanels
				{task}
				{isRoot}
				{activePanel}
				{activeRule}
				{editScope}
				{draftDate}
				{draftStartTime}
				onClosePanel={() => (activePanel = null)}
			/>

			<!-- Cuerpo limpio sin ruido -->
			<div class="flex-1 space-y-4 overflow-y-auto px-5 py-4">
				<div class="flex items-start gap-3">
					<Checkbox
						checked={task.completed}
						onCheckedChange={(val) => void plannerStore.toggleTask(task.id, Boolean(val))}
						class="mt-1.5"
					/>
					<div class="min-w-0 flex-1 space-y-1.5">
						<input
							type="text"
							bind:value={draftTitle}
							onblur={() => void saveTitle()}
							onkeydown={(e) => {
								if (e.key === 'Enter') {
									e.preventDefault();
									(e.currentTarget as HTMLInputElement).blur();
								}
							}}
							class={cn(
								'w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-base font-semibold outline-none hover:border-border/60 focus:border-input focus:bg-background',
								task.completed && 'line-through opacity-60'
							)}
						/>

						<textarea
							rows="2"
							bind:value={draftNotes}
							onblur={() => void saveNotes()}
							placeholder={t('notesPlaceholder')}
							class="w-full resize-none rounded-md border border-transparent bg-transparent px-1 py-0.5 text-sm text-muted-foreground placeholder:text-muted-foreground/60 outline-none hover:border-border/60 focus:border-input focus:bg-background focus:text-foreground"
						></textarea>
					</div>
				</div>

				{#if showSubtasksSection}
					<TaskSubtasksSection
						bind:this={subtasksSection}
						parentId={task.id}
						{subtasks}
						allowAdd={!hasLink}
					/>
				{/if}

				{#if hasLink}
					<TaskLinkedSection {task} />
				{/if}
			</div>
		</div>
	</div>
{/if}
