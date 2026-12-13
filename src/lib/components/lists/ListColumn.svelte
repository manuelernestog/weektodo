<script lang="ts">
	import { flip } from 'svelte/animate';
	import { DropdownMenu } from 'bits-ui';
	import Archive from 'lucide-svelte/icons/archive';
	import Check from 'lucide-svelte/icons/check';
	import CheckCheck from 'lucide-svelte/icons/check-check';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import CirclePlus from 'lucide-svelte/icons/circle-plus';
	import Copy from 'lucide-svelte/icons/copy';
	import EllipsisVertical from 'lucide-svelte/icons/ellipsis-vertical';
	import Eraser from 'lucide-svelte/icons/eraser';
	import FolderInput from 'lucide-svelte/icons/folder-input';
	import ListX from 'lucide-svelte/icons/list-x';
	import Pencil from 'lucide-svelte/icons/pencil';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import PaperLinesFiller from '$lib/components/tasks/PaperLinesFiller.svelte';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import type { TaskList } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, focusOnMount, scrollFade } from '$lib/utils';

	interface Props {
		list: TaskList;
		isPaper: boolean;
		draggingListId: string | null;
		dragOverTaskListId: string | null;
		listDropTarget: { listId: string; side: 'before' | 'after' } | null;
		editingListId: string | null;
		editingListTitle: string;
		openMenuListId: string | null;
		showCompletedHere: boolean;
		isPeekingCompleted: boolean;
		draftValue: string;
		onEditingTitleChange: (value: string) => void;
		onStartEditList: (list: TaskList) => void;
		onCancelEditList: () => void;
		onSaveListEdit: (event: SubmitEvent, listId: string) => void;
		onMenuOpenChange: (open: boolean) => void;
		onToggleShowCompleted: () => void;
		onDraftChange: (value: string) => void;
		onCommitDraft: () => void;
		onAddTask: (event: SubmitEvent) => void;
		onDraftKeydown: (event: KeyboardEvent) => void;
		onListDragStart: (event: DragEvent) => void;
		onListDragEnd: () => void;
		onDragEnter: (event: DragEvent, draggedTaskInThisList: boolean) => void;
		onDragOver: (event: DragEvent, draggedTaskInThisList: boolean) => void;
		onDragLeave: (event: DragEvent) => void;
		onDrop: (event: DragEvent) => void;
	}

	let {
		list,
		isPaper,
		draggingListId,
		dragOverTaskListId,
		listDropTarget,
		editingListId,
		editingListTitle,
		openMenuListId,
		showCompletedHere,
		isPeekingCompleted,
		draftValue,
		onEditingTitleChange,
		onStartEditList,
		onCancelEditList,
		onSaveListEdit,
		onMenuOpenChange,
		onToggleShowCompleted,
		onDraftChange,
		onCommitDraft,
		onAddTask,
		onDraftKeydown,
		onListDragStart,
		onListDragEnd,
		onDragEnter,
		onDragOver,
		onDragLeave,
		onDrop
	}: Props = $props();

	let paperInputRef = $state<HTMLInputElement | null>(null);

	const rootTasks = $derived(plannerStore.getRootTasksForList(list.id));
	const visibleTasks = $derived(
		showCompletedHere ? rootTasks : rootTasks.filter((t) => !t.completed)
	);
	const completedCount = $derived(rootTasks.filter((t) => t.completed).length);
	const draggedTaskInThisList = $derived(
		Boolean(uiStore.draggingTaskId && rootTasks.some((t) => t.id === uiStore.draggingTaskId))
	);
</script>

<article
	data-drop-list-id={list.id}
	ondragenter={(e) => onDragEnter(e, draggedTaskInThisList)}
	ondragover={(e) => onDragOver(e, draggedTaskInThisList)}
	ondragleave={onDragLeave}
	ondrop={onDrop}
	class={cn(
		'group/list relative flex min-w-0 flex-col transition-colors sm:h-full sm:min-h-[120px]',
		isPaper
			? cn(
					draggingListId === list.id && 'opacity-45',
					(dragOverTaskListId === list.id ||
						(uiStore.touchDropTarget?.type === 'list' &&
							uiStore.touchDropTarget.listId === list.id)) &&
						'rounded-md bg-primary/5 ring-1 ring-inset ring-primary/30'
				)
			: cn(
					'justify-between rounded-xl border border-border/80 bg-card p-3.5 shadow-xs sm:p-3',
					draggingListId === list.id && 'opacity-45',
					(dragOverTaskListId === list.id ||
						(uiStore.touchDropTarget?.type === 'list' &&
							uiStore.touchDropTarget.listId === list.id)) &&
						'border-primary/60 bg-primary/5 ring-1 ring-inset ring-primary/30'
				)
	)}
