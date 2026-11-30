<script lang="ts">
	import ArrowRight from 'lucide-svelte/icons/arrow-right';
	import Check from 'lucide-svelte/icons/check';
	import Copy from 'lucide-svelte/icons/copy';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import Zap from 'lucide-svelte/icons/zap';
	import { PROVIDER_DEFAULTS } from '$lib/ai/client';
	import { mcpStore } from '$lib/ai/mcp.svelte';
	import type { AiProviderId } from '$lib/ai/types';
	import { Button } from '$lib/components/ui/button';
	import { Switch } from '$lib/components/ui/switch';
	import { isTauriRuntime } from '$lib/db';
	import { t } from '$lib/i18n';
	import { aiStore } from '$lib/stores/ai.svelte';
	import { cn } from '$lib/utils';

	interface Props {
		onOpenPlus: () => void;
	}

	let { onOpenPlus }: Props = $props();

	const isDesktop = isTauriRuntime();
	const providers: AiProviderId[] = ['lmstudio', 'ollama', 'openai', 'gemini', 'anthropic'];

	let aiPreviewCloud = $state(false);
	let aiTestMessage = $state<string | null>(null);
	let aiTestIsError = $state(false);
	let aiTesting = $state(false);
	let aiDetecting = $state(false);
	let draftMcpPort = $state(String(mcpStore.port));
	let mcpCopied = $state<'url' | 'config' | 'stdio' | null>(null);

	async function copyMcpText(kind: 'url' | 'config' | 'stdio', value: string) {
		if (typeof navigator === 'undefined' || !navigator.clipboard) return;
		await navigator.clipboard.writeText(value);
		mcpCopied = kind;
		setTimeout(() => {
			if (mcpCopied === kind) mcpCopied = null;
		}, 1800);
	}

	async function handleDetectAiModels() {
		aiDetecting = true;
		aiTestMessage = null;
		aiTestIsError = false;
		try {
			const models = await aiStore.detectModels();
			if (models.length > 0) {
				aiTestMessage = `${t('aiModelsFound')}: ${models.slice(0, 3).join(', ')}`;
			}
		} catch (err) {
			aiTestIsError = true;
			aiTestMessage = err instanceof Error ? err.message : String(err);
		} finally {
			aiDetecting = false;
		}
	}

	async function handleTestAiConnection() {
		aiTesting = true;
		aiTestMessage = null;
		aiTestIsError = false;
		try {
			const info = await aiStore.testConnection();
			aiTestMessage = `${t('aiTestSuccess')}: ${info}`;
		} catch (err) {
			aiTestIsError = true;
			aiTestMessage = err instanceof Error ? err.message : String(err);
		} finally {
			aiTesting = false;
		}
	}
</script>

