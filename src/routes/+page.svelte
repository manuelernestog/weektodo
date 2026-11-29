<script lang="ts">
	import { LogicalPosition } from '@tauri-apps/api/dpi';
	import { getCurrentWindow } from '@tauri-apps/api/window';
	import CalendarDays from 'lucide-svelte/icons/calendar-days';
	import Check from 'lucide-svelte/icons/check';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Columns3 from 'lucide-svelte/icons/columns-3';
	import ListChecks from 'lucide-svelte/icons/list-checks';
	import ListTodo from 'lucide-svelte/icons/list-todo';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import Search from 'lucide-svelte/icons/search';
	import Settings from 'lucide-svelte/icons/settings';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import { onMount } from 'svelte';
	import { mcpStore } from '$lib/ai/mcp.svelte';
	import AiAssistantDrawer from '$lib/components/ai/AiAssistantDrawer.svelte';
	import FocusDrawer from '$lib/components/lists/FocusDrawer.svelte';
	import ListsPanel from '$lib/components/lists/ListsPanel.svelte';
	import SearchCommandDialog from '$lib/components/search/SearchCommandDialog.svelte';
	import SettingsSheet from '$lib/components/settings/SettingsSheet.svelte';
	import RecurringDeleteDialog from '$lib/components/tasks/RecurringDeleteDialog.svelte';
	import TaskDetailSheet from '$lib/components/tasks/TaskDetailSheet.svelte';
	import { Button } from '$lib/components/ui/button';
	import ToastHost from '$lib/components/ui/toast/ToastHost.svelte';
	import WeekDatePicker from '$lib/components/week/WeekDatePicker.svelte';
	import WeekPanel from '$lib/components/week/WeekPanel.svelte';
	import { isTauriRuntime } from '$lib/db';
	import { todayDateKey } from '$lib/domain/dates';
	import { checkDueReminders, sendTaskReminder } from '$lib/domain/notifications';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { syncStore } from '$lib/stores/sync.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	const isMacDesktop =
		typeof navigator !== 'undefined' &&
		isTauriRuntime() &&
		/Mac/i.test(navigator.platform || navigator.userAgent);
	const pillClass =
		'inline-flex items-center rounded-full border border-border/40 bg-background shadow-[0_3px_14px_rgba(0,0,0,0.08),0_1px_3px_rgba(0,0,0,0.04)] dark:border-border/55 dark:bg-card dark:shadow-[0_4px_18px_rgba(0,0,0,0.45),0_1px_3px_rgba(0,0,0,0.25)]';

	let splitContainer = $state<HTMLElement | null>(null);
	let isResizing = $state(false);
	let plannerMenuOpen = $state(false);
	let plannerMenuContainer = $state<HTMLElement | null>(null);
	const notifiedReminderKeys = new Set<string>();

	function dismissAppSplash() {
		const splash = document.getElementById('app-splash');
		if (!splash || splash.dataset.dismissed === 'true') return;
		splash.dataset.dismissed = 'true';
		requestAnimationFrame(() => {
			splash.classList.add('is-hidden');
			const remove = () => splash.remove();
			splash.addEventListener('transitionend', remove, { once: true });
			setTimeout(remove, 320);
		});
	}

	onMount(() => {
		void plannerStore
			.init()
			.then(async () => {
				dismissAppSplash();
				if (uiStore.startupSummaryNotification) {
					const todayPendingCount = plannerStore
						.getRootTasksForDay(todayDateKey())
						.filter((task) => !task.completed && !task.isSkipped).length;
					if (todayPendingCount > 0) {
						const body =
							todayPendingCount === 1
								? t('todaySummarySingle')
								: t('todaySummaryPlural').replace('{count}', String(todayPendingCount));
						await sendTaskReminder('WeekToDo', body);
					}
				}
				await checkDueReminders(plannerStore.weekTasks, notifiedReminderKeys);
				await syncStore.init(async () => {
					await Promise.all([plannerStore.refreshSpaces(), plannerStore.refreshAllTaskViews()]);
				});
				await mcpStore.init();
			})
			.catch(() => {
				dismissAppSplash();
			});
		const timer = setInterval(() => {
			void checkDueReminders(plannerStore.weekTasks, notifiedReminderKeys);
		}, 30_000);
		const syncTimer = setInterval(() => {
			if (syncStore.enabled) {
				void syncStore.syncNow();
			}
		}, 120_000);
		return () => {
			clearInterval(timer);
			clearInterval(syncTimer);
			mcpStore.destroy();
		};
	});

	function isEditableElement(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		const tag = target.tagName;
		return (
			tag === 'INPUT' ||
			tag === 'TEXTAREA' ||
			tag === 'SELECT' ||
			target.isContentEditable
		);
	}

	function handleGlobalKeydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
			event.preventDefault();
			uiStore.toggleSearch();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'j') {
			event.preventDefault();
			uiStore.toggleAi();
			return;
		}
		if (event.ctrlKey || event.metaKey) return;
		if (
			uiStore.selectedTaskId !== null ||
			uiStore.settingsOpen ||
			uiStore.searchOpen ||
			uiStore.aiOpen
		) {
			return;
		}
		if (isEditableElement(event.target)) return;

		if (event.altKey && event.key === 'ArrowLeft') {
			event.preventDefault();
			void plannerStore.prevWeek();
			return;
		}
		if (event.altKey && event.key === 'ArrowRight') {
			event.preventDefault();
			void plannerStore.nextWeek();
			return;
		}
		if (event.altKey) return;

		if (event.key === '1') {
			uiStore.setLayoutMode('week');
		} else if (event.key === '2') {
			uiStore.setLayoutMode('split');
		} else if (event.key === '3') {
			uiStore.setLayoutMode('lists');
		} else if (event.key === 'v' || event.key === 'V') {
			uiStore.setWeekViewMode(uiStore.weekViewMode === 'list' ? 'blocks' : 'list');
		} else if (event.key === 't' || event.key === 'T') {
			void plannerStore.goToToday();
		} else if (event.key === '/') {
			event.preventDefault();
			uiStore.openSearch();
		}
	}

	function startSplitResize(event: PointerEvent) {
		event.preventDefault();
		isResizing = true;
	}

	function handlePointerMove(event: PointerEvent) {
		if (!isResizing || !splitContainer) return;
		const rect = splitContainer.getBoundingClientRect();
		if (rect.height <= 0) return;
		const ratio = (event.clientY - rect.top) / rect.height;
		uiStore.setSplitRatio(ratio);
	}

	function stopSplitResize() {
		isResizing = false;
	}

	function handleWindowClick(event: MouseEvent) {
		if (
			plannerMenuOpen &&
			plannerMenuContainer &&
			!plannerMenuContainer.contains(event.target as Node | null)
		) {
			plannerMenuOpen = false;
		}
	}

	function handleHeaderMouseDown(e: MouseEvent) {
		if (!isTauriRuntime() || e.button !== 0) return;
		const target = e.target as HTMLElement | null;
		if (
			target?.closest(
				'button, a, input, select, textarea, [role="button"], [role="menuitem"], [role="menu"], [data-no-drag]'
			)
		) {
			return;
		}
		e.preventDefault();

		const win = getCurrentWindow();
		if (e.detail === 2) {
			void win.toggleMaximize();
			return;
		}

		let pointerUp = false;
		const onEarlyUp = () => {
			pointerUp = true;
		};
		window.addEventListener('mouseup', onEarlyUp, { once: true });

		void (async () => {
			try {
				const maximized = await win.isMaximized();
				window.removeEventListener('mouseup', onEarlyUp);
				if (pointerUp) return;

				if (!maximized) {
					await win.startDragging();
					return;
				}

				const startX = e.clientX;
				const startY = e.clientY;
				const ratioX = Math.min(0.9, Math.max(0.1, startX / Math.max(1, window.innerWidth)));

				const cleanup = () => {
					window.removeEventListener('mousemove', onMouseMove);
					window.removeEventListener('mouseup', cleanup);
					window.removeEventListener('blur', cleanup);
				};

				const onMouseMove = (moveEvent: MouseEvent) => {
					if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4) {
						return;
					}
					cleanup();
					void (async () => {
						try {
							await win.unmaximize();
							const [scale, size] = await Promise.all([win.scaleFactor(), win.outerSize()]);
							const logicalWidth = size.width / scale;
							const targetX = Math.round(moveEvent.screenX - logicalWidth * ratioX);
							const targetY = Math.round(moveEvent.screenY - startY);
							await win.setPosition(new LogicalPosition(targetX, targetY));
							await win.startDragging();
						} catch {
							// Ignorar errores de ventana si el usuario soltó rápido
						}
					})();
				};

				window.addEventListener('mousemove', onMouseMove);
				window.addEventListener('mouseup', cleanup);
				window.addEventListener('blur', cleanup);
			} catch {
				window.removeEventListener('mouseup', onEarlyUp);
			}
		})();
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && plannerMenuOpen) {
			plannerMenuOpen = false;
		}
		handleGlobalKeydown(e);
	}}
	onfocus={() => {
		if (syncStore.enabled) {
			void syncStore.syncNow();
		}
	}}
	onclick={handleWindowClick}
	onpointermove={handlePointerMove}
	onpointerup={stopSplitResize}
