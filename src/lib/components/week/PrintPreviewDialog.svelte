<script lang="ts">
	import { setContext } from 'svelte';
	import CalendarDays from 'lucide-svelte/icons/calendar-days';
	import EyeOff from 'lucide-svelte/icons/eye-off';
	import Kanban from 'lucide-svelte/icons/kanban';
	import Minus from 'lucide-svelte/icons/minus';
	import Plus from 'lucide-svelte/icons/plus';
	import Printer from 'lucide-svelte/icons/printer';
	import Rows2 from 'lucide-svelte/icons/rows-2';
	import X from 'lucide-svelte/icons/x';
	import ListsPanel from '$lib/components/lists/ListsPanel.svelte';
	import { Button } from '$lib/components/ui/button';
	import WeekPanel from '$lib/components/week/WeekPanel.svelte';
	import { isTauriRuntime } from '$lib/db';
	import { pushBackLayer } from '$lib/domain/back-navigation';
	import {
		printPreparedView,
		type PrintOrientation,
		type PrintPaperSize
	} from '$lib/domain/print';
	import type { LayoutMode } from '$lib/domain/types';
	import { handleOverlayWindowDrag } from '$lib/domain/window-drag';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	setContext('printPreview', true);

	const isMac =
		typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
	const isMacDesktop = isTauriRuntime() && isMac;

	const PAPER_DIMENSIONS: Record<PrintPaperSize, { w: number; h: number }> = {
		a4: { w: 794, h: 1123 },
		letter: { w: 816, h: 1056 }
	};

	const SCALE_MIN = 60;
	const SCALE_MAX = 120;
	const SCALE_STEP = 5;

	let paperSize = $state<PrintPaperSize>('a4');
	let orientation = $state<PrintOrientation>('landscape');
	let contentScale = $state<number>(90);
	let printLayoutMode = $state<LayoutMode>('split');
	let splitRatio = $state<number>(0.55);
	let hideTasks = $state<boolean>(false);

	let stageWidth = $state<number>(0);
	let stageHeight = $state<number>(0);
	let canvasContentRef = $state<HTMLElement | null>(null);
	let isResizingSplit = $state<boolean>(false);

	$effect(() => {
		if (uiStore.printPreviewOpen) {
			printLayoutMode = uiStore.layoutMode;
			splitRatio = uiStore.splitRatio;
		}
	});

	const showWeek = $derived(printLayoutMode !== 'lists');
	const showBoard = $derived(printLayoutMode !== 'week');

	const pageWidthPx = $derived(
		orientation === 'landscape' ? PAPER_DIMENSIONS[paperSize].h : PAPER_DIMENSIONS[paperSize].w
	);
	const pageHeightPx = $derived(
		orientation === 'landscape' ? PAPER_DIMENSIONS[paperSize].w : PAPER_DIMENSIONS[paperSize].h
	);

	const previewFitScale = $derived.by(() => {
		if (stageWidth <= 0 || stageHeight <= 0) return 0.65;
		const availW = Math.max(200, stageWidth - 48);
		const availH = Math.max(200, stageHeight - 48);
		return Math.min(availW / pageWidthPx, availH / pageHeightPx, 1);
	});

	const activeSpaceLabel = $derived.by(() => {
		if (uiStore.activeSpaceId === null) return t('principalSpace');
		return (
			plannerStore.spaces.find((s) => s.id === uiStore.activeSpaceId)?.title ??
			t('principalSpace')
		);
	});

	const dynamicPageCss = $derived(
		`@page { size: ${paperSize === 'letter' ? 'letter' : 'A4'} ${orientation}; margin: 8mm; }`
	);

	function handleWindowKeydown(event: KeyboardEvent) {
		if (!uiStore.printPreviewOpen) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			uiStore.closePrintPreview();
		}
	}

	$effect(() => {
		if (!uiStore.printPreviewOpen) return;
		return pushBackLayer('print-preview', () => uiStore.closePrintPreview());
	});

	function startSplitResize(event: PointerEvent) {
		event.preventDefault();
		isResizingSplit = true;
	}

	function handlePointerMove(event: PointerEvent) {
		if (!isResizingSplit || !canvasContentRef) return;
		const rect = canvasContentRef.getBoundingClientRect();
		if (rect.height <= 0) return;
		const next = (event.clientY - rect.top) / rect.height;
		splitRatio = Math.min(0.8, Math.max(0.2, next));
	}

	function stopSplitResize() {
		isResizingSplit = false;
	}
