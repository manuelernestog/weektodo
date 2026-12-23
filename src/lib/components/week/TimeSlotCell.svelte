<script lang="ts">
	import AddKindToggle from '$lib/components/tasks/AddKindToggle.svelte';
	import { t } from '$lib/i18n';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, focusOnMount } from '$lib/utils';

	interface Props {
		dateKey: string;
		hour: number;
		hourHeightPx: number;
		creatingSlot: { dateKey: string; startMinute: number } | null;
		activeSlotTarget: { dateKey: string; startMinute: number } | null;
		newBlockTitle: string;
		variant?: 'desktop' | 'mobile';
		borderClass?: string;
		enableDesktopDrop?: boolean;
		onOpenInput: (event: MouseEvent, hour: number) => void;
		onOpenInputKeyboard: (hour: number) => void;
		onCommitInput: () => void;
		onSubmitInput: (event: SubmitEvent) => void;
		onInputKeydown: (event: KeyboardEvent) => void;
		onTitleChange: (value: string) => void;
		onDragEnter?: (event: DragEvent) => void;
		onDragOver?: (event: DragEvent) => void;
		onDragLeave?: () => void;
		onDrop?: (event: DragEvent) => void;
	}

	let {
		dateKey,
		hour,
		hourHeightPx,
		creatingSlot,
		activeSlotTarget,
		newBlockTitle,
		variant = 'desktop',
		borderClass = '',
		enableDesktopDrop = false,
		onOpenInput,
		onOpenInputKeyboard,
		onCommitInput,
		onSubmitInput,
		onInputKeydown,
		onTitleChange,
		onDragEnter,
		onDragOver,
		onDragLeave,
		onDrop
	}: Props = $props();

	const isCreatingHere = $derived(
		creatingSlot?.dateKey === dateKey && Math.floor(creatingSlot.startMinute / 60) === hour
	);
	const creatingIsBottomHalf = $derived(
		isCreatingHere && creatingSlot!.startMinute % 60 === 30
	);
	const isDragOverHere = $derived(
		activeSlotTarget?.dateKey === dateKey &&
			Math.floor(activeSlotTarget.startMinute / 60) === hour
	);
	const dragOverIsBottomHalf = $derived(
		isDragOverHere && activeSlotTarget!.startMinute % 60 === 30
	);
</script>

<div
	role="button"
	tabindex="-1"
	aria-label={`${dateKey} ${hour}:00`}
	data-drop-slot-date={dateKey}
	data-drop-slot-hour={hour}
	style="height: {hourHeightPx}px;"
	onclick={(e) => onOpenInput(e, hour)}
	onkeydown={(e) => {
		if (!isCreatingHere && (e.key === 'Enter' || e.key === ' ')) {
			e.preventDefault();
			onOpenInputKeyboard(hour);
		}
	}}
	ondragenter={enableDesktopDrop ? onDragEnter : undefined}
	ondragover={enableDesktopDrop ? onDragOver : undefined}
	ondragleave={enableDesktopDrop ? onDragLeave : undefined}
	ondrop={enableDesktopDrop ? onDrop : undefined}
	class={cn(
		'relative transition-colors',
		borderClass,
		!isCreatingHere && 'hover:bg-muted/35',
		isDragOverHere && uiStore.compactBlocks && 'bg-primary/15'
	)}
>
	{#if isDragOverHere && !uiStore.compactBlocks}
		<div
			aria-hidden="true"
			class={cn(
				'pointer-events-none absolute inset-x-0 h-1/2 bg-primary/15 transition-[top]',
				dragOverIsBottomHalf ? 'top-1/2' : 'top-0'
			)}
		></div>
	{/if}
	{#if isCreatingHere}
		<form
			onsubmit={onSubmitInput}
			class={cn(
				uiStore.compactBlocks
					? variant === 'mobile'
						? 'flex h-full items-center px-1 py-0.5'
						: 'px-1 py-0.5'
					: cn(
							'absolute inset-x-0 z-30 px-1 py-0.5',
							variant === 'mobile' && 'flex h-1/2 items-center',
							creatingIsBottomHalf ? 'top-1/2' : 'top-0'
						)
			)}
		>
			<div
				class={cn(
					'flex items-center gap-1.5 rounded bg-background px-1.5 text-muted-foreground',
					variant === 'mobile' ? 'h-full w-full' : uiStore.compactBlocks ? 'h-6' : 'h-5'
				)}
			>
				<AddKindToggle />
				<input
					type="text"
					value={newBlockTitle}
					oninput={(e) => onTitleChange((e.currentTarget as HTMLInputElement).value)}
					placeholder={t(
						uiStore.addKind === 'event' ? 'addEventPlaceholder' : 'addTaskPlaceholder'
					)}
					use:focusOnMount
					onblur={onCommitInput}
					onkeydown={onInputKeydown}
					class={cn(
						'h-full w-full bg-transparent text-foreground outline-none placeholder:text-muted-foreground/75',
						variant === 'mobile' ? 'text-sm' : 'text-xs'
					)}
				/>
			</div>
		</form>
	{/if}
</div>
