<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import ArrowRight from 'lucide-svelte/icons/arrow-right';
	import Check from 'lucide-svelte/icons/check';
	import X from 'lucide-svelte/icons/x';
	import { onDestroy, tick } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import { pushBackLayer } from '$lib/domain/back-navigation';
	import {
		cleanupTourSampleData,
		ensureTourSampleData,
		type TourSampleHandle
	} from '$lib/domain/onboarding-sample';
	import type { LayoutMode, WeekViewMode } from '$lib/domain/types';
	import { i18n, t, type TranslationKey } from '$lib/i18n';
	import { uiStore, type MobileTab } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	interface TourStepDef {
		id: string;
		titleKey: TranslationKey;
		descKey: TranslationKey;
		targets: string[];
		unionTargets?: string[];
		prepare?: (focusTaskId: string | null) => void;
	}

	const STEPS: TourStepDef[] = [
		{
			id: 'planner',
			titleKey: 'tourStep1Title',
			descKey: 'tourStep1Desc',
			targets: ['[data-tour="week-panel"]'],
			prepare: () => {
				uiStore.closeTaskDetail();
				uiStore.tourForceAddVisible = false;
				uiStore.tourOpenDropdown = null;
				uiStore.setWeekViewMode('list');
				uiStore.setLayoutMode('split');
				uiStore.setMobileTab('week');
			}
		},
		{
			id: 'board',
			titleKey: 'tourStep2Title',
			descKey: 'tourStep2Desc',
			targets: ['[data-tour="lists-panel"]'],
			prepare: () => {
				uiStore.closeTaskDetail();
				uiStore.tourForceAddVisible = false;
				uiStore.tourOpenDropdown = null;
				uiStore.setLayoutMode('split');
				uiStore.setMobileTab('lists');
			}
		},
		{
			id: 'create-task',
			titleKey: 'tourStep3Title',
			descKey: 'tourStep3Desc',
			targets: ['[data-tour="week-add-row"]', '[data-tour="add-kind"]', '[data-tour="week-panel"]'],
			prepare: () => {
				uiStore.closeTaskDetail();
				uiStore.tourOpenDropdown = null;
				uiStore.tourForceAddVisible = true;
				uiStore.setWeekViewMode('list');
				uiStore.setLayoutMode('split');
				uiStore.setMobileTab('week');
			}
		},
		{
			id: 'task-details',
			titleKey: 'tourStep4Title',
			descKey: 'tourStep4Desc',
			targets: ['[data-tour="task-detail-sheet"]', '[data-tour="week-panel"]'],
			prepare: (focusTaskId) => {
				uiStore.tourForceAddVisible = false;
				uiStore.tourOpenDropdown = null;
				if (focusTaskId) {
					uiStore.openTaskDetail(focusTaskId);
				}
			}
		},
		{
			id: 'boards-menu',
			titleKey: 'tourStep5Title',
			descKey: 'tourStep5Desc',
			unionTargets: ['[data-tour="nav-board"]', '[data-tour="board-menu"]'],
			targets: ['[data-tour="mobile-nav"]'],
			prepare: () => {
				uiStore.closeTaskDetail();
				uiStore.tourForceAddVisible = false;
				uiStore.setMobileTab('lists');
				uiStore.tourOpenDropdown = 'board';
			}
		},
		{
			id: 'time-blocks',
			titleKey: 'tourStep6Title',
			descKey: 'tourStep6Desc',
			unionTargets: ['[data-tour="nav-planner"]', '[data-tour="planner-menu"]'],
			targets: ['[data-tour="week-blocks"]', '[data-tour="mobile-nav"]'],
			prepare: () => {
				uiStore.closeTaskDetail();
				uiStore.tourForceAddVisible = false;
				uiStore.setWeekViewMode('blocks');
				uiStore.setMobileTab('week');
				uiStore.tourOpenDropdown = 'planner';
			}
		},
		{
			id: 'search-ai',
			titleKey: 'tourStep7Title',
			descKey: 'tourStep7Desc',
			targets: ['[data-tour="nav-search-ai"]', '[data-tour="nav-search"]'],
			prepare: () => {
				uiStore.closeTaskDetail();
				uiStore.tourForceAddVisible = false;
				uiStore.tourOpenDropdown = null;
			}
		},
		{
			id: 'more-menu',
			titleKey: 'tourStep8Title',
			descKey: 'tourStep8Desc',
			targets: ['[data-tour="nav-more"]'],
			prepare: () => {
				uiStore.closeTaskDetail();
				uiStore.tourForceAddVisible = false;
				uiStore.tourOpenDropdown = null;
			}
		}
	];

	interface RectBox {
		top: number;
		left: number;
		width: number;
		height: number;
	}

	let spotlightRect = $state<RectBox | null>(null);
	let cardEl = $state<HTMLElement | null>(null);
	let cardStyle = $state<string>('');
	let tourInitialized = false;
	let sampleHandle: TourSampleHandle | null = null;
	let positionTimers: ReturnType<typeof setTimeout>[] = [];

	function clearPositionTimers() {
		for (const timer of positionTimers) {
			clearTimeout(timer);
		}
		positionTimers = [];
	}

	onDestroy(clearPositionTimers);
	let focusTaskId = $state<string | null>(null);
	let savedViewState: {
		layoutMode: LayoutMode;
		weekViewMode: WeekViewMode;
		mobileTab: MobileTab;
	} | null = null;

	const currentIndex = $derived(Math.min(Math.max(0, uiStore.tourStep), STEPS.length - 1));
	const currentStep = $derived(STEPS[currentIndex]);
	const isFirst = $derived(currentIndex === 0);
	const isLast = $derived(currentIndex === STEPS.length - 1);

	function findVisibleTarget(selectors: string[]): HTMLElement | null {
		for (const selector of selectors) {
			const nodes = document.querySelectorAll<HTMLElement>(selector);
			for (const el of nodes) {
				const rect = el.getBoundingClientRect();
				if (rect.width > 0 && rect.height > 0) {
					return el;
				}
			}
		}
		return null;
	}

	function findTargetRect(step: TourStepDef): RectBox | null {
		if (step.unionTargets && step.unionTargets.length > 0) {
			const rects: DOMRect[] = [];
			for (const selector of step.unionTargets) {
				const el = findVisibleTarget([selector]);
				if (el) {
					rects.push(el.getBoundingClientRect());
				}
			}
			if (rects.length > 0) {
				const left = Math.min(...rects.map((r) => r.left));
				const top = Math.min(...rects.map((r) => r.top));
				const right = Math.max(...rects.map((r) => r.right));
				const bottom = Math.max(...rects.map((r) => r.bottom));
				return {
					top,
					left,
					width: right - left,
					height: bottom - top
				};
			}
		}
		const target = findVisibleTarget(step.targets);
		if (!target) return null;
		const rect = target.getBoundingClientRect();
		return {
			top: rect.top,
			left: rect.left,
			width: rect.width,
			height: rect.height
		};
	}

	function updatePosition() {
		if (!uiStore.tourOpen || typeof window === 'undefined') return;
		const rect = findTargetRect(currentStep);
		if (!rect) {
			spotlightRect = null;
			cardStyle = '';
			return;
		}
		const pad = 6;
		const box: RectBox = {
			top: Math.max(4, rect.top - pad),
			left: Math.max(4, rect.left - pad),
			width: Math.min(window.innerWidth - 8, rect.width + pad * 2),
			height: Math.min(window.innerHeight - 8, rect.height + pad * 2)
		};
		spotlightRect = box;

		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const cardWidth = Math.min(352, vw - 24);
		const cardHeight = cardEl?.offsetHeight || 200;
		const gap = 12;

		let left = box.left + box.width / 2 - cardWidth / 2;
		left = Math.max(12, Math.min(vw - cardWidth - 12, left));

		let top: number;
		const spaceBelow = vh - (box.top + box.height);
		const spaceAbove = box.top;
		const spaceRight = vw - (box.left + box.width);
		const spaceLeft = box.left;

		if (spaceBelow >= cardHeight + gap + 12) {
			top = box.top + box.height + gap;
		} else if (spaceAbove >= cardHeight + gap + 12) {
			top = box.top - cardHeight - gap;
		} else if (spaceRight >= cardWidth + gap + 12) {
			left = box.left + box.width + gap;
			top = Math.max(12, Math.min(vh - cardHeight - 12, box.top + box.height / 2 - cardHeight / 2));
		} else if (spaceLeft >= cardWidth + gap + 12) {
			left = box.left - cardWidth - gap;
			top = Math.max(12, Math.min(vh - cardHeight - 12, box.top + box.height / 2 - cardHeight / 2));
		} else {
			top = Math.max(12, vh - cardHeight - 16);
		}

		cardStyle = `top: ${Math.round(top)}px; left: ${Math.round(left)}px; width: ${Math.round(cardWidth)}px;`;
	}

	async function restoreAndClose() {
		uiStore.closeTaskDetail();
		uiStore.tourForceAddVisible = false;
		uiStore.tourOpenDropdown = null;
		if (savedViewState) {
			uiStore.setLayoutMode(savedViewState.layoutMode);
			uiStore.setWeekViewMode(savedViewState.weekViewMode);
			uiStore.setMobileTab(savedViewState.mobileTab);
			savedViewState = null;
		}
		const handleToClean = sampleHandle;
		sampleHandle = null;
		focusTaskId = null;
		tourInitialized = false;
		uiStore.closeTour();
		await cleanupTourSampleData(handleToClean);
	}

	function goPrev() {
		if (!isFirst) {
			uiStore.setTourStep(currentIndex - 1);
		}
	}

	function goNext() {
		if (isLast) {
			void restoreAndClose();
		} else {
			uiStore.setTourStep(currentIndex + 1);
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (!uiStore.tourOpen) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			void restoreAndClose();
		} else if (event.key === 'ArrowRight') {
			event.preventDefault();
			goNext();
		} else if (event.key === 'ArrowLeft') {
			event.preventDefault();
			goPrev();
		}
	}

	$effect(() => {
		if (!uiStore.tourOpen) return;
		return pushBackLayer('interactive-tour', () => {
			void restoreAndClose();
		});
	});

	function schedulePositionUpdates() {
		clearPositionTimers();
		void tick().then(() => {
			requestAnimationFrame(() => {
				updatePosition();
				const target = findVisibleTarget(currentStep.unionTargets ?? currentStep.targets);
				const animations = target?.getAnimations?.() ?? [];
				if (animations.length > 0) {
					void Promise.allSettled(animations.map((a) => a.finished)).then(() => {
						if (uiStore.tourOpen) updatePosition();
					});
				}
				for (const delay of [80, 280]) {
					positionTimers.push(
						setTimeout(() => {
							updatePosition();
						}, delay)
					);
				}
			});
		});
	}

	$effect(() => {
		const open = uiStore.tourOpen;
		const step = currentStep;

		if (!open) {
			clearPositionTimers();
			spotlightRect = null;
			savedViewState = null;
			tourInitialized = false;
			return;
		}

		if (!tourInitialized) {
			tourInitialized = true;
			savedViewState = {
				layoutMode: uiStore.layoutMode,
				weekViewMode: uiStore.weekViewMode,
				mobileTab: uiStore.mobileTab
			};
			void ensureTourSampleData(i18n.locale).then((res) => {
				sampleHandle = res.sample;
				focusTaskId = res.focusTaskId;
				step.prepare?.(focusTaskId);
				schedulePositionUpdates();
			});
			return;
		}

		step.prepare?.(focusTaskId);
		schedulePositionUpdates();
	});
