<script lang="ts">
	import { LogicalPosition } from '@tauri-apps/api/dpi';
	import { getCurrentWindow } from '@tauri-apps/api/window';
	import CalendarDays from 'lucide-svelte/icons/calendar-days';
	import Check from 'lucide-svelte/icons/check';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Columns3 from 'lucide-svelte/icons/columns-3';
	import Kanban from 'lucide-svelte/icons/kanban';
	import ListTodo from 'lucide-svelte/icons/list-todo';
	import Pencil from 'lucide-svelte/icons/pencil';
	import Plus from 'lucide-svelte/icons/plus';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import Rows2 from 'lucide-svelte/icons/rows-2';
	import Search from 'lucide-svelte/icons/search';
	import Settings from 'lucide-svelte/icons/settings';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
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
	import type { Space } from '$lib/domain/types';
	import { checkDueReminders, sendTaskReminder } from '$lib/domain/notifications';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { syncStore } from '$lib/stores/sync.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, focusOnMount } from '$lib/utils';

	const isMacDesktop =
		typeof navigator !== 'undefined' &&
		isTauriRuntime() &&
		/Mac/i.test(navigator.platform || navigator.userAgent);
	const pillClass = 'inline-flex items-center rounded-full border border-border/80 bg-card';

	let splitContainer = $state<HTMLElement | null>(null);
	let isResizing = $state(false);
	let plannerMenuOpen = $state(false);
	let boardMenuOpen = $state(false);
	let mobilePlannerMenuOpen = $state(false);
	let mobileBoardMenuOpen = $state(false);
	let tablistContainer = $state<HTMLElement | null>(null);
	let mobileNavContainer = $state<HTMLElement | null>(null);
	let creatingSpace = $state(false);
	let newSpaceTitle = $state('');
	let editingSpaceId = $state<string | null>(null);
	let editingSpaceTitle = $state('');
	const notifiedReminderKeys = new Set<string>();

	const activeSpaceLabel = $derived.by(() => {
		if (uiStore.activeSpaceId === null) return t('principalSpace');
		return (
			plannerStore.spaces.find((s) => s.id === uiStore.activeSpaceId)?.title ??
			t('principalSpace')
		);
	});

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

	function closeTopMenus() {
		plannerMenuOpen = false;
		boardMenuOpen = false;
		mobilePlannerMenuOpen = false;
		mobileBoardMenuOpen = false;
		creatingSpace = false;
		newSpaceTitle = '';
		editingSpaceId = null;
		editingSpaceTitle = '';
	}

	function handleWindowPointerDown(event: PointerEvent) {
		const target = event.target as Node | null;
		const insideDesktop = tablistContainer?.contains(target) ?? false;
		const insideMobile = mobileNavContainer?.contains(target) ?? false;
		if (
			(plannerMenuOpen || boardMenuOpen || mobilePlannerMenuOpen || mobileBoardMenuOpen) &&
			!insideDesktop &&
			!insideMobile
		) {
			closeTopMenus();
		}
	}

	async function handleCreateSpace(event: SubmitEvent) {
		event.preventDefault();
		const title = newSpaceTitle.trim();
		if (!title) return;
		newSpaceTitle = '';
		creatingSpace = false;
		await plannerStore.createSpace(title);
		boardMenuOpen = false;
		mobileBoardMenuOpen = false;
	}

	function startEditSpace(space: Space) {
		creatingSpace = false;
		editingSpaceId = space.id;
		editingSpaceTitle = space.title;
	}

	async function handleSaveSpaceEdit(event: SubmitEvent, spaceId: string) {
		event.preventDefault();
		const title = editingSpaceTitle.trim();
		const current = plannerStore.spaces.find((s) => s.id === spaceId);
		editingSpaceId = null;
		editingSpaceTitle = '';
		if (!title || title === current?.title) return;
		await plannerStore.updateSpace(spaceId, title);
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
		if (
			e.key === 'Escape' &&
			(plannerMenuOpen || boardMenuOpen || mobilePlannerMenuOpen || mobileBoardMenuOpen)
		) {
			if (editingSpaceId !== null) {
				editingSpaceId = null;
				editingSpaceTitle = '';
				return;
			}
			if (creatingSpace) {
				creatingSpace = false;
				newSpaceTitle = '';
				return;
			}
			closeTopMenus();
			return;
		}
		handleGlobalKeydown(e);
	}}
	onfocus={() => {
		if (syncStore.enabled) {
			void syncStore.syncNow();
		}
	}}
	onpointerdown={handleWindowPointerDown}
	onpointermove={handlePointerMove}
	onpointerup={stopSplitResize}
