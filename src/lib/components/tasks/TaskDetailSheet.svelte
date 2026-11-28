<script lang="ts">
	import Calendar from 'lucide-svelte/icons/calendar';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import Clock from 'lucide-svelte/icons/clock';
	import FolderKanban from 'lucide-svelte/icons/folder-kanban';
	import Link2 from 'lucide-svelte/icons/link-2';
	import ListChecks from 'lucide-svelte/icons/list-checks';
	import Plus from 'lucide-svelte/icons/plus';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { TASK_COLORS } from '$lib/domain/colors';
	import {
		formatMinutes24Input,
		formatTimeRange,
		todayDateKey
	} from '$lib/domain/dates';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	const DURATION_PRESETS = [30, 60, 90, 120];

	const task = $derived(
		uiStore.selectedTaskId ? plannerStore.getTaskByIdFromCache(uiStore.selectedTaskId) : null
	);
	const subtasks = $derived(
		task && task.parentId === null ? plannerStore.getSubtasksFromCache(task.id) : []
	);
	const isRoot = $derived(task !== null && task.parentId === null);

	const containerLabel = $derived.by(() => {
		if (!task) return '';
		if (task.scheduledDate) return task.scheduledDate;
		if (task.listId) return plannerStore.getListTitleById(task.listId) ?? t('layoutLists');
		return t('noDate');
	});

	let draftTitle = $state('');
	let draftNotes = $state('');
	let draftDate = $state('');
	let draftStartTime = $state('');
	let newSubtaskTitle = $state('');
	let activePanel = $state<'move' | 'time' | 'color' | 'link' | null>(null);

	$effect(() => {
		if (!task) {
			activePanel = null;
			return;
		}
		draftTitle = task.title;
		draftNotes = task.notes ?? '';
		draftDate = task.scheduledDate ?? '';
		draftStartTime = task.startMinute !== null ? formatMinutes24Input(task.startMinute) : '';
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

	function togglePanel(panel: 'move' | 'time' | 'color' | 'link') {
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
			await plannerStore.updateTask(task.id, { title: trimmed });
		}
	}

	async function saveNotes() {
		if (!task) return;
		const normalized = draftNotes.trim() ? draftNotes : null;
		if (normalized !== (task.notes ?? null)) {
			await plannerStore.updateTask(task.id, { notes: normalized });
		}
	}

	async function setStartTime(timeStr: string) {
		if (!task || !task.scheduledDate) return;
		if (!timeStr) {
			await plannerStore.updateTask(task.id, { startMinute: null });
			return;
		}
		const [hh, mm] = timeStr.split(':').map(Number);
		if (Number.isNaN(hh) || Number.isNaN(mm)) return;
		const startMinute = hh * 60 + mm;
		const durationMinutes = task.durationMinutes ?? 60;
		await plannerStore.updateTask(task.id, { startMinute, durationMinutes });
	}

	async function setDuration(minutes: number | null) {
		if (!task) return;
		if (minutes === null && task.startMinute !== null) {
			await plannerStore.updateTask(task.id, { startMinute: null, durationMinutes: null });
			return;
		}
		await plannerStore.updateTask(task.id, { durationMinutes: minutes });
	}

	async function handleMoveToDate(dateKey: string) {
		if (!task || !dateKey) return;
		activePanel = null;
		await plannerStore.moveTaskToDay(task.id, dateKey);
	}

	async function handleMoveToList(listId: string) {
		if (!task || !listId) return;
		activePanel = null;
		await plannerStore.moveTaskToList(task.id, listId);
	}

	async function handleAddSubtask(event: SubmitEvent) {
		event.preventDefault();
		if (!task) return;
		const trimmed = newSubtaskTitle.trim();
		if (!trimmed) return;
		newSubtaskTitle = '';
		await plannerStore.createSubtask(task.id, trimmed);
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
			class="relative z-10 flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t bg-background shadow-2xl sm:max-w-lg sm:rounded-xl sm:border"
		>
			<!-- Cabecera compacta estilo WeekToDo -->
			<header class="flex items-center justify-between gap-2 border-b px-4 py-2.5">
				<button
					type="button"
					onclick={() => togglePanel('move')}
					class="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
				>
					{#if task.scheduledDate}
						<Calendar class="size-3.5" />
					{:else}
						<ListChecks class="size-3.5" />
					{/if}
					<span class="max-w-36 truncate">{containerLabel}</span>
					<ChevronDown class="size-3 opacity-70" />
				</button>

				<div class="flex items-center gap-1">
					{#if isRoot && task.scheduledDate}
						{#if task.linkedListId || task.linkedSpaceId}
							<button
								type="button"
								title={t('openLinked')}
								aria-label={t('openLinked')}
								onclick={() => {
									const id = task.id;
									uiStore.closeTaskDetail();
									uiStore.openFocusDrawer(id);
								}}
								class="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
							>
								<FolderKanban class="size-3.5" />
							</button>
						{/if}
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
					{/if}

					{#if isRoot}
						<button
							type="button"
							title={t('setSchedule')}
							aria-label={t('setSchedule')}
							onclick={() => togglePanel('time')}
							class={cn(
								'inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer',
								(activePanel === 'time' || task.startMinute !== null || task.durationMinutes !== null) &&
									'bg-secondary text-foreground'
							)}
						>
							<Clock class="size-3.5" />
							{#if task.startMinute !== null}
								<span class="font-mono text-[11px]">
									{formatTimeRange(task.startMinute, task.durationMinutes, uiStore.timeFormat)}
								</span>
							{:else if task.durationMinutes}
								<span class="font-mono text-[11px]">{task.durationMinutes}m</span>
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
						onclick={() => void plannerStore.deleteTask(task.id)}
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

			<!-- Panel contextual desplegable bajo la cabecera -->
			{#if activePanel === 'move'}
				<div class="space-y-2.5 border-b bg-muted/25 px-4 py-3">
					<div class="flex flex-wrap items-center gap-2">
						<Button
							variant="outline"
							size="sm"
							class="h-7 text-xs"
							onclick={() => void handleMoveToDate(todayDateKey())}
						>
							{t('today')}
						</Button>
						<input
							type="date"
							value={draftDate}
							onchange={(e) => void handleMoveToDate((e.currentTarget as HTMLInputElement).value)}
							class="h-7 rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring"
						/>
					</div>
					{#if plannerStore.allLists.length > 0}
						<div class="flex flex-wrap gap-1.5">
							{#each plannerStore.allLists as list (list.id)}
								<Button
									variant={task.listId === list.id ? 'secondary' : 'outline'}
									size="sm"
									class="h-7 px-2 text-xs"
									disabled={task.listId === list.id}
									onclick={() => void handleMoveToList(list.id)}
								>
									{list.title}
								</Button>
							{/each}
						</div>
					{/if}
				</div>
			{:else if activePanel === 'time' && isRoot}
				<div class="space-y-2.5 border-b bg-muted/25 px-4 py-3">
					{#if task.scheduledDate}
						<div class="flex items-center gap-2">
							<input
								type="time"
								value={draftStartTime}
								onchange={(e) => void setStartTime((e.currentTarget as HTMLInputElement).value)}
								class="h-7 rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring"
							/>
							{#if task.startMinute !== null}
								<Button
									variant="ghost"
									size="sm"
									class="h-7 text-xs"
									onclick={() => void setStartTime('')}
								>
									{t('removeTime')}
								</Button>
							{/if}
						</div>
					{/if}
					<div class="flex flex-wrap gap-1.5">
						{#each DURATION_PRESETS as mins (mins)}
							<Button
								variant={task.durationMinutes === mins ? 'secondary' : 'outline'}
								size="sm"
								class="h-7 px-2 text-xs"
								onclick={() => void setDuration(mins)}
							>
								{mins >= 60 ? `${mins / 60}h` : `${mins}m`}
							</Button>
						{/each}
						{#if task.durationMinutes !== null && task.startMinute === null}
							<Button
								variant="ghost"
								size="sm"
								class="h-7 px-2 text-xs"
								onclick={() => void setDuration(null)}
							>
								{t('none')}
							</Button>
						{/if}
					</div>
				</div>
			{:else if activePanel === 'link' && isRoot && task.scheduledDate}
				<div class="space-y-2.5 border-b bg-muted/25 px-4 py-3">
					<div class="flex items-center justify-between">
						<span class="text-xs font-medium text-muted-foreground">{t('linkListOrSpace')}</span>
						{#if task.linkedListId || task.linkedSpaceId}
							<Button
								variant="ghost"
								size="sm"
								class="h-6 px-2 text-xs"
								onclick={() => {
									activePanel = null;
									void plannerStore.linkTaskToList(task.id, null);
								}}
							>
								{t('unlink')}
							</Button>
						{/if}
					</div>
					{#if plannerStore.allLists.length > 0}
						<div class="flex flex-wrap gap-1.5">
							{#each plannerStore.allLists as list (list.id)}
								<Button
									variant={task.linkedListId === list.id ? 'secondary' : 'outline'}
									size="sm"
									class="h-7 px-2 text-xs"
									onclick={() => {
										activePanel = null;
										void plannerStore.linkTaskToList(task.id, list.id);
									}}
								>
									{list.title}
								</Button>
							{/each}
						</div>
					{/if}
					{#if plannerStore.spaces.length > 0}
						<div class="flex flex-wrap gap-1.5 border-t pt-2">
							{#each plannerStore.spaces as space (space.id)}
								<Button
									variant={task.linkedSpaceId === space.id ? 'secondary' : 'outline'}
									size="sm"
									class="h-7 px-2 text-xs"
									onclick={() => {
										activePanel = null;
										void plannerStore.linkTaskToSpace(task.id, space.id);
									}}
								>
									{space.title}
								</Button>
							{/each}
						</div>
					{/if}
				</div>
			{:else if activePanel === 'color'}
				<div class="flex flex-wrap items-center gap-2 border-b bg-muted/25 px-4 py-3">
					<button
						type="button"
						title={t('noColor')}
						aria-label={t('noColor')}
						onclick={() => {
							activePanel = null;
							void plannerStore.updateTask(task.id, { color: null });
						}}
						class={cn(
							'flex size-6 items-center justify-center rounded-full border text-[10px] text-muted-foreground cursor-pointer',
							task.color === null && 'ring-2 ring-ring ring-offset-2 ring-offset-background'
						)}
					>
						×
					</button>
					{#each TASK_COLORS as preset (preset.id)}
						<button
							type="button"
							title={preset.label}
							aria-label={preset.label}
							style="background-color: {preset.hex}"
							onclick={() => {
								activePanel = null;
								void plannerStore.updateTask(task.id, { color: preset.hex });
							}}
							class={cn(
								'size-6 rounded-full cursor-pointer transition-transform hover:scale-105',
								task.color === preset.hex &&
									'ring-2 ring-ring ring-offset-2 ring-offset-background'
							)}
						></button>
					{/each}
				</div>
			{/if}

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

				{#if isRoot}
					<div class="divide-y border-t pt-1">
						{#each subtasks as sub (sub.id)}
							<div class="group/sub flex items-center gap-2.5 py-2 text-sm">
								<Checkbox
									checked={sub.completed}
									onCheckedChange={(val) =>
										void plannerStore.toggleTask(sub.id, Boolean(val))}
									class="size-3.5"
								/>
								<span class={cn('flex-1 truncate', sub.completed && 'line-through opacity-55')}>
									{sub.title}
								</span>
								<button
									type="button"
									aria-label={t('deleteSubtask')}
									onclick={() => void plannerStore.deleteTask(sub.id)}
									class="text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover/sub:opacity-100 cursor-pointer"
								>
									<Trash2 class="size-3.5" />
								</button>
							</div>
						{/each}

						<form onsubmit={handleAddSubtask} class="flex items-center gap-2 py-2">
							<Plus class="size-3.5 shrink-0 text-muted-foreground" />
							<input
								type="text"
								bind:value={newSubtaskTitle}
								placeholder={t('newSubtaskPlaceholder')}
								class="w-full bg-transparent text-sm placeholder:text-muted-foreground/70 outline-none"
							/>
						</form>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
