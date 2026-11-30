<script lang="ts">
	import Download from 'lucide-svelte/icons/download';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import Upload from 'lucide-svelte/icons/upload';
	import { Button } from '$lib/components/ui/button';
	import { todayDateKey } from '$lib/domain/dates';
	import { i18n, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';

	interface Props {
		statusMessage: string | null;
		statusIsError: boolean;
		onStatus: (message: string | null, isError?: boolean) => void;
		onRequestClearAll: () => void;
	}

	let { statusMessage, statusIsError, onStatus, onRequestClearAll }: Props = $props();

	let configMessage = $state<string | null>(null);
	let configIsError = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);
	let configFileInput = $state<HTMLInputElement | null>(null);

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
			const payload = await plannerStore.exportBackup();
			downloadJson(payload, `weektodo-v3-data-${todayDateKey()}.json`);
			onStatus(t('exportSuccess'), false);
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
			onStatus(`${t('importSuccess')}: ${result.lists} listas · ${result.tasks} tareas`, false);
		} catch (err) {
			onStatus(err instanceof Error ? err.message : t('importInvalid'), true);
		} finally {
			input.value = '';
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
</script>

<div class="space-y-4">
	<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
		{t('sectionData')}
	</h3>

	<!-- Respaldo de datos de usuario (v3 y v2) -->
	<div class="space-y-3 rounded-lg border bg-card p-3.5">
		<div>
			<div class="text-xs font-medium">{t('portability')}</div>
			<p class="mt-0.5 text-[11px] text-muted-foreground">{t('portabilityDesc')}</p>
		</div>

		<div class="flex flex-wrap gap-2">
			<Button variant="outline" size="sm" class="h-8 text-xs" onclick={() => void handleExport()}>
				<Download class="size-3.5" />
				{t('exportJson')}
			</Button>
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

	<!-- Exportar / importar preferencias de la aplicación -->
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

	<!-- Zona de peligro: borrar todos los datos -->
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
