<script lang="ts">
	import { tick } from 'svelte';
	import { Popover } from 'bits-ui';
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Bell from 'lucide-svelte/icons/bell';
	import Calendar from 'lucide-svelte/icons/calendar';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ClipboardCopy from 'lucide-svelte/icons/clipboard-copy';
	import Clock from 'lucide-svelte/icons/clock';
	import Copy from 'lucide-svelte/icons/copy';
	import EllipsisVertical from 'lucide-svelte/icons/ellipsis-vertical';
	import Link2 from 'lucide-svelte/icons/link-2';
	import ListChecks from 'lucide-svelte/icons/list-checks';
	import Maximize2 from 'lucide-svelte/icons/maximize-2';
	import Minimize2 from 'lucide-svelte/icons/minimize-2';
	import Repeat from 'lucide-svelte/icons/repeat';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import LinkifiedText from '$lib/components/ui/LinkifiedText.svelte';
	import TaskCheckbox from './TaskCheckbox.svelte';
	import {
		formatDurationLabel,
		formatFriendlyDateLabel,
		formatMinutes,
		formatMinutes24Input,
		formatTimeRange
	} from '$lib/domain/dates';
	import { hasLinks } from '$lib/domain/links';
	import { formatRecurrenceSummary } from '$lib/domain/recurrence';
	import { i18n, t } from '$lib/i18n';
	import { aiStore } from '$lib/stores/ai.svelte';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { toastStore } from '$lib/stores/toast.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';
	import TaskInspectorPanels, { type TaskInspectorPanel } from './TaskInspectorPanels.svelte';
	import TaskLinkedSection from './TaskLinkedSection.svelte';
	import TaskMovePanel from './TaskMovePanel.svelte';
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
	const hasReminder = $derived(Boolean(task && task.reminderAt !== null));

	const containerLabel = $derived.by(() => {
		if (!task) return '';
		if (task.scheduledDate) return formatFriendlyDateLabel(task.scheduledDate, i18n.locale);
		if (task.listId) return plannerStore.getListTitleById(task.listId) ?? t('layoutLists');
		return t('noDate');
	});

	const reminderTimeLabel = $derived.by(() => {
		if (!task || task.reminderAt === null) return '';
		const d = new Date(task.reminderAt);
		return formatMinutes(d.getHours() * 60 + d.getMinutes(), uiStore.timeFormat);
	});

	const timeChipLabel = $derived.by(() => {
		if (!task) return null;
		if (task.startMinute !== null) {
			return formatTimeRange(task.startMinute, task.durationMinutes, uiStore.timeFormat);
		}
		if (task.durationMinutes) return formatDurationLabel(task.durationMinutes);
		return null;
	});

	const linkedTargetLabel = $derived.by(() => {
		if (!task) return null;
		if (task.linkedListId) return plannerStore.getListTitleById(task.linkedListId);
		if (task.linkedSpaceId) return plannerStore.getSpaceTitleById(task.linkedSpaceId);
		return null;
	});

	function chipClass(configured: boolean, isOpen: boolean): string {
		return cn(
			'inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors cursor-pointer',
			isOpen
				? 'border-foreground/20 bg-secondary/50 text-foreground hover:bg-foreground/6'
				: configured
					? 'border-foreground/10 bg-muted/30 text-foreground/85 hover:bg-foreground/6'
					: 'border-border bg-background text-foreground/85 hover:bg-accent hover:text-foreground'
		);
	}

	let draftTitle = $state('');
	let draftNotes = $state('');
	let draftDate = $state('');
	let draftStartTime = $state('');
	let editingTitle = $state(false);
	let editingNotes = $state(false);
	let titleInputEl = $state<HTMLTextAreaElement | null>(null);
	let notesInputEl = $state<HTMLTextAreaElement | null>(null);
	let subtasksSection = $state<ReturnType<typeof TaskSubtasksSection> | null>(null);
	let activePanel = $state<TaskInspectorPanel | null>(null);
	let movePopoverOpen = $state(false);
	let isMobile = $state(false);
	let moreMenuOpen = $state(false);

	$effect(() => {
		if (typeof window === 'undefined') return;
		const mq = window.matchMedia('(max-width: 639px)');
		isMobile = mq.matches;
		const onChange = (e: MediaQueryListEvent) => {
			isMobile = e.matches;
		};
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	});
	let editScope = $state<'single' | 'future' | 'all'>('single');
	let lastTaskId = $state<string | null>(null);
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
			movePopoverOpen = false;
			moreMenuOpen = false;
			editScope = 'single';
			lastTaskId = null;
			lastOpenedRuleId = null;
			return;
		}
		movePopoverOpen = false;
		moreMenuOpen = false;
		editingTitle = false;
		editingNotes = false;
		const sameTask = task.id === lastTaskId;
		lastTaskId = task.id;
		if (task.recurrenceId !== lastOpenedRuleId) {
			editScope =
				sameTask && lastOpenedRuleId === null && task.recurrenceId !== null ? 'all' : 'single';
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
			if (movePopoverOpen) {
				movePopoverOpen = false;
			} else if (moreMenuOpen) {
				moreMenuOpen = false;
			} else if (activePanel !== null) {
				activePanel = null;
			} else {
				uiStore.closeTaskDetail();
			}
		}
	}

	async function handleDuplicateTask() {
		if (!task) return;
		moreMenuOpen = false;
		const duplicated = await plannerStore.duplicateTask(task.id);
		if (duplicated) {
			toastStore.show(t('taskDuplicated'));
		}
	}

	async function handleCopyTaskText() {
		if (!task) return;
		moreMenuOpen = false;
		const text = draftNotes.trim() ? `${draftTitle.trim()}\n\n${draftNotes.trim()}` : draftTitle.trim();
		if (typeof navigator !== 'undefined' && navigator.clipboard) {
			await navigator.clipboard.writeText(text);
			toastStore.show(t('taskCopied'));
		}
	}

	function handleDeleteTask() {
		if (!task) return;
		moreMenuOpen = false;
		if (isRoot && task.recurrenceId) {
			uiStore.requestRecurringDelete(task.id);
		} else {
			void plannerStore.deleteTask(task.id);
		}
	}

	function handleAiSuggestTime() {
		if (!task) return;
		moreMenuOpen = false;
		const es = i18n.locale === 'es';
		const prompt = task.scheduledDate
			? es
				? `Busca el mejor horario disponible para mi tarea "${task.title}" (programada para ${task.scheduledDate}) y propón asignarle una hora.`
				: `Find the best available time slot for my task "${task.title}" (scheduled on ${task.scheduledDate}) and propose scheduling it.`
			: es
				? `Busca el mejor día y horario disponible esta semana para la tarea "${task.title}" (de la lista "${containerLabel}") y propón agendarla.`
				: `Find the best available day and time slot this week for "${task.title}" (from list "${containerLabel}") and propose scheduling it.`;
		aiStore.openAssistantWithPrompt(prompt, { autoSend: true });
	}

	function handleAiSplitSubtasks() {
		if (!task) return;
		moreMenuOpen = false;
		const prompt =
			i18n.locale === 'es'
				? `Divide mi tarea "${task.title}" en subtareas concretas y accionables, y propón crearlas dentro de esa tarea.`
				: `Break down my task "${task.title}" into clear, actionable subtasks and propose adding them to that task.`;
		aiStore.openAssistantWithPrompt(prompt, { autoSend: true });
	}

	function togglePanel(panel: TaskInspectorPanel) {
		activePanel = activePanel === panel ? null : panel;
	}

	function panelTitle(panel: TaskInspectorPanel): string {
		switch (panel) {
			case 'time':
				return t('setSchedule');
			case 'reminder':
				return t('reminder');
			case 'repeat':
				return t('repeat');
			case 'link':
				return t('linkListOrSpace');
			case 'color':
				return t('color');
		}
	}

	async function beginEditTitle() {
		editingTitle = true;
		await tick();
		titleInputEl?.focus();
	}

	async function beginEditNotes() {
		editingNotes = true;
		await tick();
		notesInputEl?.focus();
	}

	async function saveTitle() {
		editingTitle = false;
		if (!task) return;
		const trimmed = draftTitle.replace(/[\r\n]+/g, ' ').trim();
		if (!trimmed) {
			draftTitle = task.title;
			return;
		}
		draftTitle = trimmed;
		if (trimmed !== task.title) {
			await plannerStore.updateTask(task.id, { title: trimmed }, editScope);
		}
	}

	async function saveNotes() {
		editingNotes = false;
		if (!task) return;
		const normalized = draftNotes.trim() ? draftNotes : null;
		if (normalized !== (task.notes ?? null)) {
			await plannerStore.updateTask(task.id, { notes: normalized }, editScope);
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} onclick={() => (moreMenuOpen = false)} />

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
			class={cn(
				'relative z-10 flex w-full flex-col overflow-hidden rounded-t-2xl border-t bg-background shadow-2xl sm:rounded-xl sm:border sm:transition-[max-width,min-height,max-height] sm:duration-150',
				uiStore.taskDetailExpanded
					? 'max-h-[90dvh] sm:min-h-[75dvh] sm:max-w-5xl'
					: 'max-h-[85dvh] sm:max-w-xl'
			)}
		>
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
					{#if isMobile}
						<button
							type="button"
							onclick={() => (movePopoverOpen = !movePopoverOpen)}
							class={cn(
								'inline-flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer',
								movePopoverOpen && 'bg-secondary text-foreground'
							)}
						>
							{#if task.scheduledDate}
								<Calendar class="size-3.5 shrink-0" />
							{:else}
								<ListChecks class="size-3.5 shrink-0" />
							{/if}
							<span class="max-w-44 truncate">{containerLabel}</span>
							<ChevronDown class="size-3 shrink-0 opacity-70" />
						</button>
					{:else}
						<Popover.Root bind:open={movePopoverOpen}>
							<Popover.Trigger
								class={cn(
									'inline-flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer',
									movePopoverOpen && 'bg-secondary text-foreground'
								)}
							>
								{#if task.scheduledDate}
									<Calendar class="size-3.5 shrink-0" />
								{:else}
									<ListChecks class="size-3.5 shrink-0" />
								{/if}
								<span class="max-w-44 truncate">{containerLabel}</span>
								<ChevronDown class="size-3 shrink-0 opacity-70" />
							</Popover.Trigger>
							<Popover.Portal>
								<Popover.Content
									sideOffset={6}
									align="start"
									class="z-[60] w-72 rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg outline-none"
								>
									<TaskMovePanel {task} onClosePanel={() => (movePopoverOpen = false)} />
								</Popover.Content>
							</Popover.Portal>
						</Popover.Root>
					{/if}
				</div>

				<div class="flex items-center gap-0.5 sm:gap-1">
					<button
						type="button"
						title={uiStore.taskDetailExpanded ? t('collapseModal') : t('expandModal')}
						aria-label={uiStore.taskDetailExpanded ? t('collapseModal') : t('expandModal')}
						onclick={() => uiStore.toggleTaskDetailExpanded()}
						class="hidden sm:flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
					>
						{#if uiStore.taskDetailExpanded}
							<Minimize2 class="size-3.5" />
						{:else}
							<Maximize2 class="size-3.5" />
						{/if}
					</button>

					<div class="relative">
						<button
							type="button"
							title={t('moreOptions')}
							aria-label={t('moreOptions')}
							aria-haspopup="menu"
							aria-expanded={moreMenuOpen}
							onclick={(e) => {
								e.stopPropagation();
								moreMenuOpen = !moreMenuOpen;
							}}
							class={cn(
								'flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer',
								moreMenuOpen && 'bg-accent text-foreground'
							)}
						>
							<EllipsisVertical class="size-4" />
						</button>

						{#if moreMenuOpen}
							<!-- svelte-ignore a11y_click_events_have_key_events -->
							<div
								role="menu"
								tabindex="-1"
								onclick={(e) => e.stopPropagation()}
								class="absolute right-0 top-full z-30 mt-1 w-48 rounded-xl border bg-popover p-1 text-popover-foreground shadow-md"
							>
								<button
									type="button"
									role="menuitem"
									onclick={() => void handleDuplicateTask()}
									class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-accent cursor-pointer"
								>
									<Copy class="size-3.5 text-muted-foreground" />
									<span>{t('duplicateTask')}</span>
								</button>

								<button
									type="button"
									role="menuitem"
									onclick={() => void handleCopyTaskText()}
									class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-accent cursor-pointer"
								>
									<ClipboardCopy class="size-3.5 text-muted-foreground" />
									<span>{t('copyTask')}</span>
								</button>

								{#if isRoot && !task.completed && (task.startMinute === null || !hasLink)}
									<div class="my-1 border-t border-border/60"></div>
									{#if task.startMinute === null}
										<button
											type="button"
											role="menuitem"
											onclick={handleAiSuggestTime}
											class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-accent cursor-pointer"
										>
											<Sparkles class="size-3.5 text-primary" />
											<span>{t('aiSuggestTimeAction')}</span>
										</button>
									{/if}
									{#if !hasLink}
										<button
											type="button"
											role="menuitem"
											onclick={handleAiSplitSubtasks}
											class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-accent cursor-pointer"
										>
											<Sparkles class="size-3.5 text-primary" />
											<span>{t('aiSplitSubtasksAction')}</span>
										</button>
									{/if}
								{/if}

								<div class="my-1 border-t border-border/60"></div>

								<button
									type="button"
									role="menuitem"
									onclick={handleDeleteTask}
									class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-destructive transition-colors hover:bg-destructive/15 cursor-pointer"
								>
									<Trash2 class="size-3.5" />
									<span>{t('delete')}</span>
								</button>
							</div>
						{/if}
					</div>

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
					<span class="flex items-center gap-1.5 text-[11px] text-muted-foreground ml-2">
						<Repeat class="size-3" />
						{t('editingScope')}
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

			<div class="flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
				<div class="flex items-start gap-2 ml-1">
					<TaskCheckbox
						color={task.color}
						checked={task.completed}
						onCheckedChange={(val) => void plannerStore.toggleTask(task.id, Boolean(val))}
						class={cn('mt-1.5 size-4', !task.color && 'border-foreground/35 hover:border-foreground/55')}
					/>
					<div
						class="title-grow-wrap min-w-0 flex-1 text-base font-semibold leading-snug"
						data-replicated-value={draftTitle}
					>
						{#if !editingTitle && hasLinks(draftTitle)}
							<div
								role="presentation"
								onclick={() => void beginEditTitle()}
								class={cn(
									'text-foreground/80 w-full rounded-md border border-transparent px-1 py-0.5 text-base font-medium leading-snug [overflow-wrap:anywhere] hover:border-border/60 cursor-text',
									task.completed && 'line-through opacity-60'
								)}
							>
								<LinkifiedText text={draftTitle} />
							</div>
						{:else}
							<textarea
								bind:this={titleInputEl}
								rows="1"
								aria-label={t('taskLabel')}
								bind:value={draftTitle}
								onblur={() => void saveTitle()}
								onkeydown={(e) => {
									if (e.key === 'Enter') {
										e.preventDefault();
										if (e.isComposing || e.keyCode === 229) return;
										(e.currentTarget as HTMLTextAreaElement).blur();
									}
								}}
								class={cn(
									'title-grow-input block min-w-0 w-full resize-none overflow-x-hidden [overflow-wrap:anywhere] rounded-md border border-transparent bg-transparent px-1 py-0.5 text-base font-medium leading-snug text-foreground/80 outline-none hover:border-border/60 focus:border-input focus:bg-background',
									task.completed && 'line-through opacity-60'
								)}
							></textarea>
						{/if}
					</div>
				</div>

				{#snippet attributeChip(panel: TaskInspectorPanel)}
					{#if panel === 'time'}
						<Clock class="size-3.5 shrink-0 text-foreground/70" />
						<span class={cn(timeChipLabel && 'font-mono text-[11px]')}>
							{timeChipLabel ?? t('setSchedule')}
						</span>
					{:else if panel === 'reminder'}
						<Bell class="size-3.5 shrink-0 text-foreground/70" />
						{#if hasReminder}
							<span class="font-mono text-[11px]">{reminderTimeLabel}</span>
						{:else}
							<span>{t('reminder')}</span>
						{/if}
					{:else if panel === 'repeat'}
						<Repeat class="size-3.5 shrink-0 text-foreground/70" />
						<span class="max-w-36 truncate">
							{activeRule ? formatRecurrenceSummary(activeRule.rrule, i18n.locale) : t('repeat')}
						</span>
					{:else if panel === 'link'}
						<Link2 class="size-3.5 shrink-0 text-foreground/70" />
						<span class="max-w-32 truncate">
							{linkedTargetLabel ?? t('link')}
						</span>
					{:else if panel === 'color'}
						<span
							class="size-3 shrink-0 rounded-full border border-foreground/55"
							style={task.color ? `background-color: ${task.color}; border-color: ${task.color};` : undefined}
						></span>
						<span>{t('color')}</span>
					{/if}
				{/snippet}

				<div class="flex flex-wrap items-center gap-1.5">
					{#each [
						...(isRoot ? [{ id: 'time' as const, configured: Boolean(timeChipLabel) }] : []),
						...(isRoot && task.scheduledDate
							? [
									{ id: 'reminder' as const, configured: hasReminder },
									{ id: 'repeat' as const, configured: activeRule !== null },
									{ id: 'link' as const, configured: hasLink }
								]
							: []),
						{ id: 'color' as const, configured: task.color !== null }
					] as chip (chip.id)}
						{#if isMobile}
							<button
								type="button"
								title={panelTitle(chip.id)}
								aria-label={panelTitle(chip.id)}
								onclick={() => togglePanel(chip.id)}
								class={chipClass(chip.configured, activePanel === chip.id)}
							>
								{@render attributeChip(chip.id)}
							</button>
						{:else}
							<Popover.Root
								open={activePanel === chip.id}
								onOpenChange={(open) => {
									if (open) activePanel = chip.id;
									else if (activePanel === chip.id) activePanel = null;
								}}
							>
								<Popover.Trigger
									title={panelTitle(chip.id)}
									aria-label={panelTitle(chip.id)}
									class={chipClass(chip.configured, activePanel === chip.id)}
								>
									{@render attributeChip(chip.id)}
								</Popover.Trigger>
								<Popover.Portal>
									<Popover.Content
										sideOffset={6}
										align="start"
										class={cn(
											'z-[60] rounded-xl border bg-popover p-2.5 text-popover-foreground shadow-lg outline-none',
											chip.id === 'color' ? 'w-60' : 'w-[260px]'
										)}
									>
										<TaskInspectorPanels
											{task}
											{isRoot}
											activePanel={chip.id}
											{activeRule}
											{editScope}
											{draftStartTime}
											onClosePanel={() => (activePanel = null)}
										/>
									</Popover.Content>
								</Popover.Portal>
							</Popover.Root>
						{/if}
					{/each}
				</div>

				{#if !editingNotes && hasLinks(draftNotes)}
					<div
						role="presentation"
						onclick={() => void beginEditNotes()}
						class={cn(
							'w-full whitespace-pre-wrap [overflow-wrap:anywhere] rounded-md border border-transparent px-1 py-0.5 text-sm leading-5 text-muted-foreground hover:border-border/60 cursor-text',
							uiStore.taskDetailExpanded
								? 'min-h-[calc(10*1.25rem+0.25rem+2px)]'
								: 'min-h-[calc(3*1.25rem+0.25rem+2px)]'
						)}
					>
						<LinkifiedText text={draftNotes} />
					</div>
				{:else}
					<textarea
						bind:this={notesInputEl}
						rows={uiStore.taskDetailExpanded ? 7 : 3}
						bind:value={draftNotes}
						onblur={() => void saveNotes()}
						placeholder={t('notesPlaceholder')}
						class="block min-w-0 w-full resize-none overflow-x-hidden [overflow-wrap:anywhere] rounded-md border border-transparent bg-transparent px-1 py-0.5 text-sm leading-5 text-muted-foreground placeholder:text-muted-foreground/80 outline-none hover:border-border/60 focus:border-input focus:bg-background focus:text-foreground"
					></textarea>
				{/if}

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

	{#if isMobile && movePopoverOpen}
		<div class="fixed inset-0 z-[60] flex items-end justify-center sm:hidden">
			<button
				type="button"
				aria-label={t('close')}
				onclick={() => (movePopoverOpen = false)}
				class="fixed inset-0 bg-black/35"
			></button>
			<div
				role="dialog"
				aria-modal="true"
				aria-label={t('moveTask')}
				class="relative z-10 max-h-[82dvh] w-full overflow-y-auto rounded-t-2xl border-t bg-background px-4 pt-3 pb-6 shadow-2xl"
			>
				<div class="mb-3 flex items-center justify-between">
					<span class="text-sm font-semibold">{t('moveTask')}</span>
					<button
						type="button"
						aria-label={t('close')}
						onclick={() => (movePopoverOpen = false)}
						class="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
					>
						<X class="size-4" />
					</button>
				</div>
				<TaskMovePanel {task} onClosePanel={() => (movePopoverOpen = false)} />
			</div>
		</div>
	{/if}

	{#if isMobile && activePanel}
		<div class="fixed inset-0 z-[60] flex items-end justify-center sm:hidden">
			<button
				type="button"
				aria-label={t('close')}
				onclick={() => (activePanel = null)}
				class="fixed inset-0 bg-black/35"
			></button>
			<div
				role="dialog"
				aria-modal="true"
				aria-label={panelTitle(activePanel)}
				class="relative z-10 max-h-[82dvh] w-full overflow-y-auto rounded-t-2xl border-t bg-background px-4 pt-3 pb-6 shadow-2xl"
			>
				<div class="mb-3 flex items-center justify-between">
					<span class="text-sm font-semibold">{panelTitle(activePanel)}</span>
					<button
						type="button"
						aria-label={t('close')}
						onclick={() => (activePanel = null)}
						class="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
					>
						<X class="size-4" />
					</button>
				</div>
				<TaskInspectorPanels
					{task}
					{isRoot}
					{activePanel}
					{activeRule}
					{editScope}
					{draftStartTime}
					onClosePanel={() => (activePanel = null)}
				/>
			</div>
		</div>
	{/if}
{/if}

<style>
	.title-grow-input {
		field-sizing: content;
		height: auto;
		min-block-size: 1lh;
		max-block-size: 8lh;
		overflow-y: auto;
		overflow-wrap: anywhere;
	}

	@supports not (field-sizing: content) {
		.title-grow-wrap {
			display: grid;
		}

		.title-grow-wrap::after,
		.title-grow-input {
			grid-area: 1 / 1 / 2 / 2;
			font: inherit;
			letter-spacing: inherit;
			overflow-wrap: anywhere;
		}

		.title-grow-wrap::after {
			content: attr(data-replicated-value) ' ';
			white-space: pre-wrap;
			visibility: hidden;
			padding: 0.125rem 0.25rem;
			border: 1px solid transparent;
			pointer-events: none;
		}

		.title-grow-input {
			overflow: hidden;
		}
	}
</style>
