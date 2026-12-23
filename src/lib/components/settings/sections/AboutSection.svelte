<script lang="ts">
	import Download from 'lucide-svelte/icons/download';
	import ExternalLink from 'lucide-svelte/icons/external-link';
	import Heart from 'lucide-svelte/icons/heart';
	import RefreshCw from 'lucide-svelte/icons/refresh-cw';
	import Zap from 'lucide-svelte/icons/zap';
	import appLogo from '$lib/assets/weektodo-logo.png';
	import { Button } from '$lib/components/ui/button';
	import { Switch } from '$lib/components/ui/switch';
	import { APP_INFO } from '$lib/domain/app-info';
	import { t } from '$lib/i18n';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { updaterStore } from '$lib/stores/updater.svelte';

	interface Props {
		onOpenPlus: () => void;
	}

	let { onOpenPlus }: Props = $props();
</script>

<div class="space-y-4">
	<div class="flex items-center gap-3">
		<img src={appLogo} alt={APP_INFO.name} class="size-11 shrink-0 rounded-xl object-contain" />
		<div class="min-w-0">
			<h3 class="text-sm font-semibold text-foreground">{APP_INFO.name}</h3>
			<p class="mt-0.5 text-[11px] text-muted-foreground">{t('aboutTagline')}</p>
		</div>
	</div>

	<div class="divide-y rounded-lg border bg-card">
		<div class="space-y-2.5 p-3.5">
			<div class="flex items-center justify-between gap-3">
				<span class="text-xs font-medium">{t('aboutVersion')}</span>
				<div class="flex items-center gap-2">
					<span class="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">
						v{APP_INFO.version}
					</span>
					{#if updaterStore.isSupported}
						{#if updaterStore.status === 'available'}
							<Button
								type="button"
								size="sm"
								class="h-7 gap-1.5 px-2.5 text-[11px]"
								onclick={() => void updaterStore.downloadAndInstall()}
							>
								<Download class="size-3" />
								<span>{t('aboutInstallUpdate')}</span>
							</Button>
						{:else}
							<Button
								type="button"
								variant="outline"
								size="sm"
								class="h-7 gap-1.5 px-2.5 text-[11px]"
								disabled={updaterStore.status === 'checking' ||
									updaterStore.status === 'downloading' ||
									updaterStore.status === 'ready'}
								onclick={() => void updaterStore.checkForUpdates()}
							>
								<RefreshCw
									class={updaterStore.status === 'checking' ? 'size-3 animate-spin' : 'size-3'}
								/>
								<span>
									{updaterStore.status === 'checking'
										? t('aboutCheckingUpdates')
										: t('aboutCheckUpdates')}
								</span>
							</Button>
						{/if}
					{/if}
				</div>
			</div>

			{#if updaterStore.isSupported && updaterStore.status !== 'idle' && updaterStore.status !== 'checking'}
				{#if updaterStore.status === 'up-to-date'}
					<p class="text-[11px] text-muted-foreground">{t('aboutUpToDate')}</p>
				{:else if updaterStore.status === 'available' && updaterStore.availableVersion}
					<div class="space-y-1.5 rounded-md border bg-muted/40 p-2.5">
						<p class="text-[11px] font-medium text-foreground">
							{t('aboutUpdateAvailable').replace('{version}', updaterStore.availableVersion)}
						</p>
						{#if updaterStore.releaseNotes}
							<p class="max-h-24 overflow-y-auto whitespace-pre-line text-[11px] leading-relaxed text-muted-foreground">
								{updaterStore.releaseNotes}
							</p>
						{/if}
					</div>
				{:else if updaterStore.status === 'downloading'}
					<div class="space-y-1.5">
						<p class="text-[11px] text-muted-foreground">
							{updaterStore.progressPercent !== null
								? t('aboutDownloadingUpdate').replace('{progress}', String(updaterStore.progressPercent))
								: t('aboutDownloadingUpdateIndeterminate')}
						</p>
						<div class="h-1.5 w-full overflow-hidden rounded-full bg-muted">
							<div
								class="h-full rounded-full bg-primary transition-all duration-150"
								style={`width: ${updaterStore.progressPercent ?? 100}%`}
							></div>
						</div>
					</div>
				{:else if updaterStore.status === 'ready'}
					<p class="text-[11px] text-muted-foreground">{t('aboutInstallingUpdate')}</p>
				{:else if updaterStore.status === 'error'}
					<p class="text-[11px] text-destructive">
						{updaterStore.errorMessage ?? t('aboutUpdateError')}
					</p>
				{/if}
			{/if}
		</div>

		{#if updaterStore.isSupported}
			<div class="flex items-start justify-between gap-3 p-3.5">
				<div class="space-y-0.5">
					<div class="text-xs font-medium">{t('aboutAutoCheckUpdates')}</div>
					<p class="text-[11px] text-muted-foreground">{t('aboutAutoCheckUpdatesDesc')}</p>
				</div>
				<Switch
					checked={uiStore.autoCheckUpdates}
					onCheckedChange={(val) => uiStore.setAutoCheckUpdates(Boolean(val))}
				/>
			</div>
		{/if}

		<div class="flex items-center justify-between gap-3 p-3.5">
			<span class="text-xs font-medium">{t('aboutDeveloper')}</span>
			<span class="text-xs text-muted-foreground">{APP_INFO.developer}</span>
		</div>

		<div class="flex items-center justify-between gap-3 p-3.5">
			<span class="text-xs font-medium">{t('aboutLicense')}</span>
			<span class="text-xs text-muted-foreground">{APP_INFO.license}</span>
		</div>
	</div>

	<div class="space-y-3 rounded-lg border bg-card p-3.5">
		<p class="text-[11px] leading-relaxed text-muted-foreground">{t('aboutDonateHint')}</p>
		<div class="flex flex-wrap items-center gap-1.5">
			<a
				href={APP_INFO.repositoryUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md border border-input bg-background px-2.5 text-[11px] font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
			>
				<span>{t('aboutRepository')}</span>
				<ExternalLink class="size-3 text-muted-foreground" />
			</a>

			<a
				href={APP_INFO.donateUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md bg-primary px-2.5 text-[11px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
			>
				<Heart class="size-3" />
				<span>{t('aboutDonate')}</span>
			</a>

			<Button
				type="button"
				variant="outline"
				size="sm"
				class="h-7 gap-1 whitespace-nowrap px-2.5 text-[11px]"
				onclick={onOpenPlus}
			>
				<Zap class="size-3 text-primary" />
				{t('sectionPlus')}
			</Button>
		</div>
	</div>
</div>