</script>

<svelte:window
	onkeydown={handleWindowKeydown}
	onpointermove={handlePointerMove}
	onpointerup={stopSplitResize}
/>

<svelte:head>
	{#if uiStore.printPreviewOpen}
		{@html `<style>${dynamicPageCss}</style>`}
	{/if}
</svelte:head>

{#if uiStore.printPreviewOpen}
	<div
		class={cn(
			'fixed inset-0 z-50 flex flex-col bg-black/45 backdrop-blur-[1px] print:static print:inset-auto print:block print:h-full print:w-full print:overflow-hidden print:bg-transparent print:backdrop-blur-none',
			isResizingSplit && 'select-none'
		)}
		role="dialog"
		aria-modal="true"
		aria-label={t('printPreviewTitle')}
	>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<header
			onmousedown={handleOverlayWindowDrag}
			class={cn(
				'flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-background py-2.5 shadow-xs print:hidden',
				isMacDesktop ? 'pl-[86px] pr-3.5' : 'px-4'
			)}
		>
			<div data-no-drag class="flex flex-wrap items-center gap-2.5">
				<h2 class="text-xs font-semibold">{t('printPreviewTitle')}</h2>

				<div class="inline-flex items-center rounded-lg border bg-muted/40 p-0.5 text-xs">
					<button
						type="button"
						onclick={() => (printLayoutMode = 'week')}
						class={cn(
							'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
							printLayoutMode === 'week'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						<CalendarDays class="size-3" />
						<span>{t('layoutWeek')}</span>
					</button>
					<button
						type="button"
						onclick={() => (printLayoutMode = 'split')}
						class={cn(
							'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
							printLayoutMode === 'split'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						<Rows2 class="size-3" />
						<span>{t('layoutSplit')}</span>
					</button>
					<button
						type="button"
						onclick={() => (printLayoutMode = 'lists')}
						class={cn(
							'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
							printLayoutMode === 'lists'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						<Kanban class="size-3" />
						<span>{t('layoutLists')}</span>
					</button>
				</div>

				<div class="inline-flex items-center rounded-lg border bg-muted/40 p-0.5 text-xs">
					<button
						type="button"
						onclick={() => (orientation = 'landscape')}
						class={cn(
							'rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
							orientation === 'landscape'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						{t('printLandscape')}
					</button>
					<button
						type="button"
						onclick={() => (orientation = 'portrait')}
						class={cn(
							'rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
							orientation === 'portrait'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						{t('printPortrait')}
					</button>
				</div>

				<div class="inline-flex items-center rounded-lg border bg-muted/40 p-0.5 text-xs">
					<button
						type="button"
						onclick={() => (paperSize = 'a4')}
						class={cn(
							'rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
							paperSize === 'a4'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						{t('printPaperA4')}
					</button>
					<button
						type="button"
						onclick={() => (paperSize = 'letter')}
						class={cn(
							'rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
							paperSize === 'letter'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						{t('printPaperLetter')}
					</button>
				</div>

				<div class="inline-flex items-center gap-1 rounded-lg border bg-muted/40 p-0.5">
					<span class="pl-1.5 text-[11px] text-muted-foreground">{t('printScale')}</span>
					<button
						type="button"
						aria-label={t('zoomOut')}
						disabled={contentScale <= SCALE_MIN}
						onclick={() => (contentScale = Math.max(SCALE_MIN, contentScale - SCALE_STEP))}
						class="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40 cursor-pointer"
					>
						<Minus class="size-3" />
					</button>
					<button
						type="button"
						onclick={() => (contentScale = 90)}
						class="min-w-[2.5rem] rounded-md px-1 py-0.5 text-center font-mono text-[11px] font-medium tabular-nums hover:bg-background cursor-pointer"
					>
						{contentScale}%
					</button>
					<button
						type="button"
						aria-label={t('zoomIn')}
						disabled={contentScale >= SCALE_MAX}
						onclick={() => (contentScale = Math.min(SCALE_MAX, contentScale + SCALE_STEP))}
						class="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40 cursor-pointer"
					>
						<Plus class="size-3" />
					</button>
				</div>

				<button
					type="button"
					aria-pressed={hideTasks}
					onclick={() => (hideTasks = !hideTasks)}
					class={cn(
						'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer',
						hideTasks
							? 'border-foreground/30 bg-foreground text-background shadow-xs'
							: 'bg-muted/40 text-muted-foreground hover:text-foreground'
					)}
				>
					<EyeOff class="size-3" />
					<span>{t('printHideTasks')}</span>
				</button>
			</div>

			<div data-no-drag class="flex items-center gap-2">
				<Button
					size="sm"
					class="h-7 gap-1.5 px-3 text-xs"
					onclick={() => void printPreparedView(orientation)}
				>
					<Printer class="size-3.5" />
					<span>{t('printAction')}</span>
				</Button>
				<Button
					variant="ghost"
					size="icon"
					class="size-7"
					aria-label={t('close')}
					onclick={() => uiStore.closePrintPreview()}
				>
					<X class="size-4" />
				</Button>
			</div>
		</header>

		<div
			bind:clientWidth={stageWidth}
			bind:clientHeight={stageHeight}
			class="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-neutral-200/80 p-6 dark:bg-neutral-900/90 print:block print:h-full print:w-full print:overflow-hidden print:bg-transparent print:p-0"
		>
			<div
				class="print-paper-frame shrink-0 overflow-hidden rounded-sm bg-white shadow-2xl ring-1 ring-black/10 print:rounded-none print:shadow-none print:ring-0"
				style="width: {pageWidthPx * previewFitScale}px; height: {pageHeightPx * previewFitScale}px;"
			>
				<div
					class={cn(
						'print-paper-box print-canvas flex flex-col overflow-hidden bg-white select-none',
						hideTasks && 'print-hide-tasks'
					)}
					style="width: {pageWidthPx}px; height: {pageHeightPx}px; --preview-scale: {previewFitScale};"
				>
					<div
						class="flex min-h-0 flex-1 flex-col"
						style="zoom: {contentScale}%;"
					>
						<div class="flex shrink-0 items-baseline justify-between border-b border-neutral-200 px-5 pt-3 pb-1.5">
							<div class="flex items-baseline gap-2.5">
								<span class="text-sm font-semibold tracking-tight text-neutral-900">{t('appName')}</span>
								{#if showWeek}
									<span class="text-xs font-medium text-neutral-500">{plannerStore.weekRangeLabel}</span>
								{/if}
							</div>
							{#if showBoard}
								<span class="text-xs text-neutral-500">
									{t('layoutLists')} · {activeSpaceLabel}
								</span>
							{/if}
						</div>

						<div bind:this={canvasContentRef} class="flex min-h-0 flex-1 flex-col">
							{#if showWeek && showBoard}
								<div
									class="pointer-events-none min-h-0 flex flex-col"
									style="flex: 0 0 {splitRatio * 100}%;"
								>
									<WeekPanel mode={uiStore.weekViewMode} />
								</div>
								<div
									role="separator"
									aria-orientation="horizontal"
									aria-label={t('resizePanels')}
									onpointerdown={startSplitResize}
									ondblclick={() => (splitRatio = 0.5)}
									class="group flex h-3 shrink-0 cursor-row-resize items-center justify-center px-5 print:hidden"
								>
									<span
										class={cn(
											'h-0.5 w-full rounded-full bg-neutral-200 transition-colors group-hover:bg-neutral-400',
											isResizingSplit && 'bg-neutral-600'
										)}
									></span>
								</div>
								<div class="pointer-events-none min-h-0 flex-1 flex flex-col">
									<ListsPanel />
								</div>
							{:else if showWeek}
								<div class="pointer-events-none min-h-0 flex-1 flex flex-col">
									<WeekPanel mode={uiStore.weekViewMode} />
								</div>
							{:else if showBoard}
								<div class="pointer-events-none min-h-0 flex-1 flex flex-col">
									<ListsPanel />
								</div>
							{/if}
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>
{/if}
