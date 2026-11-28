<script lang="ts">
	import Download from 'lucide-svelte/icons/download';
	import Moon from 'lucide-svelte/icons/moon';
	import Sun from 'lucide-svelte/icons/sun';
	import Upload from 'lucide-svelte/icons/upload';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { todayDateKey } from '$lib/domain/dates';
	import { i18n, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';

	let statusMessage = $state<string | null>(null);
	let statusIsError = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);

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
	<div class="fixed inset-0 z-50 flex justify-end">
		<button
			type="button"
			aria-label={t('close')}
			onclick={() => uiStore.closeSettings()}
			class="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
		></button>

		<aside
			aria-label={t('settingsTitle')}
			class="fixed inset-x-0 bottom-0 z-10 flex max-h-[85dvh] flex-col rounded-t-2xl border-t bg-background shadow-xl sm:inset-y-0 sm:right-0 sm:left-auto sm:max-h-none sm:w-96 sm:rounded-none sm:border-t-0 sm:border-l"
		>
			<header class="flex items-center justify-between border-b px-4 py-3">
				<h2 class="text-sm font-semibold">{t('settingsTitle')}</h2>
				<Button
					variant="ghost"
					size="icon"
					aria-label={t('close')}
					onclick={() => uiStore.closeSettings()}
				>
					<X class="size-4" />
				</Button>
			</header>

			<div class="flex-1 space-y-5 overflow-y-auto p-4 text-sm">
				<div class="flex items-center justify-between gap-3">
					<span class="text-xs font-medium text-muted-foreground">{t('language')}</span>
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

				<div class="flex items-center justify-between gap-3">
					<span class="text-xs font-medium text-muted-foreground">{t('theme')}</span>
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

				<div class="flex items-center justify-between gap-3">
					<span class="text-xs font-medium text-muted-foreground">{t('weekStartsOn')}</span>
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

				<div class="flex items-center justify-between gap-3">
					<span class="text-xs font-medium text-muted-foreground">{t('timeFormat')}</span>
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

				<label class="flex cursor-pointer items-center justify-between gap-3 rounded-md border p-3">
					<span class="text-xs font-medium">{t('hideWeekends')}</span>
					<Checkbox
						checked={uiStore.hideWeekends}
						onCheckedChange={(val) => uiStore.setHideWeekends(Boolean(val))}
					/>
				</label>

				<label class="flex cursor-pointer items-start justify-between gap-3 rounded-md border p-3">
					<div class="space-y-0.5">
						<div class="text-xs font-medium">{t('autoRollover')}</div>
						<p class="text-[11px] text-muted-foreground">{t('autoRolloverDesc')}</p>
					</div>
					<Checkbox
						checked={uiStore.autoRollover}
						onCheckedChange={(val) => uiStore.setAutoRollover(Boolean(val))}
						class="mt-0.5"
					/>
				</label>

				<div class="space-y-2.5 border-t pt-4">
					<div>
						<h3 class="text-xs font-medium">{t('portability')}</h3>
						<p class="mt-0.5 text-[11px] text-muted-foreground">{t('portabilityDesc')}</p>
					</div>

					<div class="flex flex-wrap gap-2">
						<Button variant="outline" size="sm" class="h-8 text-xs" onclick={() => void handleExport()}>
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

			<footer class="border-t px-4 py-2.5 text-[11px] text-muted-foreground">
				{t('shortcutsHint')}
			</footer>
		</aside>
	</div>
{/if}
