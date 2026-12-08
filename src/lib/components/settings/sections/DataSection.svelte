<script lang="ts">
	import Download from 'lucide-svelte/icons/download';
	import FolderOpen from 'lucide-svelte/icons/folder-open';
	import HardDriveDownload from 'lucide-svelte/icons/hard-drive-download';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import Upload from 'lucide-svelte/icons/upload';
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import { Switch } from '$lib/components/ui/switch';
	import { isTauriRuntime } from '$lib/db';
	import { todayDateKey } from '$lib/domain/dates';
	import { i18n, t } from '$lib/i18n';
	import { backupStore, type BackupFrequency } from '$lib/stores/backup.svelte';
	import { aiStore } from '$lib/stores/ai.svelte';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';

	interface Props {
		statusMessage: string | null;
		statusIsError: boolean;
		onStatus: (message: string | null, isError?: boolean) => void;
		onRequestClearAll: () => void;
	}

	let { statusMessage, statusIsError, onStatus, onRequestClearAll }: Props = $props();

	const isDesktop = isTauriRuntime();

	let configMessage = $state<string | null>(null);
	let configIsError = $state(false);
	let autoMessage = $state<string | null>(null);
	let autoIsError = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);
	let configFileInput = $state<HTMLInputElement | null>(null);
	let pendingRestorePath = $state<string | null>(null);
	let restoring = $state(false);
	let confirmResetConfigOpen = $state(false);
	let resettingConfig = $state(false);

	onMount(() => {
		if (isDesktop) {
			void backupStore.init().then(() => backupStore.refreshRecentBackups());
		}
	});

	function formatTimestamp(ts: number | null): string {
		if (!ts) return t('autoBackupNever');
		return new Date(ts).toLocaleString(i18n.locale === 'es' ? 'es' : 'en');
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		if (pendingRestorePath && !restoring) {
			event.preventDefault();
			event.stopImmediatePropagation();
			pendingRestorePath = null;
		} else if (confirmResetConfigOpen && !resettingConfig) {
			event.preventDefault();
			event.stopImmediatePropagation();
			confirmResetConfigOpen = false;
		}
	}

	function formatBytes(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
	}

	function downloadJson(payload: unknown, filename: string) {
		const json = JSON.stringify(payload, null, 2);
		const blob = new Blob([json], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = filename;
		a.click();
		URL.revokeObjectURL(url);
	}

	async function handleExport() {
		onStatus(null, false);
		try {
			if (isDesktop) {
				const saved = await backupStore.exportManualDb(backupStore.includeConfigOnExport);
				if (saved) {
					onStatus(t('exportSuccess'), false);
				}
				return;
			}
			const payload = await plannerStore.exportBackup();
			downloadJson(payload, `weektodo-v3-data-${todayDateKey()}.json`);
			onStatus(t('exportSuccess'), false);
		} catch (err) {
			onStatus(err instanceof Error ? err.message : t('importInvalid'), true);
		}
	}

	async function handleDesktopImport() {
		onStatus(null, false);
		try {
			const result = await backupStore.pickAndReadImportFile();
			if (result.kind === 'cancelled') return;
			if (result.kind === 'db') {
				pendingRestorePath = result.path;
				return;
			}
			const imported = await plannerStore.importBackup(result.text);
			await aiStore.init(true);
			onStatus(
				`${t('importSuccess')}: ${imported.lists} ${t('importSummaryLists')} · ${imported.tasks} ${t('importSummaryTasks')}`,
				false
			);
		} catch (err) {
			onStatus(err instanceof Error ? err.message : t('importInvalid'), true);
		}
	}

	async function handleFileChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		onStatus(null, false);
		try {
			const text = await file.text();
			const result = await plannerStore.importBackup(text);
			await aiStore.init(true);
			onStatus(
				`${t('importSuccess')}: ${result.lists} ${t('importSummaryLists')} · ${result.tasks} ${t('importSummaryTasks')}`,
				false
			);
		} catch (err) {
			onStatus(err instanceof Error ? err.message : t('importInvalid'), true);
		} finally {
			input.value = '';
		}
	}

	async function handleBackupNow() {
		autoMessage = null;
		autoIsError = false;
		try {
			await backupStore.runBackupNow(true);
			autoMessage = t('autoBackupSuccess');
		} catch (err) {
			autoIsError = true;
			autoMessage = err instanceof Error ? err.message : String(err);
		}
	}

	async function handleConfirmRestore() {
		if (!pendingRestorePath) return;
		restoring = true;
		onStatus(null, false);
		try {
			await backupStore.restoreFromDbPath(pendingRestorePath);
		} catch (err) {
			pendingRestorePath = null;
			onStatus(err instanceof Error ? err.message : t('importInvalid'), true);
		} finally {
			restoring = false;
		}
	}

	function handleExportConfig() {
		configMessage = null;
		configIsError = false;
		try {
			const payload = uiStore.exportPreferences(i18n.locale);
			downloadJson(payload, `weektodo-settings-${todayDateKey()}.json`);
			configMessage = t('exportAppConfigSuccess');
		} catch (err) {
			configIsError = true;
			configMessage = err instanceof Error ? err.message : t('importAppConfigInvalid');
		}
	}

	async function handleConfigFileChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		configMessage = null;
		configIsError = false;
		try {
			const text = await file.text();
			uiStore.importPreferences(text, (nextLocale) => i18n.setLocale(nextLocale));
			await plannerStore.refreshWeek();
			configMessage = t('importAppConfigSuccess');
		} catch {
			configIsError = true;
			configMessage = t('importAppConfigInvalid');
		} finally {
			input.value = '';
		}
	}

	async function handleConfirmResetConfig() {
		resettingConfig = true;
		onStatus(null, false);
		try {
			uiStore.resetPreferences();
			await aiStore.resetBehavior();
			await plannerStore.refreshWeek();
			confirmResetConfigOpen = false;
			onStatus(t('resetConfigSuccess'), false);
		} catch (err) {
			confirmResetConfigOpen = false;
			onStatus(err instanceof Error ? err.message : String(err), true);
		} finally {
			resettingConfig = false;
		}
	}
