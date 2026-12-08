<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import ArrowRight from 'lucide-svelte/icons/arrow-right';
	import Check from 'lucide-svelte/icons/check';
	import Copy from 'lucide-svelte/icons/copy';
	import Eye from 'lucide-svelte/icons/eye';
	import EyeOff from 'lucide-svelte/icons/eye-off';
	import RefreshCw from 'lucide-svelte/icons/refresh-cw';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import Zap from 'lucide-svelte/icons/zap';
	import { PROVIDER_DEFAULTS } from '$lib/ai/client';
	import { mcpStore } from '$lib/ai/mcp.svelte';
	import { getMemoryTemplate } from '$lib/ai/schedule-analysis';
	import type { AiProviderId } from '$lib/ai/types';
	import { Button } from '$lib/components/ui/button';
	import { Switch } from '$lib/components/ui/switch';
	import { isTauriRuntime } from '$lib/db';
	import { formatHourLabel } from '$lib/domain/dates';
	import { i18n, t } from '$lib/i18n';
	import { aiStore } from '$lib/stores/ai.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	interface Props {
		onOpenPlus: () => void;
	}

	let { onOpenPlus }: Props = $props();

	const isDesktop = isTauriRuntime();
	const providers: AiProviderId[] = ['lmstudio', 'ollama', 'openai', 'gemini', 'anthropic'];
	const orderedWeekdays = $derived(
		uiStore.weekStartsOn === 0 ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0]
	);
	const dayChips = $derived(
		i18n.locale === 'es' ? ['D', 'L', 'M', 'X', 'J', 'V', 'S'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S']
	);

	let aiPreviewCloud = $state(false);
	let aiTestMessage = $state<string | null>(null);
	let aiTestIsError = $state(false);
	let aiTesting = $state(false);
	let aiDetecting = $state(false);
	let draftMcpPort = $state(String(mcpStore.port));
	let mcpCopied = $state<'url' | 'token' | 'config' | 'stdio' | null>(null);
	let showMcpToken = $state(false);

	let draftMemory = $state(aiStore.memoryMarkdown);
	let memoryFocused = $state(false);
	let memoryDirty = $state(false);
	let memorySaveTimer: ReturnType<typeof setTimeout> | null = null;

	const activeTab = $derived(
		!isDesktop && aiStore.settingsTab === 'mcp' ? 'connection' : aiStore.settingsTab
	);

	onMount(() => {
		void aiStore.init().then(() => {
			if (!memoryDirty) {
				draftMemory = aiStore.memoryMarkdown;
			}
		});
	});

	$effect(() => {
		const external = aiStore.memoryMarkdown;
		if (!memoryFocused && !memoryDirty && draftMemory !== external) {
			draftMemory = external;
		}
	});

	$effect(() => {
		draftMcpPort = String(mcpStore.port);
	});

	onDestroy(() => {
		if (memorySaveTimer) {
			clearTimeout(memorySaveTimer);
			memorySaveTimer = null;
		}
		if (memoryDirty) {
			void aiStore.setMemoryMarkdown(draftMemory);
		}
	});

	function handleMemoryInput(value: string) {
		draftMemory = value;
		memoryDirty = true;
		if (memorySaveTimer) clearTimeout(memorySaveTimer);
		memorySaveTimer = setTimeout(() => {
			memorySaveTimer = null;
			memoryDirty = false;
			void aiStore.setMemoryMarkdown(draftMemory);
		}, 400);
	}

	function flushMemorySave() {
		memoryFocused = false;
		if (memorySaveTimer) {
			clearTimeout(memorySaveTimer);
			memorySaveTimer = null;
		}
		if (memoryDirty) {
			memoryDirty = false;
			void aiStore.setMemoryMarkdown(draftMemory);
		}
	}

	function handleInsertTemplate() {
		const template = getMemoryTemplate(i18n.locale);
		const next = draftMemory.trim() ? `${draftMemory.trim()}\n\n${template}` : template;
		draftMemory = next;
		memoryDirty = false;
		void aiStore.setMemoryMarkdown(next);
	}

	function handleClearMemory() {
		draftMemory = '';
		memoryDirty = false;
		void aiStore.setMemoryMarkdown('');
	}

	function togglePlanningDay(dayNum: number) {
		const current = aiStore.behavior.activeDays;
		const exists = current.includes(dayNum);
		if (exists && current.length <= 1) return;
		const next = exists ? current.filter((d) => d !== dayNum) : [...current, dayNum];
		void aiStore.updateBehavior({ activeDays: next });
	}

	async function copyMcpText(kind: 'url' | 'token' | 'config' | 'stdio', value: string) {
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
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div>
			<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
				{t('sectionAi')}
			</h3>
		</div>
	</div>

	<div class="inline-flex flex-wrap rounded-lg border bg-muted/40 p-0.5">
		{#each (
			[
				{ id: 'connection', label: t('aiTabConnection') },
				{ id: 'behavior', label: t('aiTabBehavior') },
				{ id: 'memory', label: t('aiTabMemory') },
				...(isDesktop ? [{ id: 'mcp' as const, label: t('aiTabMcp') }] : [])
			] satisfies { id: 'connection' | 'behavior' | 'memory' | 'mcp'; label: string }[]
		) as tab (tab.id)}
			<Button
				type="button"
				variant={activeTab === tab.id ? 'secondary' : 'ghost'}
				size="sm"
				class="h-7 px-2.5 text-xs"
				onclick={() => (aiStore.settingsTab = tab.id)}
			>
				{tab.label}
			</Button>
		{/each}
	</div>

	{#if activeTab === 'connection'}
		<div class="space-y-3 rounded-lg border bg-card p-3.5">
			<p class="text-[11px] text-muted-foreground">{t('aiDesc')}</p>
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
						<button
							type="button"
							disabled={aiDetecting}
							onclick={() => void handleDetectAiModels()}
							class="text-[11px] font-medium text-primary hover:underline cursor-pointer disabled:opacity-50"
						>
							{t('aiDetectModels')}
						</button>
					</div>
					<input
						id="ai-model-input"
						type="text"
						value={aiStore.config.model}
						oninput={(e) => aiStore.updateConfig({ model: (e.currentTarget as HTMLInputElement).value })}
						class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-foreground/45"
					/>
					{#if aiStore.availableModels.length > 0}
						<div class="flex max-h-24 flex-wrap gap-1 overflow-y-auto pt-1">
							{#each aiStore.availableModels.slice(0, 16) as modelName (modelName)}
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
	{:else if activeTab === 'behavior'}
		<div class="space-y-3">
			<div class="divide-y rounded-lg border bg-card">
				<div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
					<div>
						<span class="text-xs font-medium">{t('aiPlanWindow')}</span>
						<p class="mt-0.5 text-[11px] text-muted-foreground">{t('aiPlanWindowDesc')}</p>
					</div>
					<div class="flex items-center gap-2 text-xs">
						<label class="flex items-center gap-1.5 text-muted-foreground">
							<span>{t('startHour')}</span>
							<select
								value={aiStore.behavior.planStartHour}
								onchange={(e) => {
									const nextStart = Number((e.currentTarget as HTMLSelectElement).value);
									const nextEnd =
										aiStore.behavior.planEndHour <= nextStart
											? Math.min(23, nextStart + 1)
											: aiStore.behavior.planEndHour;
									void aiStore.updateBehavior({ planStartHour: nextStart, planEndHour: nextEnd });
								}}
								class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-foreground/45"
							>
								{#each Array.from({ length: 23 }, (_, i) => i) as hour (hour)}
									<option value={hour}>{formatHourLabel(hour, uiStore.timeFormat)}</option>
								{/each}
							</select>
						</label>
						<label class="flex items-center gap-1.5 text-muted-foreground">
							<span>{t('endHour')}</span>
							<select
								value={aiStore.behavior.planEndHour}
								onchange={(e) => {
									const nextEnd = Number((e.currentTarget as HTMLSelectElement).value);
									const nextStart =
										aiStore.behavior.planStartHour >= nextEnd
											? Math.max(0, nextEnd - 1)
											: aiStore.behavior.planStartHour;
									void aiStore.updateBehavior({ planStartHour: nextStart, planEndHour: nextEnd });
								}}
								class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-foreground/45"
							>
								{#each Array.from({ length: 23 }, (_, i) => i + 1) as hour (hour)}
									<option value={hour}>{formatHourLabel(hour, uiStore.timeFormat)}</option>
								{/each}
							</select>
						</label>
					</div>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
					<span class="text-xs font-medium">{t('aiActiveDays')}</span>
					<div class="flex items-center gap-1">
						{#each orderedWeekdays as dayNum (dayNum)}
							{@const active = aiStore.behavior.activeDays.includes(dayNum)}
							{@const isLastActive = active && aiStore.behavior.activeDays.length <= 1}
							<button
								type="button"
								disabled={isLastActive}
								onclick={() => togglePlanningDay(dayNum)}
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
					<div class="max-w-sm space-y-0.5">
						<span class="text-xs font-medium">{t('aiDefaultDuration')}</span>
						<p class="text-[11px] text-muted-foreground">{t('aiDefaultDurationDesc')}</p>
					</div>
					<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
						{#each [30, 45, 60, 90] as mins (mins)}
							<Button
								type="button"
								variant={aiStore.behavior.defaultDurationMinutes === mins ? 'secondary' : 'ghost'}
								size="sm"
								class="h-7 px-2.5 text-xs"
								onclick={() => void aiStore.updateBehavior({ defaultDurationMinutes: mins })}
							>
								{mins}m
							</Button>
						{/each}
					</div>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
					<div class="max-w-sm space-y-0.5">
						<span class="text-xs font-medium">{t('aiBufferMinutes')}</span>
						<p class="text-[11px] text-muted-foreground">{t('aiBufferMinutesDesc')}</p>
					</div>
					<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
						{#each [0, 5, 10, 15] as mins (mins)}
							<Button
								type="button"
								variant={aiStore.behavior.bufferMinutes === mins ? 'secondary' : 'ghost'}
								size="sm"
								class="h-7 px-2.5 text-xs"
								onclick={() => void aiStore.updateBehavior({ bufferMinutes: mins })}
							>
								{mins}m
							</Button>
						{/each}
					</div>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
					<div class="max-w-sm space-y-0.5">
						<span class="text-xs font-medium">{t('aiMaxDailyHours')}</span>
						<p class="text-[11px] text-muted-foreground">{t('aiMaxDailyHoursDesc')}</p>
					</div>
					<select
						aria-label={t('aiMaxDailyHours')}
						value={aiStore.behavior.maxDailyHours}
						onchange={(e) =>
							void aiStore.updateBehavior({
								maxDailyHours: Number((e.currentTarget as HTMLSelectElement).value)
							})}
						class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-foreground/45"
					>
						{#each [3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 24] as hrs (hrs)}
							<option value={hrs}>{hrs}h</option>
						{/each}
					</select>
				</div>

				<div class="flex items-start justify-between gap-3 p-3.5">
					<div class="space-y-0.5">
						<div class="text-xs font-medium">{t('aiMemoryEnabled')}</div>
						<p class="text-[11px] text-muted-foreground">{t('aiMemoryEnabledDesc')}</p>
					</div>
					<Switch
						checked={aiStore.behavior.memoryEnabled}
						onCheckedChange={(val) => void aiStore.updateBehavior({ memoryEnabled: Boolean(val) })}
					/>
				</div>
			</div>

			<div class="flex justify-end">
				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="h-7 text-xs text-muted-foreground hover:text-foreground"
					onclick={() => void aiStore.resetBehavior()}
				>
					<RotateCcw class="size-3.5" />
					{t('aiResetBehavior')}
				</Button>
			</div>
		</div>
	{:else if activeTab === 'memory'}
		<div class="space-y-3 rounded-lg border bg-card p-3.5">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="flex items-center gap-2">
					<span class="text-xs font-medium">{t('aiMemoryTitle')}</span>
					<span
						class={cn(
							'rounded-full px-2 py-0.5 text-[10px] font-medium',
							aiStore.behavior.memoryEnabled
								? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
								: 'bg-muted text-muted-foreground'
						)}
					>
						{aiStore.behavior.memoryEnabled ? t('aiMemoryActiveBadge') : t('aiMemoryPausedBadge')}
					</span>
				</div>
				<div class="flex items-center gap-1.5">
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="h-7 text-xs"
						onclick={handleInsertTemplate}
					>
						{t('aiMemoryInsertTemplate')}
					</Button>
					{#if draftMemory.trim()}
						<Button
							type="button"
							variant="ghost"
							size="sm"
							class="h-7 text-xs text-muted-foreground hover:text-foreground"
							onclick={handleClearMemory}
						>
							{t('aiMemoryClear')}
						</Button>
					{/if}
				</div>
			</div>

			<textarea
				aria-label={t('aiMemoryTitle')}
				value={draftMemory}
				placeholder={t('aiMemoryPlaceholder')}
				onfocus={() => (memoryFocused = true)}
				onblur={flushMemorySave}
				oninput={(e) => handleMemoryInput((e.currentTarget as HTMLTextAreaElement).value)}
				class="min-h-56 w-full resize-y rounded-md border border-input bg-background p-2.5 font-mono text-xs leading-relaxed text-foreground outline-none focus:border-foreground/45"
			></textarea>

			<p class="text-[11px] leading-relaxed text-muted-foreground">
				{t('aiMemoryHint')}
			</p>
		</div>
	{:else if activeTab === 'mcp' && isDesktop}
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
	{/if}
</div>