<div class="space-y-4">
	<div>
		<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
			{t('sectionAi')}
		</h3>
		<p class="mt-1 text-[11px] text-muted-foreground">{t('aiDesc')}</p>
	</div>

	<div class="space-y-3 rounded-lg border bg-card p-3.5">
		<div class="space-y-1.5">
			<span class="block text-xs font-medium">{t('aiProvider')}</span>
			<div class="flex flex-wrap gap-1.5">
				<Button
					type="button"
					variant={aiPreviewCloud ? 'secondary' : 'outline'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => {
						aiTestMessage = null;
						aiPreviewCloud = true;
					}}
				>
					<Sparkles class="size-3 text-primary" />
					{t('aiProviderCloud')}
				</Button>
				{#each providers as provId (provId)}
					<Button
						type="button"
						variant={!aiPreviewCloud && aiStore.config.provider === provId ? 'secondary' : 'outline'}
						size="sm"
						class="h-7 px-2.5 text-xs"
						onclick={() => {
							aiPreviewCloud = false;
							aiTestMessage = null;
							aiStore.setProvider(provId);
						}}
					>
						{PROVIDER_DEFAULTS[provId].label}
					</Button>
				{/each}
			</div>
		</div>

		{#if aiPreviewCloud}
			<div class="space-y-3 border-t pt-3">
				<div class="flex items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<Sparkles class="size-4 text-primary" />
						<span class="text-xs font-semibold">{t('aiCloudTitle')}</span>
					</div>
					<span class="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
						{t('plusIncludedBadge')} · {t('plusBadge')}
					</span>
				</div>
				<p class="text-xs leading-relaxed text-muted-foreground">{t('aiCloudDesc')}</p>
				<ul class="space-y-1.5 text-xs text-muted-foreground">
					{#each ['aiCloudBenefit1', 'aiCloudBenefit2', 'aiCloudBenefit3'] as const as key (key)}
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
			{#if aiStore.config.provider === 'lmstudio' || aiStore.config.provider === 'ollama' || aiStore.config.provider === 'openai'}
				<div class="space-y-1">
					<label class="block text-xs font-medium" for="ai-baseurl-input">
						{t('aiBaseUrl')}
					</label>
					<input
						id="ai-baseurl-input"
						type="url"
						value={aiStore.config.baseUrl}
						oninput={(e) => aiStore.updateConfig({ baseUrl: (e.currentTarget as HTMLInputElement).value })}
						class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
					/>
				</div>
			{/if}

			<div class="space-y-1">
				<div class="flex items-center justify-between gap-2">
					<label class="block text-xs font-medium" for="ai-model-input">
						{t('aiModel')}
					</label>
					{#if aiStore.config.provider === 'lmstudio' || aiStore.config.provider === 'ollama' || aiStore.config.provider === 'openai'}
						<button
							type="button"
							disabled={aiDetecting}
							onclick={() => void handleDetectAiModels()}
							class="text-[11px] font-medium text-primary hover:underline cursor-pointer disabled:opacity-50"
						>
							{t('aiDetectModels')}
						</button>
					{/if}
				</div>
				<input
					id="ai-model-input"
					type="text"
					value={aiStore.config.model}
					oninput={(e) => aiStore.updateConfig({ model: (e.currentTarget as HTMLInputElement).value })}
					class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
				/>
				{#if aiStore.availableModels.length > 0}
					<div class="flex flex-wrap gap-1 pt-1">
						{#each aiStore.availableModels.slice(0, 8) as modelName (modelName)}
							<button
								type="button"
								onclick={() => aiStore.updateConfig({ model: modelName })}
								class={cn(
									'rounded border px-2 py-0.5 text-[10px] transition-colors cursor-pointer',
									aiStore.config.model === modelName
										? 'border-primary/40 bg-secondary font-medium text-foreground'
										: 'bg-background text-muted-foreground hover:text-foreground'
								)}
							>
								{modelName}
							</button>
						{/each}
					</div>
				{/if}
			</div>

			<div class="space-y-1">
				<label class="block text-xs font-medium" for="ai-apikey-input">
					{PROVIDER_DEFAULTS[aiStore.config.provider].requiresKey
						? t('aiApiKey')
						: t('aiApiKeyOptional')}
				</label>
				<input
					id="ai-apikey-input"
					type="password"
					value={aiStore.config.apiKey}
					oninput={(e) => aiStore.updateConfig({ apiKey: (e.currentTarget as HTMLInputElement).value })}
					class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
				/>
			</div>

			{#if aiTestMessage}
				<p
					class={cn(
						'rounded-md px-2.5 py-1.5 text-xs',
						aiTestIsError ? 'bg-destructive/10 text-destructive' : 'bg-secondary text-foreground'
					)}
				>
					{aiTestMessage}
				</p>
			{/if}

			<div class="flex justify-end">
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="h-8 text-xs"
					disabled={aiTesting}
					onclick={() => void handleTestAiConnection()}
				>
					{t('aiTestConnection')}
				</Button>
			</div>
		{/if}
	</div>

	{#if isDesktop}
		<!-- Servidor MCP local para clientes externos -->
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
						onblur={() => {
							const parsed = Number(draftMcpPort);
							if (Number.isInteger(parsed)) void mcpStore.setPort(parsed);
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
	{/if}
</div>