/>

<div class={cn('flex h-dvh flex-col overflow-hidden bg-background', isResizing && 'select-none')}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<header
		onmousedown={handleHeaderMouseDown}
		class={cn(
			'flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border/35 bg-background sm:grid sm:h-[52px] sm:grid-cols-[1fr_auto_1fr]',
			isMacDesktop ? 'pl-[86px] pr-3.5' : 'px-3 sm:px-4'
		)}
	>
		<!-- Izquierda: Marca (no macOS) + Navegación de semana (< | Hoy | >) + Mini calendario en pills -->
		<div class="flex min-w-0 items-center gap-1.5">
			{#if !isMacDesktop}
				<span class="mr-1 text-sm font-semibold tracking-tight">{t('appName')}</span>
			{/if}

			<div data-no-drag class={cn(pillClass, 'p-0.5')}>
				<Button
					variant="ghost"
					size="icon"
					class="size-7 rounded-full text-foreground/80 hover:bg-muted/70 hover:text-foreground"
					aria-label={t('prevWeek')}
					onclick={() => void plannerStore.prevWeek()}
				>
					<ChevronLeft class="size-3.5" />
				</Button>
				<span class="hidden h-3.5 w-px bg-border/50 md:block"></span>
				<Button
					variant="ghost"
					size="sm"
					class="hidden h-7 rounded-full px-2.5 text-xs font-medium text-foreground/85 hover:bg-muted/70 hover:text-foreground md:inline-flex"
					onclick={() => void plannerStore.goToToday()}
				>
					{t('today')}
				</Button>
				<span class="h-3.5 w-px bg-border/50"></span>
				<Button
					variant="ghost"
					size="icon"
					class="size-7 rounded-full text-foreground/80 hover:bg-muted/70 hover:text-foreground"
					aria-label={t('nextWeek')}
					onclick={() => void plannerStore.nextWeek()}
				>
					<ChevronRight class="size-3.5" />
				</Button>
			</div>

			<div data-no-drag class={cn(pillClass, 'p-0.5')}>
				<WeekDatePicker />
			</div>
		</div>

		<!-- Centro (Desktop): Planificador (con dropdown Lista/Bloques) + Tablero en pill flotante -->
		<div data-no-drag class={cn(pillClass, 'hidden justify-self-center gap-0.5 p-0.5 sm:inline-flex')}>
			<div bind:this={plannerMenuContainer} class="relative inline-flex items-center">
				<div
					class={cn(
						'inline-flex items-center rounded-full transition-colors',
						uiStore.showPlanner
							? 'bg-muted text-foreground'
							: 'text-muted-foreground hover:bg-muted/55 hover:text-foreground'
					)}
				>
					<Button
						variant="ghost"
						size="sm"
						class={cn(
							'h-7 gap-1.5 rounded-l-full rounded-r-none px-2.5 text-xs hover:bg-transparent',
							uiStore.showPlanner
								? 'font-medium text-foreground hover:text-foreground'
								: 'text-muted-foreground hover:text-foreground'
						)}
						onclick={() => uiStore.togglePlanner()}
					>
						<CalendarDays class="size-3.5" />
						{t('layoutWeek')}
					</Button>
					<span
						class={cn(
							'h-3.5 w-px',
							uiStore.showPlanner ? 'bg-border/70' : 'bg-border/45'
						)}
					></span>
					<Button
						variant="ghost"
						size="sm"
						aria-label={t('plannerView')}
						aria-expanded={plannerMenuOpen}
						class={cn(
							'h-7 rounded-l-none rounded-r-full px-1.5 text-xs hover:bg-transparent',
							uiStore.showPlanner
								? 'font-medium text-foreground hover:text-foreground'
								: 'text-muted-foreground hover:text-foreground'
						)}
						onclick={(e) => {
							e.stopPropagation();
							plannerMenuOpen = !plannerMenuOpen;
						}}
					>
						<ChevronDown class="size-3 opacity-75" />
					</Button>
				</div>

				{#if plannerMenuOpen}
					<div
						role="menu"
						class="absolute left-0 top-full z-40 mt-2 w-36 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
					>
						<button
							type="button"
							role="menuitem"
							onclick={() => {
								uiStore.setWeekViewMode('list');
								plannerMenuOpen = false;
							}}
							class={cn(
								'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-accent cursor-pointer',
								uiStore.weekViewMode === 'list' && 'font-medium'
							)}
						>
							<span class="flex items-center gap-2">
								<ListTodo class="size-3.5 text-muted-foreground" />
								{t('viewList')}
							</span>
							{#if uiStore.weekViewMode === 'list'}
								<Check class="size-3.5 text-primary" />
							{/if}
						</button>
						<button
							type="button"
							role="menuitem"
							onclick={() => {
								uiStore.setWeekViewMode('blocks');
								plannerMenuOpen = false;
							}}
							class={cn(
								'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-accent cursor-pointer',
								uiStore.weekViewMode === 'blocks' && 'font-medium'
							)}
						>
							<span class="flex items-center gap-2">
								<Columns3 class="size-3.5 text-muted-foreground" />
								{t('viewBlocks')}
							</span>
							{#if uiStore.weekViewMode === 'blocks'}
								<Check class="size-3.5 text-primary" />
							{/if}
						</button>
					</div>
				{/if}
			</div>

			<Button
				variant="ghost"
				size="sm"
				class={cn(
					'h-7 gap-1.5 rounded-full px-2.5 text-xs',
					uiStore.showBoard
						? 'bg-muted font-medium text-foreground hover:bg-muted/85 hover:text-foreground'
						: 'text-muted-foreground hover:bg-muted/55 hover:text-foreground'
				)}
				onclick={() => uiStore.toggleBoard()}
			>
				<ListChecks class="size-3.5" />
				{t('layoutLists')}
			</Button>
		</div>

		<!-- Derecha: Rollover + Toggle vista Mobile + Buscador/IA/Ajustes en pill flotante -->
		<div class="flex items-center gap-1.5 justify-self-end">
			{#if plannerStore.overdueCount > 0}
				<Button
					variant="ghost"
					size="sm"
					class={cn(pillClass, 'h-8 px-2.5 text-xs hover:bg-muted/70')}
					title={t('rolloverTitle')}
					onclick={() => void plannerStore.rolloverOverdue()}
				>
					<RotateCcw class="size-3" />
					<span>{plannerStore.overdueCount}</span>
					<span class="hidden lg:inline">{t('toToday')}</span>
				</Button>
			{/if}

			{#if uiStore.mobileTab === 'week'}
				<Button
					variant="ghost"
					size="sm"
					class={cn(pillClass, 'h-8 px-2.5 text-xs hover:bg-muted/70 sm:hidden')}
					aria-label={t('plannerView')}
					onclick={() =>
						uiStore.setWeekViewMode(uiStore.weekViewMode === 'list' ? 'blocks' : 'list')}
				>
					{#if uiStore.weekViewMode === 'list'}
						<ListTodo class="size-3.5" />
						<span>{t('viewList')}</span>
					{:else}
						<Columns3 class="size-3.5" />
						<span>{t('viewBlocks')}</span>
					{/if}
				</Button>
			{/if}

			<div data-no-drag class={cn(pillClass, 'gap-0.5 p-0.5')}>
				<Button
					variant="ghost"
					size="icon"
					class="size-7 rounded-full text-foreground/80 hover:bg-muted/70 hover:text-foreground"
					aria-label={t('search')}
					title={`${t('search')} (⌘K)`}
					onclick={() => uiStore.openSearch()}
				>
					<Search class="size-3.5" />
				</Button>

				<Button
					variant="ghost"
					size="icon"
					class="size-7 rounded-full text-foreground/80 hover:bg-muted/70 hover:text-foreground"
					aria-label={t('aiAssistant')}
					title={`${t('aiAssistant')} (⌘J)`}
					onclick={() => uiStore.toggleAi()}
				>
					<Sparkles class="size-3.5" />
				</Button>

				<Button
					variant="ghost"
					size="icon"
					class="size-7 rounded-full text-foreground/80 hover:bg-muted/70 hover:text-foreground"
					aria-label={t('settings')}
					title={t('settings')}
					onclick={() => uiStore.openSettings()}
				>
					<Settings class="size-3.5" />
				</Button>
			</div>
		</div>
	</header>

	<!-- Desktop: 3 modos de layout -->
	<main bind:this={splitContainer} class="hidden min-h-0 flex-1 flex-col sm:flex">
		{#if uiStore.layoutMode === 'week'}
			<div class="min-h-0 flex-1">
				<WeekPanel mode={uiStore.weekViewMode} />
			</div>
		{:else if uiStore.layoutMode === 'lists'}
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{:else}
			<div class="min-h-0" style="flex: 0 0 {uiStore.splitRatio * 100}%">
				<WeekPanel mode={uiStore.weekViewMode} />
			</div>
			<div
				role="separator"
				aria-orientation="horizontal"
				aria-label="Redimensionar paneles"
				onpointerdown={startSplitResize}
				class={cn(
					'group flex h-1.5 shrink-0 cursor-row-resize items-center justify-center border-y bg-muted/40 transition-colors hover:bg-primary/20',
					isResizing && 'bg-primary/25'
				)}
			>
				<span class="h-0.5 w-8 rounded-full bg-border transition-colors group-hover:bg-primary/50"></span>
			</div>
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{/if}
	</main>

	<!-- Mobile: pestaña única + barra inferior -->
	<main class="flex min-h-0 flex-1 flex-col sm:hidden">
		{#if uiStore.mobileTab === 'week'}
			<div class="min-h-0 flex-1">
				<WeekPanel mode={uiStore.weekViewMode} />
			</div>
		{:else}
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{/if}
	</main>

	<nav class="flex h-12 shrink-0 items-center justify-around border-t bg-background sm:hidden">
		<Button
			variant={uiStore.mobileTab === 'week' ? 'secondary' : 'ghost'}
			size="sm"
			class="mx-2 flex-1"
			onclick={() => uiStore.setMobileTab('week')}
		>
			<CalendarDays class="size-4" />
			{t('layoutWeek')}
		</Button>
		<Button
			variant={uiStore.mobileTab === 'lists' ? 'secondary' : 'ghost'}
			size="sm"
			class="mx-2 flex-1"
			onclick={() => uiStore.setMobileTab('lists')}
		>
			<ListChecks class="size-4" />
			{t('layoutLists')}
		</Button>
	</nav>

	<TaskDetailSheet />
	<RecurringDeleteDialog />
	<FocusDrawer />
	<SearchCommandDialog />
	<AiAssistantDrawer />
	<SettingsSheet />
	<ToastHost />
</div>