</script>

<div class="space-y-4">
	<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
		{t('sectionData')}
	</h3>

	{#if isDesktop}
		<div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3.5">
			<div class="min-w-0 flex-1">
				<div class="text-xs font-medium">{t('importTitle')}</div>
				<p class="mt-0.5 text-[11px] text-muted-foreground">{t('importDesc')}</p>
			</div>
			<Button
				variant="outline"
				size="sm"
				class="h-8 shrink-0 text-xs"
				disabled={backupStore.isBusy}
				onclick={() => void handleDesktopImport()}
			>
				<Upload class="size-3.5" />
				{t('importBackupBtn')}
			</Button>
		</div>
	{/if}

	<div class="space-y-3 rounded-lg border bg-card p-3.5">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="min-w-0 flex-1">
				<div class="text-xs font-medium">{t('portability')}</div>
				<p class="mt-0.5 text-[11px] text-muted-foreground">{t('portabilityDesc')}</p>
			</div>

			<div class="flex flex-wrap gap-2">
				<Button
					variant="outline"
					size="sm"
					class="h-8 text-xs"
					disabled={backupStore.isBusy}
					onclick={() => void handleExport()}
				>
					<Download class="size-3.5" />
					{isDesktop ? t('exportDbBtn') : t('exportJson')}
				</Button>

				{#if !isDesktop}
					<Button variant="outline" size="sm" class="h-8 text-xs" onclick={() => fileInput?.click()}>
						<Upload class="size-3.5" />
						{t('importJson')}
					</Button>
					<input
						bind:this={fileInput}
						type="file"
						accept=".json,.wtdb,application/json"
						onchange={(e) => void handleFileChange(e)}
						class="hidden"
					/>
				{/if}
			</div>
		</div>

		{#if isDesktop}
			<div class="flex items-center justify-between gap-3 border-t pt-2.5">
				<div class="space-y-0.5">
					<div class="text-xs font-medium">{t('exportIncludeConfig')}</div>
					<p class="text-[11px] text-muted-foreground">{t('exportIncludeConfigDesc')}</p>
				</div>
				<Switch
					checked={backupStore.includeConfigOnExport}
					onCheckedChange={(val) => backupStore.setIncludeConfigOnExport(Boolean(val))}
				/>
			</div>
		{/if}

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

	{#if isDesktop}
		<div class="space-y-3 rounded-lg border bg-card p-3.5">
			<div class="flex flex-wrap items-start justify-between gap-2">
				<div class="min-w-0 flex-1">
					<div class="text-xs font-medium">{t('autoBackupTitle')}</div>
					<p class="mt-0.5 text-[11px] text-muted-foreground">{t('autoBackupDesc')}</p>
					<p class="mt-1 text-[11px] text-muted-foreground">
						{t('autoBackupLast')}: {formatTimestamp(backupStore.lastBackupAt)}
					</p>
				</div>
				<Button
					variant="outline"
					size="sm"
					class="h-8 shrink-0 text-xs"
					disabled={backupStore.isBusy}
					onclick={() => void handleBackupNow()}
				>
					<HardDriveDownload class="size-3.5" />
					{backupStore.isBusy ? t('autoBackupRunning') : t('autoBackupNow')}
				</Button>
			</div>

			<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
				<label class="space-y-1">
					<span class="block text-[11px] font-medium text-muted-foreground">
						{t('autoBackupFrequency')}
					</span>
					<select
						value={backupStore.frequency}
						onchange={(e) =>
							backupStore.setFrequency(e.currentTarget.value as BackupFrequency)}
						class="h-8 w-full rounded-md border bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
					>
						<option value="off">{t('autoBackupOff')}</option>
						<option value="daily">{t('autoBackupDaily')}</option>
						<option value="weekly">{t('autoBackupWeekly')}</option>
						<option value="monthly">{t('autoBackupMonthly')}</option>
					</select>
				</label>

				<label class="space-y-1">
					<span class="block text-[11px] font-medium text-muted-foreground">
						{t('autoBackupKeep')}
					</span>
					<select
						value={String(backupStore.keepCount)}
						onchange={(e) => backupStore.setKeepCount(Number(e.currentTarget.value))}
						class="h-8 w-full rounded-md border bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
					>
						<option value="5">5</option>
						<option value="7">7</option>
						<option value="14">14</option>
						<option value="30">30</option>
					</select>
				</label>
			</div>

			<div class="space-y-1.5">
				<span class="block text-[11px] font-medium text-muted-foreground">
					{t('autoBackupFolder')}
				</span>
				<div class="flex flex-wrap items-center gap-2">
					<div
						class="min-w-0 flex-1 truncate rounded-md border bg-muted/30 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground"
						title={backupStore.folderPath}
					>
						{backupStore.folderPath || '—'}
					</div>
					<Button
						variant="outline"
						size="sm"
						class="h-8 text-xs"
						onclick={() => void backupStore.pickBackupFolder()}
					>
						{t('autoBackupChooseFolder')}
					</Button>
					<Button
						variant="ghost"
						size="sm"
						class="h-8 text-xs"
						disabled={!backupStore.folderPath}
						onclick={() => void backupStore.openBackupFolder()}
					>
						<FolderOpen class="size-3.5" />
						{t('autoBackupOpenFolder')}
					</Button>
				</div>
			</div>

			{#if autoMessage}
				<p
					class="rounded-md px-2.5 py-1.5 text-xs {autoIsError
						? 'bg-destructive/10 text-destructive'
						: 'bg-secondary text-foreground'}"
				>
					{autoMessage}
				</p>
			{/if}

			<div class="space-y-1.5 border-t pt-2.5">
				<div class="text-[11px] font-medium text-muted-foreground">{t('recentBackupsTitle')}</div>
				{#if backupStore.recentBackups.length === 0}
					<p class="text-[11px] text-muted-foreground/80">{t('recentBackupsEmpty')}</p>
				{:else}
					<div class="max-h-36 space-y-1 overflow-y-auto pr-1">
						{#each backupStore.recentBackups.slice(0, 10) as item (item.path)}
							<div class="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5">
								<div class="min-w-0 flex-1">
									<div class="truncate text-[11px] font-medium">{item.filename}</div>
									<div class="text-[10px] text-muted-foreground">
										{formatTimestamp(item.modifiedAt)} · {formatBytes(item.sizeBytes)}
									</div>
								</div>
								<Button
									variant="ghost"
									size="sm"
									class="h-7 shrink-0 px-2 text-[11px]"
									disabled={backupStore.isBusy}
									onclick={() => (pendingRestorePath = item.path)}
								>
									<RotateCcw class="size-3" />
									{t('restoreBtn')}
								</Button>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	{:else}
		<div class="space-y-3 rounded-lg border bg-card p-3.5">
			<div>
				<div class="text-xs font-medium">{t('appConfigTitle')}</div>
				<p class="mt-0.5 text-[11px] text-muted-foreground">{t('appConfigDesc')}</p>
			</div>

			<div class="flex flex-wrap gap-2">
				<Button variant="outline" size="sm" class="h-8 text-xs" onclick={() => handleExportConfig()}>
					<Download class="size-3.5" />
					{t('exportAppConfig')}
				</Button>
				<Button variant="outline" size="sm" class="h-8 text-xs" onclick={() => configFileInput?.click()}>
					<Upload class="size-3.5" />
					{t('importAppConfig')}
				</Button>
				<input
					bind:this={configFileInput}
					type="file"
					accept=".json,application/json"
					onchange={(e) => void handleConfigFileChange(e)}
					class="hidden"
				/>
			</div>

			{#if configMessage}
				<p
					class="rounded-md px-2.5 py-1.5 text-xs {configIsError
						? 'bg-destructive/10 text-destructive'
						: 'bg-secondary text-foreground'}"
				>
					{configMessage}
				</p>
			{/if}
		</div>
	{/if}

	<div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3.5">
		<div class="min-w-0 flex-1 space-y-0.5">
			<div class="text-xs font-medium">{t('resetConfigTitle')}</div>
			<p class="text-[11px] text-muted-foreground">{t('resetConfigDesc')}</p>
		</div>
		<Button
			variant="outline"
			size="sm"
			class="h-8 shrink-0 text-xs"
			onclick={() => (confirmResetConfigOpen = true)}
		>
			<RotateCcw class="size-3.5" />
			{t('resetConfigBtn')}
		</Button>
	</div>

	<div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-card p-3.5">
		<div class="min-w-0 flex-1 space-y-0.5">
			<div class="text-xs font-medium text-destructive">{t('dangerZoneTitle')}</div>
			<p class="text-[11px] text-muted-foreground">{t('dangerZoneDesc')}</p>
		</div>
		<Button variant="destructive" size="sm" class="h-8 shrink-0 text-xs" onclick={onRequestClearAll}>
			<Trash2 class="size-3.5" />
			{t('clearAllDataBtn')}
		</Button>
	</div>
</div>

<svelte:window onkeydown={handleWindowKeydown} />

{#if confirmResetConfigOpen}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			aria-label={t('cancel')}
			onclick={() => {
				if (!resettingConfig) confirmResetConfigOpen = false;
			}}
			class="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
		></button>
		<div
			role="alertdialog"
			aria-modal="true"
			aria-label={t('resetConfigConfirmTitle')}
			class="relative z-10 w-full max-w-sm space-y-3 rounded-xl border bg-background p-4 shadow-2xl"
		>
			<div class="space-y-1">
				<h4 class="text-sm font-semibold">{t('resetConfigConfirmTitle')}</h4>
				<p class="text-xs leading-relaxed text-muted-foreground">{t('resetConfigConfirmDesc')}</p>
			</div>
			<div class="flex justify-end gap-2">
				<Button
					variant="ghost"
					size="sm"
					class="h-8 text-xs"
					disabled={resettingConfig}
					onclick={() => (confirmResetConfigOpen = false)}
				>
					{t('cancel')}
				</Button>
				<Button
					variant="default"
					size="sm"
					class="h-8 text-xs"
					disabled={resettingConfig}
					onclick={() => void handleConfirmResetConfig()}
				>
					{t('resetConfigConfirmBtn')}
				</Button>
			</div>
		</div>
	</div>
{/if}

{#if pendingRestorePath}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			aria-label={t('cancel')}
			onclick={() => {
				if (!restoring) pendingRestorePath = null;
			}}
			class="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
		></button>
		<div
			role="alertdialog"
			aria-modal="true"
			class="relative z-10 w-full max-w-sm space-y-3 rounded-xl border bg-background p-4 shadow-2xl"
		>
			<div class="space-y-1">
				<h4 class="text-sm font-semibold">{t('restoreConfirmTitle')}</h4>
				<p class="text-xs text-muted-foreground">{t('restoreConfirmDesc')}</p>
			</div>
			<div class="flex justify-end gap-2">
				<Button
					variant="ghost"
					size="sm"
					class="h-8 text-xs"
					disabled={restoring}
					onclick={() => (pendingRestorePath = null)}
				>
					{t('cancel')}
				</Button>
				<Button
					variant="default"
					size="sm"
					class="h-8 text-xs"
					disabled={restoring}
					onclick={() => void handleConfirmRestore()}
				>
					{t('restoreConfirmBtn')}
				</Button>
			</div>
		</div>
	</div>
{/if}
