<script lang="ts">
	import ArrowRight from 'lucide-svelte/icons/arrow-right';
	import Cloud from 'lucide-svelte/icons/cloud';
	import Eye from 'lucide-svelte/icons/eye';
	import EyeOff from 'lucide-svelte/icons/eye-off';
	import FolderOpen from 'lucide-svelte/icons/folder-open';
	import RefreshCw from 'lucide-svelte/icons/refresh-cw';
	import Zap from 'lucide-svelte/icons/zap';
	import { Button } from '$lib/components/ui/button';
	import { isTauriRuntime } from '$lib/db';
	import { t } from '$lib/i18n';
	import { syncStore, type SyncProviderId } from '$lib/stores/sync.svelte';
	import type { SyncProgress } from '$lib/sync/engine';
	import { pickSyncFolder } from '$lib/sync/local-folder-adapter';
	import { cn } from '$lib/utils';

	interface Props {
		onOpenPlus: () => void;
	}

	let { onOpenPlus }: Props = $props();

	const isDesktop = isTauriRuntime();

	let activeSyncProvider = $state<SyncProviderId | 'weektodo_cloud'>(syncStore.provider ?? 'local_folder');
	let draftSyncFolder = $state(syncStore.folderPath);
	let draftWebDavUrl = $state(syncStore.webdavUrl);
	let draftWebDavUser = $state(syncStore.webdavUsername);
	let draftWebDavPass = $state(syncStore.webdavPassword);
	let draftGdriveClientId = $state(syncStore.gdriveClientId);
	let draftGdriveClientSecret = $state(syncStore.gdriveClientSecret);
	let draftSyncPassphrase = $state(syncStore.passphrase);
	let showSyncPassphrase = $state(false);
	let webdavTestMessage = $state<string | null>(null);
	let webdavTestIsError = $state(false);
	let webdavTesting = $state(false);

	function formatSyncTimestamp(ts: number | null): string {
		if (!ts) return t('syncNever');
		return new Date(ts).toLocaleString();
	}

	function formatSyncProgress(progress: SyncProgress): string {
		switch (progress.phase) {
			case 'starting':
				return t('syncProgressStarting');
			case 'reading_snapshot':
				return t('syncProgressReadingSnapshot');
			case 'applying_snapshot':
				return t('syncProgressApplyingSnapshot').replace('{count}', String(progress.count ?? 0));
			case 'listing_deltas':
				return t('syncProgressListingDeltas');
			case 'applying_delta':
				return t('syncProgressApplyingDelta')
					.replace('{current}', String(progress.current ?? 0))
					.replace('{total}', String(progress.total ?? 0));
			case 'pushing_ops':
				return t('syncProgressPushingOps').replace('{count}', String(progress.count ?? 0));
			case 'uploading_snapshot':
				return t('syncProgressUploadingSnapshot');
			case 'pruning_deltas':
				return t('syncProgressPruningDeltas')
					.replace('{current}', String(progress.current ?? 0))
					.replace('{total}', String(progress.total ?? 0));
			case 'refreshing_ui':
				return t('syncProgressRefreshingUi');
		}
	}

	async function handlePickSyncFolder() {
		const selected = await pickSyncFolder();
		if (selected) {
			draftSyncFolder = selected;
		}
	}

	async function handleSaveSync(event: SubmitEvent) {
		event.preventDefault();
		if (activeSyncProvider === 'local_folder') {
			await syncStore.configureLocalFolder(draftSyncFolder, draftSyncPassphrase);
		} else if (activeSyncProvider === 'webdav') {
			await syncStore.configureWebDav(
				draftWebDavUrl,
				draftWebDavUser,
				draftWebDavPass,
				draftSyncPassphrase
			);
		} else if (activeSyncProvider === 'google_drive' && syncStore.isGoogleConnected) {
			await syncStore.configureGoogleDrivePassphrase(draftSyncPassphrase);
		}
	}

	async function handleTestWebDav() {
		webdavTesting = true;
		webdavTestMessage = null;
		webdavTestIsError = false;
		try {
			await syncStore.testWebDav(draftWebDavUrl, draftWebDavUser, draftWebDavPass);
			webdavTestMessage = t('syncTestSuccess');
		} catch (err) {
			webdavTestIsError = true;
			webdavTestMessage = err instanceof Error ? err.message : String(err);
		} finally {
			webdavTesting = false;
		}
	}

	async function handleConnectGoogleDrive() {
		await syncStore.connectGoogleDrive(
			draftGdriveClientId,
			draftGdriveClientSecret,
			draftSyncPassphrase
		);
	}