>
	{#if listDropTarget?.listId === list.id}
		<div
			aria-hidden="true"
			class={cn(
				'pointer-events-none hidden sm:flex flex-col items-center absolute inset-y-1 z-30 w-0.5 rounded-full bg-primary opacity-60',
				listDropTarget.side === 'before'
					? isPaper
						? '-left-[11px]'
						: '-left-[7px]'
					: isPaper
						? '-right-[11px]'
						: '-right-[7px]'
			)}
		>
			<span class="-mt-1 size-2 shrink-0 rounded-full bg-primary"></span>
		</div>
		<div
			aria-hidden="true"
			class={cn(
				'pointer-events-none sm:hidden flex items-center absolute inset-x-1 z-30 h-0.5 rounded-full bg-primary opacity-45',
				listDropTarget.side === 'before'
					? isPaper
						? '-top-3'
						: '-top-1.5'
					: isPaper
						? '-bottom-3'
						: '-bottom-1.5'
			)}
		>
			<span class="-ml-1 size-2 shrink-0 rounded-full bg-primary"></span>
		</div>
	{/if}

	<div class="flex min-h-0 flex-1 flex-col">
		<header
			class={cn(
				'flex min-w-0 shrink-0 items-center justify-between gap-1.5 border-b pb-2',
				isPaper ? 'border-(--paper-line) px-1.5' : 'mb-2 border-border/50'
			)}
		>
			{#if editingListId === list.id}
				<form onsubmit={(e) => onSaveListEdit(e, list.id)} class="flex w-full items-center gap-1">
					<input
						type="text"
						value={editingListTitle}
						oninput={(e) => onEditingTitleChange((e.currentTarget as HTMLInputElement).value)}
						placeholder={t('newListPlaceholder')}
						use:focusOnMount
						onkeydown={(e) => {
							if (e.key === 'Escape') {
								e.stopPropagation();
								onCancelEditList();
							}
						}}
						class="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs font-medium outline-none focus:border-foreground/45"
					/>
					<button
						type="submit"
						aria-label={t('renameList')}
						class="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-accent cursor-pointer"
					>
						<Check class="size-3.5" />
					</button>
					<button
						type="button"
						aria-label={t('cancel')}
						onclick={onCancelEditList}
						class="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
					>
						<X class="size-3.5" />
					</button>
				</form>
			{:else}
				<div
					role="button"
					tabindex="0"
					draggable="true"
					title={t('dragListToReorder')}
					ondragstart={onListDragStart}
					ondragend={onListDragEnd}
					class="flex min-w-0 flex-1 cursor-grab items-center active:cursor-grabbing"
				>
					<h3
						class={cn(
							'truncate font-semibold text-foreground',
							isPaper ? 'text-base' : 'text-sm'
						)}
					>
						{list.title}
					</h3>
				</div>
				<div class="flex shrink-0 items-center gap-1 sm:gap-0">
					{#if !uiStore.hideCompleted}
						<span data-print-task-count class="font-mono text-[11px] text-muted-foreground tabular-nums">
							{completedCount}/{rootTasks.length}
						</span>
					{:else if completedCount > 0}
						<button
							type="button"
							data-print-hide
							title={t(isPeekingCompleted ? 'hideCompleted' : 'showCompleted')}
							onclick={onToggleShowCompleted}
							class={cn(
								'inline-flex items-center rounded px-1 py-0.5 font-mono text-[11px] tabular-nums transition-opacity hover:bg-accent hover:text-foreground cursor-pointer print:hidden',
								isPeekingCompleted
									? 'bg-accent text-foreground opacity-100'
									: openMenuListId === list.id
										? 'text-muted-foreground opacity-100'
										: 'text-muted-foreground sm:opacity-0 sm:group-hover/list:opacity-100 sm:group-focus-within/list:opacity-100'
							)}
						>
							{completedCount} ✓
						</button>
					{/if}
					<DropdownMenu.Root open={openMenuListId === list.id} onOpenChange={onMenuOpenChange}>
						<DropdownMenu.Trigger
							data-print-hide
							title={t('listActions')}
							aria-label={t('listActions')}
							class={cn(
								'inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground transition-[width,margin,opacity,background-color,color] duration-150 hover:bg-accent hover:text-foreground cursor-pointer',
								isPaper ? 'h-6 w-6' : 'h-6 w-6 sm:h-5',
								openMenuListId === list.id
									? cn('bg-accent text-foreground opacity-100 sm:ml-1', isPaper ? 'sm:w-6' : 'sm:w-5')
									: cn(
											'sm:ml-0 sm:w-0 sm:overflow-hidden sm:opacity-0 sm:pointer-events-none',
											isPaper
												? 'sm:group-hover/list:ml-1 sm:group-hover/list:w-6 sm:group-hover/list:opacity-100 sm:group-hover/list:pointer-events-auto sm:group-focus-within/list:ml-1 sm:group-focus-within/list:w-6 sm:group-focus-within/list:opacity-100 sm:group-focus-within/list:pointer-events-auto'
												: 'sm:group-hover/list:ml-1 sm:group-hover/list:w-5 sm:group-hover/list:opacity-100 sm:group-hover/list:pointer-events-auto sm:group-focus-within/list:ml-1 sm:group-focus-within/list:w-5 sm:group-focus-within/list:opacity-100 sm:group-focus-within/list:pointer-events-auto'
										)
							)}
						>
							<EllipsisVertical class="size-4" />
						</DropdownMenu.Trigger>
						<DropdownMenu.Portal>
							<DropdownMenu.Content
								align="end"
								sideOffset={4}
								collisionPadding={8}
								preventScroll={false}
								onCloseAutoFocus={(e) => {
									if (editingListId !== null) e.preventDefault();
								}}
								class="z-50 min-w-[11rem] rounded-xl border bg-popover p-1 text-popover-foreground shadow-md outline-none"
							>
								<DropdownMenu.Item
									onSelect={() => onStartEditList(list)}
									class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent"
								>
									<Pencil class="size-3.5 text-muted-foreground" />
									<span>{t('renameList')}</span>
								</DropdownMenu.Item>
								<DropdownMenu.Item
									onSelect={() => void plannerStore.duplicateList(list.id)}
									class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent"
								>
									<Copy class="size-3.5 text-muted-foreground" />
									<span>{t('duplicateList')}</span>
								</DropdownMenu.Item>
								<DropdownMenu.Sub>
									<DropdownMenu.SubTrigger
										disabled={plannerStore.spaces.length === 0 && list.spaceId === null}
										class="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[state=open]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
									>
										<span class="flex items-center gap-2">
											<FolderInput class="size-3.5 text-muted-foreground" />
											<span>{t('moveListToBoard')}</span>
										</span>
										<ChevronRight class="size-3.5 text-muted-foreground" />
									</DropdownMenu.SubTrigger>
									<DropdownMenu.SubContent
										sideOffset={4}
										collisionPadding={8}
										class="z-50 min-w-[10rem] rounded-xl border bg-popover p-1 text-popover-foreground shadow-md outline-none"
									>
										<DropdownMenu.Item
											disabled={list.spaceId === null}
											onSelect={() => void plannerStore.moveListToSpace(list.id, null)}
											class="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
										>
											<span>{t('principalSpace')}</span>
											{#if list.spaceId === null}
												<Check class="size-3.5 text-muted-foreground" />
											{/if}
										</DropdownMenu.Item>
										{#each plannerStore.spaces as space (space.id)}
											<DropdownMenu.Item
												disabled={list.spaceId === space.id}
												onSelect={() => void plannerStore.moveListToSpace(list.id, space.id)}
												class="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
											>
												<span class="truncate">{space.title}</span>
												{#if list.spaceId === space.id}
													<Check class="size-3.5 shrink-0 text-muted-foreground" />
												{/if}
											</DropdownMenu.Item>
										{/each}
									</DropdownMenu.SubContent>
								</DropdownMenu.Sub>
								<DropdownMenu.Separator class="my-1 h-px bg-border/60" />
								<DropdownMenu.Item
									disabled={completedCount >= rootTasks.length}
									onSelect={() => void plannerStore.completeAllListTasks(list.id)}
									class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
								>
									<CheckCheck class="size-3.5 text-muted-foreground" />
									<span>{t('completeAllTasks')}</span>
								</DropdownMenu.Item>
								<DropdownMenu.Item
									disabled={completedCount === 0}
									onSelect={() => void plannerStore.clearCompletedList(list.id)}
									class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
								>
									<ListX class="size-3.5 text-muted-foreground" />
									<span>{t('clearCompleted')}</span>
								</DropdownMenu.Item>
								<DropdownMenu.Item
									disabled={rootTasks.length === 0}
									onSelect={() => void plannerStore.clearList(list.id)}
									class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-45"
								>
									<Eraser class="size-3.5 text-muted-foreground" />
									<span>{t('clearList')}</span>
								</DropdownMenu.Item>
								<DropdownMenu.Separator class="my-1 h-px bg-border/60" />
								<DropdownMenu.Item
									onSelect={() => void plannerStore.archiveList(list.id)}
									class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none data-[highlighted]:bg-accent"
								>
									<Archive class="size-3.5 text-muted-foreground" />
									<span>{t('archiveList')}</span>
								</DropdownMenu.Item>
								<DropdownMenu.Item
									onSelect={() => void plannerStore.deleteList(list.id)}
									class="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-destructive outline-none data-[highlighted]:bg-destructive/15"
								>
									<Trash2 class="size-3.5" />
									<span>{t('deleteList')}</span>
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Portal>
					</DropdownMenu.Root>
				</div>
			{/if}
		</header>

		<div class="relative flex min-h-0 flex-1 flex-col">
			<div
				use:scrollFade
				class={cn(
					'hover-scrollbar flex-1 min-h-0 overflow-y-auto overflow-x-hidden print:overflow-hidden',
					isPaper ? 'flex flex-col' : 'space-y-0.5 pb-2 pr-0.5'
				)}
			>
				{#each visibleTasks as task (task.id)}
					<div animate:flip={{ duration: 200 }} data-print-task>
						<TaskItem {task} subtasks={plannerStore.getSubtasksFromCache(task.id)} />
					</div>
				{/each}

				{#if isPaper}
					<form
						onsubmit={onAddTask}
						class="flex h-9 shrink-0 items-center border-b border-(--paper-line) px-1 print:hidden sm:h-7"
					>
						<div
							class={cn(
								'flex h-full w-full items-center gap-1.5 text-muted-foreground transition-opacity',
								draftValue.length > 0
									? 'opacity-100'
									: 'opacity-0 focus-within:opacity-100 sm:group-hover/list:opacity-100'
							)}
						>
							<CirclePlus class="size-3.5 shrink-0 text-muted-foreground/70" strokeWidth={1.75} />
							<input
								type="text"
								bind:this={paperInputRef}
								value={draftValue}
								oninput={(e) => onDraftChange((e.currentTarget as HTMLInputElement).value)}
								placeholder={t('addTaskPlaceholder')}
								onblur={onCommitDraft}
								onkeydown={onDraftKeydown}
								class="h-full w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/75 sm:text-xs"
							/>
						</div>
					</form>

					<PaperLinesFiller class="cursor-text" onclick={() => paperInputRef?.focus()} />
				{/if}
			</div>

			<div
				aria-hidden="true"
				class={cn(
					'fade-bottom-overlay pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t to-transparent',
					isPaper ? 'from-background via-background/80' : 'from-card via-card/80'
				)}
			></div>
		</div>
	</div>

	{#if !isPaper}
		<form onsubmit={onAddTask} class="mt-2 border-t border-border/40 pt-2 print:hidden">
			<div class="flex items-center gap-1.5 rounded-md px-1 py-1 text-muted-foreground transition-colors focus-within:bg-muted/60 focus-within:text-foreground">
				<CirclePlus class="size-3.5 shrink-0 text-muted-foreground/70" strokeWidth={1.75} />
				<input
					type="text"
					value={draftValue}
					oninput={(e) => onDraftChange((e.currentTarget as HTMLInputElement).value)}
					placeholder={t('addTaskPlaceholder')}
					onblur={onCommitDraft}
					onkeydown={onDraftKeydown}
					class="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground/70"
				/>
			</div>
		</form>
	{/if}
</article>