</script>

<svelte:window
	onkeydown={handleWindowKeydown}
	onresize={updatePosition}
	onscroll={updatePosition}
/>

{#if uiStore.tourOpen}
	<div class="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-step-title">
		{#if spotlightRect}
			<div class="fixed inset-0 bg-transparent"></div>
			<div
				class="pointer-events-none fixed rounded-xl ring-2 ring-primary/85 transition-all duration-200 ease-out"
				style="top: {spotlightRect.top}px; left: {spotlightRect.left}px; width: {spotlightRect.width}px; height: {spotlightRect.height}px; box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.48);"
			></div>
		{:else}
			<div class="fixed inset-0 bg-black/48"></div>
		{/if}

		<div
			bind:this={cardEl}
			class={cn(
				'fixed z-10 flex flex-col gap-3 rounded-2xl border bg-card p-4 text-card-foreground shadow-2xl transition-all duration-200 ease-out',
				!spotlightRect && 'left-1/2 top-1/2 w-[min(22rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2'
			)}
			style={spotlightRect ? cardStyle : undefined}
		>
			<div class="flex items-center justify-between gap-2">
				<span class="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
					{t('quickGuide')} · {currentIndex + 1}/{STEPS.length}
				</span>
				<button
					type="button"
					onclick={() => void restoreAndClose()}
					class="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
					aria-label={t('tourClose')}
					title={t('tourClose')}
				>
					<X class="size-3.5" />
				</button>
			</div>

			<div class="space-y-1">
				<h3 id="tour-step-title" class="text-sm font-semibold leading-snug">
					{t(currentStep.titleKey)}
				</h3>
				<p class="text-xs leading-relaxed text-muted-foreground">
					{t(currentStep.descKey)}
				</p>
			</div>

			<div class="flex items-center justify-between gap-2 pt-1">
				<button
					type="button"
					onclick={() => void restoreAndClose()}
					class="text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
				>
					{t('tourSkip')}
				</button>

				<div class="flex items-center gap-1.5">
					{#if !isFirst}
						<Button
							type="button"
							variant="ghost"
							size="sm"
							class="h-7 gap-1 px-2 text-xs"
							onclick={goPrev}
						>
							<ArrowLeft class="size-3" />
							<span>{t('onboardingBack')}</span>
						</Button>
					{/if}
					<Button
						type="button"
						size="sm"
						class="h-7 gap-1 px-2.5 text-xs"
						onclick={goNext}
					>
						{#if isLast}
							<Check class="size-3" />
							<span>{t('tourFinish')}</span>
						{:else}
							<span>{t('onboardingNext')}</span>
							<ArrowRight class="size-3" />
						{/if}
					</Button>
				</div>
			</div>
		</div>
	</div>
{/if}
