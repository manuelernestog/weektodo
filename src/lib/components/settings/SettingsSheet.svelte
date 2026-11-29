<script lang="ts">
	import Bell from 'lucide-svelte/icons/bell';
	import Database from 'lucide-svelte/icons/database';
	import Download from 'lucide-svelte/icons/download';
	import Eye from 'lucide-svelte/icons/eye';
	import Moon from 'lucide-svelte/icons/moon';
	import SlidersHorizontal from 'lucide-svelte/icons/sliders-horizontal';
	import Sun from 'lucide-svelte/icons/sun';
	import Upload from 'lucide-svelte/icons/upload';
	import Workflow from 'lucide-svelte/icons/workflow';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import { Switch } from '$lib/components/ui/switch';
	import { isTauriRuntime } from '$lib/db';
	import { isAutostartEnabled, setAutostartEnabled } from '$lib/domain/autostart';
	import { formatHourLabel, todayDateKey } from '$lib/domain/dates';
	import { sendTaskReminder } from '$lib/domain/notifications';
	import { i18n, t, type TranslationKey } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	type SectionId = 'general' | 'appearance' | 'behavior' | 'data';

	const SECTIONS: { id: SectionId; labelKey: TranslationKey; icon: typeof SlidersHorizontal }[] = [
		{ id: 'general', labelKey: 'sectionGeneral', icon: SlidersHorizontal },
		{ id: 'appearance', labelKey: 'sectionAppearance', icon: Eye },
		{ id: 'behavior', labelKey: 'sectionBehavior', icon: Workflow },
		{ id: 'data', labelKey: 'sectionData', icon: Database }
	];

	let activeSection = $state<SectionId>('general');
	let statusMessage = $state<string | null>(null);
	let statusIsError = $state(false);
	let notifMessage = $state<string | null>(null);
	let autostartEnabled = $state(false);
	let autostartBusy = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);

	const showAutostartOption = isTauriRuntime();

	$effect(() => {
		if (uiStore.settingsOpen && showAutostartOption) {
			void isAutostartEnabled().then((val) => {
				autostartEnabled = val;
			});
		}
	});

	async function handleAutostartToggle(enabled: boolean) {
		autostartBusy = true;
		try {
			autostartEnabled = await setAutostartEnabled(enabled);
		} finally {
			autostartBusy = false;
		}
	}

	async function handleTestNotification() {
		notifMessage = null;
		const ok = await sendTaskReminder('WeekToDo', t('notificationTestSent'));
		notifMessage = ok ? t('notificationTestSent') : t('notificationDenied');
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && uiStore.settingsOpen) {
			uiStore.closeSettings();
		}
	}

	async function handleExport() {
		statusMessage = null;
		statusIsError = false;
		try {
			const payload = await plannerStore.exportBackup();
			const json = JSON.stringify(payload, null, 2);
			const blob = new Blob([json], { type: 'application/json' });
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = `weektodo-v3-backup-${todayDateKey()}.json`;
			a.click();
			URL.revokeObjectURL(url);
			statusMessage = t('exportSuccess');
		} catch (err) {
			statusIsError = true;
			statusMessage = err instanceof Error ? err.message : t('importInvalid');
		}
	}

	async function handleFileChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		statusMessage = null;
		statusIsError = false;
		try {
			const text = await file.text();
			const result = await plannerStore.importBackup(text);
			statusMessage = `${t('importSuccess')}: ${result.lists} listas · ${result.tasks} tareas`;
		} catch (err) {
			statusIsError = true;
			statusMessage = err instanceof Error ? err.message : t('importInvalid');
		} finally {
			input.value = '';
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if uiStore.settingsOpen}
	<div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
		<button
			type="button"
			aria-label={t('close')}
			onclick={() => uiStore.closeSettings()}
			class="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={t('settingsTitle')}
			class="relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t bg-background shadow-2xl sm:h-[500px] sm:max-h-[85dvh] sm:max-w-2xl sm:rounded-xl sm:border"
		>
			<header class="flex shrink-0 items-center justify-between border-b px-4 py-3 sm:px-5">
				<h2 class="text-sm font-semibold">{t('settingsTitle')}</h2>
				<Button
					variant="ghost"
					size="icon"
					class="size-8"
					aria-label={t('close')}
					onclick={() => uiStore.closeSettings()}
				>
					<X class="size-4" />
				</Button>
			</header>

			<!-- Mobile: tabs horizontales de sección -->
			<nav class="flex shrink-0 gap-1 overflow-x-auto border-b bg-muted/20 px-3 py-2 sm:hidden">
				{#each SECTIONS as section (section.id)}
					{@const Icon = section.icon}
					<button
						type="button"
						onclick={() => (activeSection = section.id)}
						class={cn(
							'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
							activeSection === section.id
								? 'bg-secondary text-foreground'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						<Icon class="size-3.5" />
						{t(section.labelKey)}
					</button>
				{/each}
			</nav>

			<div class="flex min-h-0 flex-1">
				<!-- Desktop: menú lateral de secciones -->
				<aside class="hidden w-48 shrink-0 flex-col gap-1 border-r bg-muted/20 p-2.5 sm:flex">
					{#each SECTIONS as section (section.id)}
						{@const Icon = section.icon}
						<button
							type="button"
							onclick={() => (activeSection = section.id)}
							class={cn(
								'flex items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer',
								activeSection === section.id
									? 'bg-primary text-primary-foreground shadow-xs'
									: 'text-muted-foreground hover:bg-accent hover:text-foreground'
							)}
						>
							<Icon class="size-3.5 shrink-0" />
							<span class="truncate">{t(section.labelKey)}</span>
						</button>
					{/each}
				</aside>

				<!-- Contenido de la sección activa -->
				<div class="flex-1 overflow-y-auto p-4 sm:p-5">
					{#if activeSection === 'general'}
						<div class="space-y-3">
							<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
								{t('sectionGeneral')}
							</h3>
							<div class="divide-y rounded-lg border bg-card">
								<div class="flex items-center justify-between gap-3 p-3.5">
									<span class="text-xs font-medium">{t('language')}</span>
									<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
										<Button
											variant={i18n.locale === 'es' ? 'secondary' : 'ghost'}
											size="sm"
											class="h-7 px-2.5 text-xs"
											onclick={() => i18n.setLocale('es')}
										>
											Español
										</Button>
										<Button
											variant={i18n.locale === 'en' ? 'secondary' : 'ghost'}
											size="sm"
											class="h-7 px-2.5 text-xs"
											onclick={() => i18n.setLocale('en')}
										>
											English
										</Button>
									</div>
								</div>

								<div class="flex items-center justify-between gap-3 p-3.5">
									<span class="text-xs font-medium">{t('weekStartsOn')}</span>
									<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
										<Button
											variant={uiStore.weekStartsOn === 1 ? 'secondary' : 'ghost'}
											size="sm"
											class="h-7 px-2.5 text-xs"
											onclick={() => {
												uiStore.setWeekStartsOn(1);
												void plannerStore.refreshWeek();
											}}
										>
											{t('monday')}
										</Button>
										<Button
											variant={uiStore.weekStartsOn === 0 ? 'secondary' : 'ghost'}
											size="sm"
											class="h-7 px-2.5 text-xs"
											onclick={() => {
												uiStore.setWeekStartsOn(0);
												void plannerStore.refreshWeek();
											}}
										>
											{t('sunday')}
										</Button>
									</div>
								</div>

								<div class="flex items-center justify-between gap-3 p-3.5">
									<span class="text-xs font-medium">{t('timeFormat')}</span>
									<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
										<Button
											variant={uiStore.timeFormat === '24h' ? 'secondary' : 'ghost'}
											size="sm"
											class="h-7 px-2.5 text-xs"
											onclick={() => uiStore.setTimeFormat('24h')}
										>
											24h
										</Button>
										<Button
											variant={uiStore.timeFormat === '12h' ? 'secondary' : 'ghost'}
											size="sm"
											class="h-7 px-2.5 text-xs"
											onclick={() => uiStore.setTimeFormat('12h')}
										>
											12h
										</Button>
									</div>
								</div>
							</div>
						</div>
					{:else if activeSection === 'appearance'}
						{@const orderedWeekdays =
							uiStore.weekStartsOn === 0 ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0]}
						{@const dayChips =
							i18n.locale === 'es'
								? ['D', 'L', 'M', 'X', 'J', 'V', 'S']
								: ['S', 'M', 'T', 'W', 'T', 'F', 'S']}
						<div class="space-y-3">
							<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
								{t('sectionAppearance')}
							</h3>
							<div class="divide-y rounded-lg border bg-card">
								<div class="flex items-center justify-between gap-3 p-3.5">
									<span class="text-xs font-medium">{t('theme')}</span>
									<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
										<Button
											variant={!uiStore.darkMode ? 'secondary' : 'ghost'}
											size="sm"
											class="h-7 px-2.5 text-xs"
											onclick={() => uiStore.setDarkMode(false)}
										>
											<Sun class="size-3.5" />
											{t('themeLight')}
										</Button>
										<Button
											variant={uiStore.darkMode ? 'secondary' : 'ghost'}
											size="sm"
											class="h-7 px-2.5 text-xs"
											onclick={() => uiStore.setDarkMode(true)}
										>
											<Moon class="size-3.5" />
											{t('themeDark')}
										</Button>
									</div>
								</div>

								<div class="flex items-center justify-between gap-3 p-3.5">
									<span class="text-xs font-medium">{t('plannerView')}</span>
									<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
										<Button
											variant={uiStore.weekViewMode === 'list' ? 'secondary' : 'ghost'}
											size="sm"
											class="h-7 px-2.5 text-xs"
											onclick={() => uiStore.setWeekViewMode('list')}
										>
											{t('viewList')}
										</Button>
										<Button
											variant={uiStore.weekViewMode === 'blocks' ? 'secondary' : 'ghost'}
											size="sm"
											class="h-7 px-2.5 text-xs"
											onclick={() => uiStore.setWeekViewMode('blocks')}
										>
											{t('viewBlocks')}
										</Button>
									</div>
								</div>

								<div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
									<span class="text-xs font-medium">{t('visibleWeekdays')}</span>
									<div class="flex items-center gap-1">
										{#each orderedWeekdays as dayNum (dayNum)}
											{@const active = uiStore.visibleDays.includes(dayNum)}
											{@const isLastActive = active && uiStore.visibleDays.length <= 1}
											<button
												type="button"
												disabled={isLastActive}
												onclick={() => uiStore.toggleVisibleDay(dayNum)}
												class={cn(
													'flex size-7 items-center justify-center rounded-md border text-xs font-medium transition-colors',
													active
														? 'border-primary/40 bg-primary text-primary-foreground'
														: 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
													isLastActive ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
												)}
											>
												{dayChips[dayNum]}
											</button>
										{/each}
									</div>
								</div>

								<div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
									<span class="text-xs font-medium">{t('blocksTimeRange')}</span>
									<div class="flex items-center gap-2 text-xs">
										<label class="flex items-center gap-1.5 text-muted-foreground">
											<span>{t('startHour')}</span>
											<select
												value={uiStore.blockStartHour}
												onchange={(e) =>
													uiStore.setBlockStartHour(Number((e.currentTarget as HTMLSelectElement).value))}
												class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
											>
												{#each Array.from({ length: 23 }, (_, i) => i) as hour (hour)}
													<option value={hour}>{formatHourLabel(hour, uiStore.timeFormat)}</option>
												{/each}
											</select>
										</label>
										<label class="flex items-center gap-1.5 text-muted-foreground">
											<span>{t('endHour')}</span>
											<select
												value={uiStore.blockEndHour}
												onchange={(e) =>
													uiStore.setBlockEndHour(Number((e.currentTarget as HTMLSelectElement).value))}
												class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
											>
												{#each Array.from({ length: 23 }, (_, i) => i + 1) as hour (hour)}
													<option value={hour}>{formatHourLabel(hour, uiStore.timeFormat)}</option>
												{/each}
											</select>
										</label>
									</div>
								</div>
							</div>
						</div>
					{:else if activeSection === 'behavior'}
						<div class="space-y-4">
							<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
								{t('sectionBehavior')}
							</h3>
							<div class="divide-y rounded-lg border bg-card">
								<div class="flex items-start justify-between gap-3 p-3.5">
									<div class="space-y-0.5">
										<div class="text-xs font-medium">{t('autoRollover')}</div>
										<p class="text-[11px] text-muted-foreground">{t('autoRolloverDesc')}</p>
									</div>
									<Switch
										checked={uiStore.autoRollover}
										onCheckedChange={(val) => uiStore.setAutoRollover(Boolean(val))}
									/>
								</div>

								<div class="flex items-start justify-between gap-3 p-3.5">
									<div class="space-y-0.5">
										<div class="text-xs font-medium">{t('startupSummaryNotif')}</div>
										<p class="text-[11px] text-muted-foreground">{t('startupSummaryNotifDesc')}</p>
									</div>
									<Switch
										checked={uiStore.startupSummaryNotification}
										onCheckedChange={(val) =>
											uiStore.setStartupSummaryNotification(Boolean(val))}
									/>
								</div>

								{#if showAutostartOption}
									<div class="flex items-start justify-between gap-3 p-3.5">
										<div class="space-y-0.5">
											<div class="text-xs font-medium">{t('launchAtStartup')}</div>
											<p class="text-[11px] text-muted-foreground">{t('launchAtStartupDesc')}</p>
										</div>
										<Switch
											checked={autostartEnabled}
											disabled={autostartBusy}
											onCheckedChange={(val) => void handleAutostartToggle(Boolean(val))}
										/>
									</div>
								{/if}
							</div>

							<div class="rounded-lg border bg-card p-3.5">
								<div class="flex items-center justify-between gap-3">
									<div class="text-xs font-medium">{t('notificationsSection')}</div>
									<Button
										variant="outline"
										size="sm"
										class="h-7 text-xs"
										onclick={() => void handleTestNotification()}
									>
										<Bell class="size-3.5" />
										{t('testNotification')}
									</Button>
								</div>
								{#if notifMessage}
									<p class="mt-2 text-[11px] text-muted-foreground">{notifMessage}</p>
								{/if}
							</div>

							<div class="rounded-lg border bg-card p-3.5">
								<div class="text-xs font-medium">{t('shortcutsTitle')}</div>
								<p class="mt-1 text-[11px] text-muted-foreground">{t('shortcutsHint')}</p>
							</div>
						</div>
					{:else}
						<div class="space-y-3">
							<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
								{t('sectionData')}
							</h3>
							<div class="space-y-3 rounded-lg border bg-card p-3.5">
								<div>
									<div class="text-xs font-medium">{t('portability')}</div>
									<p class="mt-0.5 text-[11px] text-muted-foreground">{t('portabilityDesc')}</p>
								</div>

								<div class="flex flex-wrap gap-2">
									<Button
										variant="outline"
										size="sm"
										class="h-8 text-xs"
										onclick={() => void handleExport()}
									>
										<Download class="size-3.5" />
										{t('exportJson')}
									</Button>
									<Button
										variant="outline"
										size="sm"
										class="h-8 text-xs"
										onclick={() => fileInput?.click()}
									>
										<Upload class="size-3.5" />
										{t('importJson')}
									</Button>
									<input
										bind:this={fileInput}
										type="file"
										accept=".json,application/json"
										onchange={(e) => void handleFileChange(e)}
										class="hidden"
									/>
								</div>

								{#if statusMessage}
									<p
										class="rounded-md px-2.5 py-1.5 text-xs {statusIsError
											? 'bg-destructive/10 text-destructive'
											: 'bg-secondary text-foreground'}"
									>
										{statusMessage}
									</p>
								{/if}
							</div>
						</div>
					{/if}
				</div>
			</div>
		</div>
	</div>
{/if}