</script>

<div class="space-y-4">
	<div>
		<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
			{t('syncTitle')}
		</h3>
		<p class="mt-1 text-[11px] text-muted-foreground">{t('syncDesc')}</p>
	</div>

	<div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3.5">
		<div class="space-y-1">
			<div class="flex items-center gap-2 text-xs font-medium">
				<span class={cn('size-2 rounded-full', syncStore.enabled ? 'bg-emerald-500' : 'bg-muted-foreground/40')}></span>
				<span>{syncStore.enabled ? t('syncStatusActive') : t('syncStatusInactive')}</span>
				{#if syncStore.enabled && syncStore.provider}
					<span class="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
						{syncStore.provider === 'local_folder'
							? t('syncTabLocalFolder')
							: syncStore.provider === 'webdav'
								? t('syncTabWebDav')
								: t('syncTabGoogleDrive')}
					</span>
				{/if}
			</div>
			<p class="text-[11px] text-muted-foreground">
				{t('syncLastSynced')}: {formatSyncTimestamp(syncStore.lastSyncedAt)}
			</p>
			<p class="text-[11px] text-muted-foreground">
				{t('syncPendingOps')}: {syncStore.pendingOps}
			</p>
			{#if syncStore.isSyncing && syncStore.syncProgress}
				<p class="text-[11px] text-primary">
					{formatSyncProgress(syncStore.syncProgress)}
				</p>
			{/if}
		</div>

		{#if syncStore.enabled}
			<div class="flex items-center gap-2">
				<Button
					variant="outline"
					size="sm"
					class="h-8 text-xs"
					disabled={syncStore.isSyncing}
					onclick={() => void syncStore.syncNow()}
				>
					<RefreshCw class={cn('size-3.5', syncStore.isSyncing && 'animate-spin')} />
					{syncStore.isSyncing ? t('syncing') : t('syncNow')}
				</Button>
				<Button
					variant="ghost"
					size="sm"
					class="h-8 text-xs text-muted-foreground"
					onclick={() => syncStore.disableSync()}
				>
					{t('syncDisable')}
				</Button>
			</div>
		{/if}
	</div>

	<div class="inline-flex w-full rounded-lg border bg-muted/40 p-0.5">
		{#each [
			{ id: 'weektodo_cloud', labelKey: 'syncTabCloud' },
			{ id: 'local_folder', labelKey: 'syncTabLocalFolder' },
			{ id: 'webdav', labelKey: 'syncTabWebDav' },
			{ id: 'google_drive', labelKey: 'syncTabGoogleDrive' }
		] as const as prov (prov.id)}
			<button
				type="button"
				onclick={() => (activeSyncProvider = prov.id)}
				class={cn(
					'flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer',
					activeSyncProvider === prov.id
						? 'bg-background text-foreground shadow-xs'
						: 'text-muted-foreground hover:text-foreground'
				)}
			>
				{t(prov.labelKey)}
			</button>
		{/each}
	</div>

	{#if activeSyncProvider === 'weektodo_cloud'}
		<div class="space-y-3 rounded-lg border bg-card p-4">
			<div class="flex items-center justify-between gap-2">
				<div class="flex items-center gap-2">
					<Cloud class="size-4 text-primary" />
					<span class="text-xs font-semibold">{t('syncCloudTitle')}</span>
				</div>
				<span class="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
					{t('plusIncludedBadge')} · {t('syncCloudBadge')}
				</span>
			</div>
			<p class="text-xs leading-relaxed text-muted-foreground">{t('syncCloudDesc')}</p>
			<ul class="space-y-1.5 text-xs text-muted-foreground">
				{#each ['syncCloudBenefit1', 'syncCloudBenefit2', 'syncCloudBenefit3'] as const as key (key)}
					<li class="flex items-start gap-2">
						<span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary/70"></span>
						<span>{t(key)}</span>
					</li>
				{/each}
			</ul>
			<div class="flex justify-end border-t pt-3">
				<Button type="button" variant="outline" size="sm" class="h-8 text-xs" onclick={onOpenPlus}>
					<Zap class="size-3.5 text-primary" />
					{t('plusManageLink')}
					<ArrowRight class="size-3.5" />
				</Button>
			</div>
		</div>
	{:else}
		<form onsubmit={(e) => void handleSaveSync(e)} class="space-y-3 rounded-lg border bg-card p-3.5">
			{#if activeSyncProvider === 'local_folder'}
				<div>
					<div class="text-xs font-medium">{t('syncProviderLocalFolder')}</div>
					<p class="mt-0.5 text-[11px] text-muted-foreground">
						{t('syncProviderLocalFolderDesc')}
					</p>
				</div>

				<div class="flex gap-2">
					<input
						type="text"
						bind:value={draftSyncFolder}
						placeholder={t('syncFolderPlaceholder')}
						class="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
					/>
					{#if isDesktop}
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-8 shrink-0 text-xs"
							onclick={() => void handlePickSyncFolder()}
						>
							<FolderOpen class="size-3.5" />
							{t('syncChooseFolder')}
						</Button>
					{/if}
				</div>
				{#if !isDesktop}
					<p class="text-[11px] text-muted-foreground">{t('syncDesktopOnly')}</p>
				{/if}
			{:else if activeSyncProvider === 'webdav'}
				<div class="space-y-2.5">
					<div class="space-y-1">
						<label class="block text-xs font-medium" for="webdav-url-input">
							{t('syncWebDavUrl')}
						</label>
						<input
							id="webdav-url-input"
							type="url"
							bind:value={draftWebDavUrl}
							placeholder={t('syncWebDavUrlPlaceholder')}
							class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
						/>
					</div>
					<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
						<div class="space-y-1">
							<label class="block text-xs font-medium" for="webdav-user-input">
								{t('syncWebDavUser')}
							</label>
							<input
								id="webdav-user-input"
								type="text"
								bind:value={draftWebDavUser}
								class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
							/>
						</div>
						<div class="space-y-1">
							<label class="block text-xs font-medium" for="webdav-pass-input">
								{t('syncWebDavPassword')}
							</label>
							<input
								id="webdav-pass-input"
								type="password"
								bind:value={draftWebDavPass}
								class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
							/>
						</div>
					</div>
					{#if webdavTestMessage}
						<p
							class={cn(
								'rounded-md px-2.5 py-1.5 text-xs',
								webdavTestIsError ? 'bg-destructive/10 text-destructive' : 'bg-secondary text-foreground'
							)}
						>
							{webdavTestMessage}
						</p>
					{/if}
				</div>
			{:else}
				<div class="space-y-2.5">
					<div>
						<div class="flex items-center justify-between gap-2">
							<span class="text-xs font-medium">{t('syncTabGoogleDrive')}</span>
							<span
								class={cn(
									'rounded px-1.5 py-0.5 text-[10px] font-medium',
									syncStore.isGoogleConnected
										? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
										: 'bg-muted text-muted-foreground'
								)}
							>
								{syncStore.isGoogleConnected ? t('syncGoogleConnected') : t('syncGoogleNotConnected')}
							</span>
						</div>
						<p class="mt-0.5 text-[11px] text-muted-foreground">{t('syncGoogleDesc')}</p>
					</div>

					{#if !draftGdriveClientId.trim()}
						<p class="rounded-md bg-muted px-2.5 py-1.5 text-[11px] text-muted-foreground">
							{t('syncGoogleMissingEnv')}
						</p>
					{/if}

					<details class="rounded-md border bg-muted/20 px-2.5 py-1.5">
						<summary class="cursor-pointer select-none text-[11px] font-medium text-muted-foreground hover:text-foreground">
							{t('syncGoogleAdvanced')}
						</summary>
						<div class="mt-2 space-y-2 pb-1">
							<div class="space-y-1">
								<label class="block text-xs font-medium" for="gdrive-client-id-input">
									{t('syncGoogleClientId')}
								</label>
								<input
									id="gdrive-client-id-input"
									type="text"
									bind:value={draftGdriveClientId}
									placeholder="xxxx.apps.googleusercontent.com"
									class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
								/>
							</div>
							<div class="space-y-1">
								<label class="block text-xs font-medium" for="gdrive-client-secret-input">
									{t('syncGoogleClientSecret')}
								</label>
								<input
									id="gdrive-client-secret-input"
									type="password"
									bind:value={draftGdriveClientSecret}
									class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
								/>
								<p class="text-[11px] text-muted-foreground">
									{t('syncGoogleCredentialsHint')}
								</p>
							</div>
						</div>
					</details>
				</div>
			{/if}

			<div class="space-y-1.5 border-t pt-3">
				<label class="block text-xs font-medium" for="sync-passphrase-input">
					{t('syncPassphraseLabel')}
				</label>
				<div class="flex gap-1.5">
					<input
						id="sync-passphrase-input"
						type={showSyncPassphrase ? 'text' : 'password'}
						bind:value={draftSyncPassphrase}
						placeholder={t('syncPassphrasePlaceholder')}
						class="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
					/>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="size-8 shrink-0"
						aria-label={t('close')}
						onclick={() => (showSyncPassphrase = !showSyncPassphrase)}
					>
						{#if showSyncPassphrase}
							<EyeOff class="size-3.5" />
						{:else}
							<Eye class="size-3.5" />
						{/if}
					</Button>
				</div>
				<p class="text-[11px] text-muted-foreground">{t('syncPassphraseHint')}</p>
			</div>

			{#if syncStore.lastError}
				<p class="rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
					{syncStore.lastError}
				</p>
			{/if}

			<div class="flex flex-wrap justify-end gap-2">
				{#if activeSyncProvider === 'local_folder'}
					<Button
						type="submit"
						size="sm"
						class="h-8 text-xs"
						disabled={syncStore.isSyncing || !draftSyncFolder.trim()}
					>
						{syncStore.isSyncing ? t('syncing') : t('syncEnable')}
					</Button>
				{:else if activeSyncProvider === 'webdav'}
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="h-8 text-xs"
						disabled={webdavTesting || !draftWebDavUrl.trim()}
						onclick={() => void handleTestWebDav()}
					>
						{t('syncTestConnection')}
					</Button>
					<Button
						type="submit"
						size="sm"
						class="h-8 text-xs"
						disabled={syncStore.isSyncing || !draftWebDavUrl.trim()}
					>
						{syncStore.isSyncing ? t('syncing') : t('syncEnable')}
					</Button>
				{:else}
					<Button
						type="button"
						variant={syncStore.isGoogleConnected ? 'outline' : 'default'}
						size="sm"
						class="h-8 text-xs"
						disabled={syncStore.isSyncing || !draftGdriveClientId.trim()}
						onclick={() => void handleConnectGoogleDrive()}
					>
						{syncStore.isGoogleConnected ? t('syncGoogleReconnect') : t('syncGoogleConnect')}
					</Button>
					{#if syncStore.isGoogleConnected}
						<Button type="submit" size="sm" class="h-8 text-xs" disabled={syncStore.isSyncing}>
							{syncStore.isSyncing ? t('syncing') : t('syncEnable')}
						</Button>
					{/if}
				{/if}
			</div>
		</form>
	{/if}
</div>
