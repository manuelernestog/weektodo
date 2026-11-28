<script lang="ts">
	import Calendar from 'lucide-svelte/icons/calendar';
	import Clock from 'lucide-svelte/icons/clock';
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

	let draftTitle = $state('');
	let draftNotes = $state('');
	let draftDate = $state('');
	let draftStartTime = $state('');
	let newSubtaskTitle = $state('');

	$effect(() => {
		if (!task) return;
		draftTitle = task.title;
		draftNotes = task.notes ?? '';
		draftDate = task.scheduledDate ?? '';
		draftStartTime = task.startMinute !== null ? formatMinutes24Input(task.startMinute) : '';
	});

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && uiStore.selectedTaskId !== null) {
			uiStore.closeTaskDetail();
		}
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
		await plannerStore.moveTaskToDay(task.id, dateKey);
	}

	async function handleMoveToList(listId: string) {
		if (!task || !listId) return;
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
	<div class="fixed inset-0 z-50 flex justify-end">
		<button
			type="button"
			aria-label={t('closeTaskEditor')}
			onclick={() => uiStore.closeTaskDetail()}
			class="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
		></button>

		<aside
			aria-label={t('taskLabel')}
			class="fixed inset-x-0 bottom-0 z-10 flex max-h-[85dvh] flex-col rounded-t-2xl border-t bg-background shadow-xl sm:inset-y-0 sm:right-0 sm:left-auto sm:max-h-none sm:w-96 sm:rounded-none sm:border-t-0 sm:border-l"
		>
			<header class="flex items-center justify-between border-b px-4 py-3">
				<div class="flex items-center gap-2.5">
					<Checkbox
						checked={task.completed}
						onCheckedChange={(val) => void plannerStore.toggleTask(task.id, Boolean(val))}
					/>
					<span class="text-xs font-medium text-muted-foreground">
						{isRoot ? t('taskLabel') : t('subtaskLabel')}
					</span>
				</div>
				<Button
					variant="ghost"
					size="icon"
					aria-label={t('close')}
					onclick={() => uiStore.closeTaskDetail()}
				>
					<X class="size-4" />
				</Button>
			</header>

			<div class="flex-1 space-y-5 overflow-y-auto p-4">
				<div>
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
							'w-full rounded-md border border-transparent bg-transparent px-1 py-1 text-base font-semibold outline-none hover:border-border focus:border-input focus:bg-background',
							task.completed && 'line-through opacity-60'
						)}
					/>
				</div>

				<div>
					<label for="task-notes" class="mb-1.5 block text-xs font-medium text-muted-foreground">
						{t('notes')}
					</label>
					<textarea
						id="task-notes"
						rows="3"
						bind:value={draftNotes}
						onblur={() => void saveNotes()}
						placeholder={t('notesPlaceholder')}
						class="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
					></textarea>
				</div>

				<div>
					<span class="mb-1.5 block text-xs font-medium text-muted-foreground">{t('color')}</span>
					<div class="flex flex-wrap items-center gap-2">
						<button
							type="button"
							title={t('noColor')}
							aria-label={t('noColor')}
							onclick={() => void plannerStore.updateTask(task.id, { color: null })}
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
								onclick={() => void plannerStore.updateTask(task.id, { color: preset.hex })}
								class={cn(
									'size-6 rounded-full cursor-pointer transition-transform hover:scale-105',
									task.color === preset.hex &&
										'ring-2 ring-ring ring-offset-2 ring-offset-background'
								)}
							></button>
						{/each}
					</div>
				</div>

				{#if isRoot}
					<div class="space-y-2.5">
						<div class="flex items-center justify-between">
							<span class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
								<Clock class="size-3.5" />
								{task.scheduledDate ? t('scheduleAndDuration') : t('estimatedDuration')}
							</span>
							{#if task.startMinute !== null}
								<span class="font-mono text-xs text-muted-foreground">
									{formatTimeRange(task.startMinute, task.durationMinutes, uiStore.timeFormat)}
								</span>
							{/if}
						</div>

						{#if task.scheduledDate}
							<div class="flex items-center gap-2">
								<input
									type="time"
									value={draftStartTime}
									onchange={(e) => void setStartTime((e.currentTarget as HTMLInputElement).value)}
									class="h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring"
								/>
								{#if task.startMinute !== null}
									<Button
										variant="ghost"
										size="sm"
										class="h-8 text-xs"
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
				{/if}

				<div class="space-y-2">
					<span class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
						<Calendar class="size-3.5" />
						{t('moveToDayOrList')}
					</span>
					<div class="flex flex-wrap items-center gap-2">
						<Button
							variant="outline"
							size="sm"
							class="h-8 text-xs"
							onclick={() => void handleMoveToDate(todayDateKey())}
						>
							{t('today')}
						</Button>
						<input
							type="date"
							value={draftDate}
							onchange={(e) => void handleMoveToDate((e.currentTarget as HTMLInputElement).value)}
							class="h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring"
						/>
					</div>

					{#if plannerStore.allLists.length > 0}
						<div class="flex flex-wrap gap-1.5 pt-1">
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

				{#if isRoot}
					<div class="space-y-2">
						<span class="block text-xs font-medium text-muted-foreground">
							{t('subtasks')} ({subtasks.filter((s) => s.completed).length}/{subtasks.length})
						</span>
						<div class="space-y-1">
							{#each subtasks as sub (sub.id)}
								<div class="flex items-center gap-2 rounded-md border px-2 py-1 text-xs">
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
										class="text-muted-foreground hover:text-destructive cursor-pointer"
									>
										<Trash2 class="size-3" />
									</button>
								</div>
							{/each}
						</div>
						<form onsubmit={handleAddSubtask} class="flex items-center gap-1.5">
							<input
								type="text"
								bind:value={newSubtaskTitle}
								placeholder={t('newSubtaskPlaceholder')}
								class="h-8 flex-1 rounded-md border border-input bg-background px-2.5 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
							/>
							<Button type="submit" variant="secondary" size="icon" class="size-8" aria-label={t('addSubtask')}>
								<Plus class="size-3.5" />
							</Button>
						</form>
					</div>
				{/if}
			</div>

			<footer class="flex items-center justify-between border-t px-4 py-3">
				<Button
					variant="ghost"
					size="sm"
					class="text-destructive hover:bg-destructive/10 hover:text-destructive"
					onclick={() => void plannerStore.deleteTask(task.id)}
				>
					<Trash2 class="size-3.5" />
					{t('delete')}
				</Button>
				<Button variant="secondary" size="sm" onclick={() => uiStore.closeTaskDetail()}>
					{t('done')}
				</Button>
			</footer>
		</aside>
	</div>
{/if}
