<script lang="ts">
	import { onDestroy } from 'svelte';
	import Check from 'lucide-svelte/icons/check';
	import Copy from 'lucide-svelte/icons/copy';
	import Eye from 'lucide-svelte/icons/eye';
	import EyeOff from 'lucide-svelte/icons/eye-off';
	import RefreshCw from 'lucide-svelte/icons/refresh-cw';
	import { mcpStore } from '$lib/ai/mcp.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Switch } from '$lib/components/ui/switch';
	import { t } from '$lib/i18n';
	import { cn } from '$lib/utils';

	let draftMcpPort = $state(String(mcpStore.port));
	let mcpCopied = $state<'url' | 'token' | 'config' | 'stdio' | null>(null);
	let showMcpToken = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		draftMcpPort = String(mcpStore.port);
	});

	onDestroy(() => {
		if (copiedTimer) {
			clearTimeout(copiedTimer);
			copiedTimer = null;
		}
	});

	async function copyMcpText(kind: 'url' | 'token' | 'config' | 'stdio', value: string) {
		if (typeof navigator === 'undefined' || !navigator.clipboard) return;
		await navigator.clipboard.writeText(value);
		mcpCopied = kind;
		if (copiedTimer) clearTimeout(copiedTimer);
		copiedTimer = setTimeout(() => {
			copiedTimer = null;
			if (mcpCopied === kind) mcpCopied = null;
		}, 1800);
	}
</script>

<div class="space-y-3 rounded-lg border bg-card p-3.5">
	<div class="flex items-start justify-between gap-3">
		<div>
			<div class="flex items-center gap-2">
				<span class="text-xs font-medium">{t('mcpTitle')}</span>
				<span
					class={cn(
						'rounded-full px-2 py-0.5 text-[10px] font-medium',
						mcpStore.running
							? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
							: 'bg-muted text-muted-foreground'
					)}
				>
					{mcpStore.running ? t('mcpRunning') : t('mcpStopped')}
				</span>
			</div>
			<p class="mt-0.5 text-[11px] text-muted-foreground">{t('mcpDesc')}</p>
		</div>
		<Switch
			checked={mcpStore.enabled}
			disabled={mcpStore.busy}
			onCheckedChange={(v) => void mcpStore.setEnabled(v)}
		/>
	</div>

	<div class="grid gap-3 sm:grid-cols-[100px_minmax(0,1fr)]">
		<div class="space-y-1.5">
			<label class="block text-xs font-medium" for="mcp-port-input">
				{t('mcpPort')}
			</label>
			<input
				id="mcp-port-input"
				type="number"
				min={1024}
				max={65535}
				value={draftMcpPort}
				oninput={(e) => (draftMcpPort = (e.currentTarget as HTMLInputElement).value)}
				onblur={async () => {
					const parsed = Number(draftMcpPort);
					if (Number.isInteger(parsed)) {
						await mcpStore.setPort(parsed);
					}
					draftMcpPort = String(mcpStore.port);
				}}
				class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
			/>
		</div>

		<div class="min-w-0 space-y-1.5">
			<span class="block text-xs font-medium">{t('mcpEndpoint')}</span>
			<div class="flex min-w-0 items-center gap-1.5">
				<code class="min-w-0 flex-1 truncate rounded-md border bg-muted/40 px-2.5 py-1.5 text-[11px]">
					{mcpStore.url}
				</code>
				<Button
					type="button"
					variant="outline"
					size="icon"
					class="size-8 shrink-0"
					title={mcpCopied === 'url' ? t('mcpCopied') : t('mcpCopyUrl')}
					aria-label={t('mcpCopyUrl')}
					onclick={() => void copyMcpText('url', mcpStore.url)}
				>
					{#if mcpCopied === 'url'}
						<Check class="size-3.5 text-emerald-600 dark:text-emerald-400" />
					{:else}
						<Copy class="size-3.5" />
					{/if}
				</Button>
			</div>
		</div>
	</div>

	{#if mcpStore.token}
		<div class="min-w-0 space-y-1.5">
			<span class="block text-xs font-medium">{t('mcpAccessToken')}</span>
			<div class="flex min-w-0 items-center gap-1.5">
				<code class="min-w-0 flex-1 truncate rounded-md border bg-muted/40 px-2.5 py-1.5 font-mono text-[11px]">
					{showMcpToken ? mcpStore.token : '••••••••••••••••••••••••••••••••'}
				</code>
				<Button
					type="button"
					variant="outline"
					size="icon"
					class="size-8 shrink-0"
					title={showMcpToken ? t('mcpHideToken') : t('mcpShowToken')}
					aria-label={showMcpToken ? t('mcpHideToken') : t('mcpShowToken')}
					onclick={() => (showMcpToken = !showMcpToken)}
				>
					{#if showMcpToken}
						<EyeOff class="size-3.5" />
					{:else}
						<Eye class="size-3.5" />
					{/if}
				</Button>
				<Button
					type="button"
					variant="outline"
					size="icon"
					class="size-8 shrink-0"
					title={mcpCopied === 'token' ? t('mcpCopied') : t('mcpCopyToken')}
					aria-label={t('mcpCopyToken')}
					onclick={() => void copyMcpText('token', mcpStore.token)}
				>
					{#if mcpCopied === 'token'}
						<Check class="size-3.5 text-emerald-600 dark:text-emerald-400" />
					{:else}
						<Copy class="size-3.5" />
					{/if}
				</Button>
				<Button
					type="button"
					variant="outline"
					size="icon"
					class="size-8 shrink-0"
					disabled={mcpStore.busy}
					title={t('mcpRegenerateToken')}
					aria-label={t('mcpRegenerateToken')}
					onclick={() => void mcpStore.regenerateToken()}
				>
					<RefreshCw class="size-3.5" />
				</Button>
			</div>
		</div>
	{/if}

	<div class="space-y-1.5">
		<div class="flex items-center justify-between">
			<span class="text-[11px] font-medium text-muted-foreground">mcpServers JSON</span>
			<Button
				type="button"
				variant="ghost"
				size="sm"
				class="h-6 px-2 text-[11px]"
				onclick={() => void copyMcpText('config', mcpStore.getClientConfigJson())}
			>
				{#if mcpCopied === 'config'}
					<Check class="size-3" />
					{t('mcpCopied')}
				{:else}
					<Copy class="size-3" />
					{t('mcpCopyConfig')}
				{/if}
			</Button>
		</div>
		<pre class="overflow-x-auto rounded-md border bg-muted/40 p-2.5 text-[11px] leading-relaxed">{mcpStore.getClientConfigJson()}</pre>
	</div>

	<div class="space-y-1">
		<p class="text-[11px] text-muted-foreground">{t('mcpStdioHint')}</p>
		<div class="flex items-center gap-1.5">
			<code class="min-w-0 flex-1 truncate rounded-md border bg-muted/40 px-2.5 py-1 text-[11px]">
				{mcpStore.getStdioBridgeCommand()}
			</code>
			<Button
				type="button"
				variant="ghost"
				size="sm"
				class="h-7 shrink-0 px-2 text-[11px]"
				onclick={() => void copyMcpText('stdio', mcpStore.getStdioBridgeCommand())}
			>
				{#if mcpCopied === 'stdio'}
					<Check class="size-3" />
				{:else}
					<Copy class="size-3" />
				{/if}
			</Button>
		</div>
	</div>

	{#if mcpStore.error}
		<p class="rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
			{mcpStore.error}
		</p>
	{/if}
</div>