/>

<div class={cn('flex h-dvh flex-col overflow-hidden bg-background', isResizing && 'select-none')}>
	{#snippet plannerMenuContent(switchToMobileWeek = false)}
		<button
			type="button"
			role="menuitem"
			onclick={() => {
				uiStore.setWeekViewMode('list');
				if (switchToMobileWeek) uiStore.setMobileTab('week');
				closeTopMenus();
			}}
			class={cn(
				'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors hover:bg-accent cursor-pointer',
				uiStore.weekViewMode === 'list' && 'bg-accent/60 font-medium'
			)}
		>
			<span class="flex items-center gap-2">
				<ListTodo class="size-3.5 text-muted-foreground" />
				<span>{t('viewListFull')}</span>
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
				if (switchToMobileWeek) uiStore.setMobileTab('week');
				closeTopMenus();
			}}
			class={cn(
				'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors hover:bg-accent cursor-pointer',
				uiStore.weekViewMode === 'blocks' && 'bg-accent/60 font-medium'
			)}
		>
			<span class="flex items-center gap-2">
				<Columns3 class="size-3.5 text-muted-foreground" />
				<span>{t('viewBlocksFull')}</span>
			</span>
			{#if uiStore.weekViewMode === 'blocks'}
				<Check class="size-3.5 text-primary" />
			{/if}
		</button>
	{/snippet}

	{#snippet boardMenuContent()}
		<!-- Tablero Principal -->
		<button
			type="button"
			role="menuitem"
			onclick={() => {
				void plannerStore.setActiveSpace(null);
				closeTopMenus();
			}}
			class={cn(
				'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors hover:bg-accent cursor-pointer',
				uiStore.activeSpaceId === null && 'bg-accent/60 font-medium'
			)}
		>
			<span class="truncate">{t('principalSpace')}</span>
			{#if uiStore.activeSpaceId === null}
				<Check class="size-3.5 shrink-0 text-primary" />
			{/if}
		</button>

		<!-- Tableros personalizados con renombrar y eliminar -->
		{#each plannerStore.spaces as space (space.id)}
			{#if editingSpaceId === space.id}
				<form
					onsubmit={(e) => void handleSaveSpaceEdit(e, space.id)}
					class="my-0.5 flex items-center gap-1 rounded-lg bg-accent/40 px-1.5 py-1"
				>
					<input
						type="text"
						bind:value={editingSpaceTitle}
						placeholder={t('newSpacePlaceholder')}
						use:focusOnMount
						onkeydown={(e) => {
							if (e.key === 'Escape') {
								e.stopPropagation();
								editingSpaceId = null;
								editingSpaceTitle = '';
							}
						}}
						class="h-6 min-w-0 flex-1 rounded border border-input bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-ring"
					/>
					<button
						type="submit"
						aria-label={t('saveSpace')}
						class="inline-flex size-6 shrink-0 items-center justify-center rounded text-foreground hover:bg-accent cursor-pointer"
					>
						<Check class="size-3.5" />
					</button>
					<button
						type="button"
						aria-label={t('cancel')}
						onclick={() => {
							editingSpaceId = null;
							editingSpaceTitle = '';
						}}
						class="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
					>
						<X class="size-3.5" />
					</button>
				</form>
			{:else}
				<div
					class={cn(
						'group/space flex items-center gap-1 rounded-lg px-1.5 transition-colors hover:bg-accent',
						uiStore.activeSpaceId === space.id && 'bg-accent/60 font-medium'
					)}
				>
					<button
						type="button"
						role="menuitem"
						onclick={() => {
							void plannerStore.setActiveSpace(space.id);
							closeTopMenus();
						}}
						class="flex min-w-0 flex-1 items-center justify-between gap-2 py-1.5 pl-1 text-left text-xs cursor-pointer"
					>
						<span class="truncate">{space.title}</span>
						{#if uiStore.activeSpaceId === space.id}
							<Check class="size-3.5 shrink-0 text-primary" />
						{/if}
					</button>
					<div class="flex shrink-0 items-center gap-0.5 sm:hidden sm:group-hover/space:flex sm:group-focus-within/space:flex">
						<button
							type="button"
							title={t('renameSpace')}
							aria-label={t('renameSpace')}
							onclick={() => startEditSpace(space)}
							class="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-background/80 hover:text-foreground cursor-pointer"
						>
							<Pencil class="size-3" />
						</button>
						<button
							type="button"
							title={t('deleteSpace')}
							aria-label={t('deleteSpace')}
							onclick={() => void plannerStore.deleteSpace(space.id)}
							class="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-destructive/15 hover:text-destructive cursor-pointer"
						>
							<Trash2 class="size-3" />
						</button>
					</div>
				</div>
			{/if}
		{/each}

		<div class="my-1 border-t border-border/60"></div>

		{#if creatingSpace}
			<form onsubmit={(e) => void handleCreateSpace(e)} class="flex items-center gap-1 px-1 py-0.5">
				<input
					type="text"
					bind:value={newSpaceTitle}
					placeholder={t('newSpacePlaceholder')}
					use:focusOnMount
					onkeydown={(e) => {
						if (e.key === 'Escape') {
							e.stopPropagation();
							creatingSpace = false;
							newSpaceTitle = '';
						}
					}}
					class="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-ring"
				/>
				<button
					type="submit"
					aria-label={t('saveSpace')}
					class="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary text-secondary-foreground hover:bg-secondary/80 cursor-pointer"
				>
					<Check class="size-3.5" />
				</button>
				<button
					type="button"
					aria-label={t('cancel')}
					onclick={() => {
						creatingSpace = false;
						newSpaceTitle = '';
					}}
					class="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
				>
					<X class="size-3.5" />
				</button>
			</form>
		{:else}
			<button
				type="button"
				onclick={() => {
					editingSpaceId = null;
					creatingSpace = true;
					newSpaceTitle = '';
				}}
				class="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
			>
				<Plus class="size-3.5" />
				<span>{t('newSpaceButton')}</span>
			</button>
		{/if}
	{/snippet}

	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<header
		onmousedown={handleHeaderMouseDown}
		class={cn(
			'flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background/95 sm:grid sm:h-[52px] sm:grid-cols-[1fr_auto_1fr]',
			isMacDesktop ? 'pl-[86px] pr-3.5' : 'px-3 sm:px-4'
		)}
	>
		<!-- Izquierda: Marca (no macOS) + Navegación de semana (< | Hoy | >) + Selector de fecha -->
		<div class="flex min-w-0 items-center gap-1 sm:gap-2">
			{#if !isMacDesktop}
				<span class="mr-0.5 hidden text-sm font-semibold tracking-tight lg:inline">
					{t('appName')}
				</span>
			{/if}

			<div data-no-drag class="order-2 inline-flex h-7 items-center gap-0.5 sm:order-1 sm:h-8 sm:rounded-full sm:border sm:border-border/80 sm:bg-card sm:px-1">
				<Button
					variant="ghost"
					size="icon"
					class="size-6 rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground"
					aria-label={t('prevWeek')}
					onclick={() => void plannerStore.prevWeek()}
				>
					<ChevronLeft class="size-3.5" />
				</Button>
				<Button
					variant="ghost"
					size="sm"
					class="h-6 rounded-full px-1.5 text-xs font-medium text-foreground/90 hover:bg-muted/70 hover:text-foreground sm:px-2.5"
					onclick={() => void plannerStore.goToToday()}
				>
					{t('today')}
				</Button>
				<Button
					variant="ghost"
					size="icon"
					class="size-6 rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground"
					aria-label={t('nextWeek')}
					onclick={() => void plannerStore.nextWeek()}
				>
					<ChevronRight class="size-3.5" />
				</Button>
			</div>

			<div data-no-drag class="order-1 sm:order-2">
				<WeekDatePicker />
			</div>
		</div>

		<!-- Centro (Desktop): Selector segmentado Planificador ▾ | Dividido | Tablero · Espacio ▾ -->
		<div bind:this={tablistContainer} data-no-drag class="relative hidden justify-self-center sm:block">
			<div
				role="tablist"
				aria-label={t('viewModeLabel')}
				class="inline-flex h-8 items-center gap-0.5 rounded-full border border-border/80 bg-muted/70 p-0.5"
			>
				<!-- Tab: Planificador + Submodo -->
				<div
					class={cn(
						'inline-flex h-7 items-center rounded-full transition-colors',
						uiStore.layoutMode === 'week'
							? 'bg-card text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					<button
						type="button"
						role="tab"
						aria-selected={uiStore.layoutMode === 'week'}
						onclick={() => {
							boardMenuOpen = false;
							if (uiStore.layoutMode === 'week') {
								plannerMenuOpen = !plannerMenuOpen;
							} else {
								uiStore.setLayoutMode('week');
								plannerMenuOpen = false;
							}
						}}
						class="inline-flex h-7 items-center gap-1.5 rounded-l-full pl-2.5 pr-1 text-xs font-medium cursor-pointer"
					>
						{#if uiStore.weekViewMode === 'blocks'}
							<Columns3 class="size-3.5" />
							<span>{t('layoutWeek')} · {t('viewBlocks')}</span>
						{:else}
							<CalendarDays class="size-3.5" />
							<span>{t('layoutWeek')}</span>
						{/if}
					</button>
					<button
						type="button"
						aria-label={t('plannerView')}
						aria-expanded={plannerMenuOpen}
						onclick={(e) => {
							e.stopPropagation();
							boardMenuOpen = false;
							plannerMenuOpen = !plannerMenuOpen;
						}}
						class="inline-flex h-7 items-center justify-center rounded-r-full pl-0.5 pr-2 text-muted-foreground hover:text-foreground cursor-pointer"
					>
						<ChevronDown class="size-3 opacity-75" />
					</button>
				</div>

				<!-- Tab: Dividido -->
				<button
					type="button"
					role="tab"
					aria-selected={uiStore.layoutMode === 'split'}
					onclick={() => {
						closeTopMenus();
						uiStore.setLayoutMode('split');
					}}
					class={cn(
						'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors cursor-pointer',
						uiStore.layoutMode === 'split'
							? 'bg-card text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					<Rows2 class="size-3.5" />
					<span>{t('layoutSplit')}</span>
				</button>

				<!-- Tab: Tablero + Selector y gestión de Espacios -->
				<div
					class={cn(
						'inline-flex h-7 items-center rounded-full transition-colors',
						uiStore.layoutMode === 'lists'
							? 'bg-card text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					<button
						type="button"
						role="tab"
						aria-selected={uiStore.layoutMode === 'lists'}
						onclick={() => {
							plannerMenuOpen = false;
							if (uiStore.layoutMode === 'lists') {
								boardMenuOpen = !boardMenuOpen;
							} else {
								uiStore.setLayoutMode('lists');
								boardMenuOpen = false;
							}
						}}
						class="inline-flex h-7 items-center gap-1.5 rounded-l-full pl-2.5 pr-1 text-xs font-medium cursor-pointer"
					>
						<Kanban class="size-3.5" />
						<span class="max-w-[140px] truncate">{t('layoutLists')} · {activeSpaceLabel}</span>
					</button>
					<button
						type="button"
						aria-label={t('spaceLabel')}
						aria-expanded={boardMenuOpen}
						onclick={(e) => {
							e.stopPropagation();
							plannerMenuOpen = false;
							boardMenuOpen = !boardMenuOpen;
						}}
						class="inline-flex h-7 items-center justify-center rounded-r-full pl-0.5 pr-2 text-muted-foreground hover:text-foreground cursor-pointer"
					>
						<ChevronDown class="size-3 opacity-75" />
					</button>
				</div>
			</div>

			{#if plannerMenuOpen}
				<div
					role="menu"
					tabindex="-1"
					class="absolute left-0 top-full z-40 mt-1.5 w-48 rounded-xl border bg-popover p-1 text-popover-foreground shadow-md"
				>
					{@render plannerMenuContent(false)}
				</div>
			{/if}

			{#if boardMenuOpen}
				<div
					role="menu"
					tabindex="-1"
					class="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-md"
				>
					{@render boardMenuContent()}
				</div>
			{/if}
		</div>

		<!-- Derecha: Rollover + Buscador/IA/Ajustes -->
		<div class="flex items-center gap-1 justify-self-end sm:gap-1.5">
			{#if plannerStore.overdueCount > 0}
				<Button
					variant="ghost"
					size="sm"
					class="h-7 rounded-full border border-border/80 bg-card px-2 text-xs hover:bg-muted/60 sm:h-8 sm:px-2.5"
					title={t('rolloverTitle')}
					onclick={() => void plannerStore.rolloverOverdue()}
				>
					<RotateCcw class="size-3" />
					<span>{plannerStore.overdueCount}</span>
					<span class="hidden lg:inline">{t('toToday')}</span>
				</Button>
			{/if}

			<div data-no-drag class="inline-flex h-7 items-center gap-0.5 sm:h-8 sm:rounded-full sm:border sm:border-border/80 sm:bg-card sm:px-1">
				<Button
					variant="ghost"
					size="icon"
					class="size-7 rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground sm:size-6"
					aria-label={t('search')}
					title={`${t('search')} (⌘K)`}
					onclick={() => uiStore.openSearch()}
				>
					<Search class="size-3.5" />
				</Button>

				<Button
					variant="ghost"
					size="icon"
					class="size-7 rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground sm:size-6"
					aria-label={t('aiAssistant')}
					title={`${t('aiAssistant')} (⌘J)`}
					onclick={() => uiStore.toggleAi()}
				>
					<Sparkles class="size-3.5" />
				</Button>

				<Button
					variant="ghost"
					size="icon"
					class="size-7 rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground sm:size-6"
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
	<main
		bind:this={splitContainer}
		class={cn(
			'hidden min-h-0 flex-1 flex-col sm:flex',
			uiStore.uiStyle === 'paper' ? 'bg-background' : 'bg-muted/35 dark:bg-background'
		)}
	>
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
					'group flex shrink-0 cursor-row-resize items-center justify-center bg-transparent',
					uiStore.uiStyle === 'paper' ? 'mx-4 h-7 sm:mx-6' : 'h-2.5'
				)}
			>
				{#if uiStore.uiStyle === 'paper'}
					<span
						class={cn(
							'h-px w-full bg-foreground/15 transition-colors group-hover:h-[2px] group-hover:bg-foreground/35',
							isResizing && 'h-[2px] bg-primary/60'
						)}
					></span>
				{:else}
					<span
						class={cn(
							'h-1 w-12 rounded-full bg-border/80 transition-colors group-hover:bg-foreground/35',
							isResizing && 'bg-primary/60'
						)}
					></span>
				{/if}
			</div>
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{/if}
	</main>

	<!-- Mobile: pestaña única + selector flotante inferior -->
	<main
		class={cn(
			'flex min-h-0 flex-1 flex-col sm:hidden',
			uiStore.uiStyle === 'paper' ? 'bg-background' : 'bg-muted/35 dark:bg-background'
		)}
	>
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

	<nav
		aria-label={t('viewModeLabel')}
		class="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4 sm:hidden"
	>
		<div
			bind:this={mobileNavContainer}
			class="pointer-events-auto relative inline-flex h-11 items-center gap-1 rounded-full border border-border/80 bg-card/90 p-1 shadow-lg backdrop-blur-md"
		>
			<div
				class={cn(
					'inline-flex h-9 items-center rounded-full transition-colors',
					uiStore.mobileTab === 'week'
						? 'bg-primary text-primary-foreground'
						: 'text-muted-foreground hover:text-foreground'
				)}
			>
				<button
					type="button"
					onclick={() => {
						mobileBoardMenuOpen = false;
						if (uiStore.mobileTab === 'week') {
							mobilePlannerMenuOpen = !mobilePlannerMenuOpen;
						} else {
							mobilePlannerMenuOpen = false;
							uiStore.setMobileTab('week');
						}
					}}
					class="inline-flex h-9 items-center gap-1.5 rounded-l-full pl-3.5 pr-1 text-xs font-medium whitespace-nowrap cursor-pointer"
				>
					{#if uiStore.weekViewMode === 'blocks'}
						<Columns3 class="size-3.5" />
						<span>{t('layoutWeek')} · {t('viewBlocks')}</span>
					{:else}
						<CalendarDays class="size-3.5" />
						<span>{t('layoutWeek')}</span>
					{/if}
				</button>
				<button
					type="button"
					aria-label={t('plannerView')}
					aria-expanded={mobilePlannerMenuOpen}
					onclick={(e) => {
						e.stopPropagation();
						mobileBoardMenuOpen = false;
						mobilePlannerMenuOpen = !mobilePlannerMenuOpen;
					}}
					class={cn(
						'inline-flex h-9 items-center justify-center rounded-r-full pl-0.5 pr-2.5 cursor-pointer',
						uiStore.mobileTab === 'week'
							? 'text-primary-foreground/80 hover:text-primary-foreground'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					<ChevronDown class="size-3.5 opacity-80" />
				</button>
			</div>

			<div
				class={cn(
					'inline-flex h-9 items-center rounded-full transition-colors',
					uiStore.mobileTab === 'lists'
						? 'bg-primary text-primary-foreground'
						: 'text-muted-foreground hover:text-foreground'
				)}
			>
				<button
					type="button"
					onclick={() => {
						mobilePlannerMenuOpen = false;
						if (uiStore.mobileTab === 'lists') {
							mobileBoardMenuOpen = !mobileBoardMenuOpen;
						} else {
							mobileBoardMenuOpen = false;
							uiStore.setMobileTab('lists');
						}
					}}
					class="inline-flex h-9 items-center gap-1.5 rounded-l-full pl-3.5 pr-1 text-xs font-medium whitespace-nowrap cursor-pointer"
				>
					<Kanban class="size-3.5" />
					<span class="max-w-[130px] truncate">{t('layoutLists')} · {activeSpaceLabel}</span>
				</button>
				<button
					type="button"
					aria-label={t('spaceLabel')}
					aria-expanded={mobileBoardMenuOpen}
					onclick={(e) => {
						e.stopPropagation();
						mobilePlannerMenuOpen = false;
						mobileBoardMenuOpen = !mobileBoardMenuOpen;
					}}
					class={cn(
						'inline-flex h-9 items-center justify-center rounded-r-full pl-0.5 pr-2.5 cursor-pointer',
						uiStore.mobileTab === 'lists'
							? 'text-primary-foreground/80 hover:text-primary-foreground'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					<ChevronDown class="size-3.5 opacity-80" />
				</button>
			</div>

			{#if mobilePlannerMenuOpen}
				<div
					role="menu"
					tabindex="-1"
					class="absolute bottom-full left-0 z-40 mb-2 w-48 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
				>
					{@render plannerMenuContent(true)}
				</div>
			{/if}

			{#if mobileBoardMenuOpen}
				<div
					role="menu"
					tabindex="-1"
					class="absolute bottom-full right-0 z-40 mb-2 w-64 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg"
				>
					{@render boardMenuContent()}
				</div>
			{/if}
		</div>
	</nav>

	<TaskDetailSheet />
	<RecurringDeleteDialog />
	<FocusDrawer />
	<SearchCommandDialog />
	<AiAssistantDrawer />
	<SettingsSheet />
	<ToastHost />
</div>
