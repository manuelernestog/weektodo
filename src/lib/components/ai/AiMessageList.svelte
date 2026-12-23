<script lang="ts">
	import Brain from 'lucide-svelte/icons/brain';
	import Check from 'lucide-svelte/icons/check';
	import Copy from 'lucide-svelte/icons/copy';
	import Settings from 'lucide-svelte/icons/settings';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import Undo2 from 'lucide-svelte/icons/undo-2';
	import { PROVIDER_DEFAULTS } from '$lib/ai/client';
	import type { AiChatMessage } from '$lib/ai/types';
	import { Button } from '$lib/components/ui/button';
	import { t } from '$lib/i18n';
	import { aiStore } from '$lib/stores/ai.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';
	import type { QuickSuggestion } from './ai-suggestions';
	import AiActionsCard from './AiActionsCard.svelte';
	import AiMarkdownMessage from './AiMarkdownMessage.svelte';

	interface Props {
		container?: HTMLElement | null;
		needsSetup: boolean;
		needsMemoryIntro: boolean;
		quickSuggestions: QuickSuggestion[];
		copiedMessageId: string | null;
		onCopyMessage: (msg: AiChatMessage) => void;
		onSubmitSuggestion: (prompt: string) => void;
	}

	let {
		container = $bindable<HTMLElement | null>(null),
		needsSetup,
		needsMemoryIntro,
		quickSuggestions,
		copiedMessageId,
		onCopyMessage,
		onSubmitSuggestion
	}: Props = $props();
</script>

<div bind:this={container} class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
	{#if aiStore.messages.length === 0}
		{#if needsSetup}
			<div class="mx-auto my-6 max-w-md space-y-4 rounded-xl border bg-card p-5 text-center shadow-xs">
				<div class="mx-auto flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
					<Sparkles class="size-5" />
				</div>
				<div class="space-y-1.5">
					<p class="text-sm font-semibold">{t('aiSetupTitle')}</p>
					<p class="text-xs leading-relaxed text-muted-foreground">{t('aiSetupDesc')}</p>
				</div>
				<button
					type="button"
					onclick={() => {
						uiStore.closeAi();
						uiStore.openSettings('plus');
					}}
					class="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10 cursor-pointer"
				>
					<Sparkles class="size-3.5 shrink-0" />
					<span>{t('aiSetupPlusTeaser')}</span>
				</button>
				<div class="flex flex-col gap-2 pt-1">
					<Button
						type="button"
						size="sm"
						class="h-8 text-xs"
						onclick={() => {
							aiStore.settingsTab = 'connection';
							uiStore.closeAi();
							uiStore.openSettings('ai');
						}}
					>
						<Settings class="size-3.5" />
						{t('aiConfigure')}
					</Button>
					{#if !PROVIDER_DEFAULTS[aiStore.config.provider].requiresKey}
						<button
							type="button"
							onclick={() => aiStore.markConfigured()}
							class="text-[11px] text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
						>
							{t('aiSetupUseLocal')}
						</button>
					{/if}
				</div>
			</div>
		{:else}
			<div class="space-y-4 py-6">
				{#if needsMemoryIntro}
					<div class="space-y-1.5 rounded-xl border bg-card p-4">
						<div class="flex items-center gap-2">
							<Brain class="size-3.5 shrink-0 text-muted-foreground" />
							<p class="text-xs font-semibold text-foreground">{t('aiMemoryIntroTitle')}</p>
						</div>
						<p class="text-xs leading-relaxed text-muted-foreground">
							{t('aiMemoryIntroDesc')}
						</p>
						<p class="border-l-2 border-border pl-2.5 text-[11px] leading-relaxed text-muted-foreground/85">
							{t('aiMemoryIntroExample')}
						</p>
					</div>
				{:else}
					<div class="space-y-1 text-center">
						<p class="text-sm font-medium">{t('aiEmptyTitle')}</p>
						<p class="text-xs leading-relaxed text-muted-foreground">{t('aiEmptyHint')}</p>
					</div>
				{/if}
				<div class="flex flex-col gap-2">
					{#each quickSuggestions as suggestion (suggestion.label)}
						<button
							type="button"
							onclick={() => onSubmitSuggestion(suggestion.prompt)}
							class={cn(
								'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors hover:bg-accent cursor-pointer',
								suggestion.highlight
									? 'border-primary/30 bg-primary/5 text-foreground'
									: 'bg-card text-foreground'
							)}
						>
							<span class="min-w-0 flex-1">{suggestion.label}</span>
							{#if suggestion.highlight}
								<Sparkles class="size-3.5 shrink-0 text-primary" />
							{/if}
						</button>
					{/each}
				</div>
			</div>
		{/if}
	{:else}
		{#each aiStore.messages as msg (msg.id)}
			{#if msg.role === 'user'}
				<div class="flex justify-end">
					<div class="max-w-[85%] rounded-xl border bg-muted/70 px-3 py-2 text-xs text-foreground">
						<p class="whitespace-pre-wrap">{msg.content}</p>
					</div>
				</div>
			{:else}
				<div class="space-y-2">
					{#if msg.content && msg.content !== '...'}
						<div class="group relative rounded-xl border bg-card py-2.5 pl-3 pr-9">
							<button
								type="button"
								title={copiedMessageId === msg.id ? t('aiCopiedReply') : t('aiCopyReply')}
								aria-label={copiedMessageId === msg.id ? t('aiCopiedReply') : t('aiCopyReply')}
								onclick={() => onCopyMessage(msg)}
								class="absolute top-2 right-2 inline-flex size-6 items-center justify-center rounded-md text-muted-foreground/60 transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
							>
								{#if copiedMessageId === msg.id}
									<Check class="size-3.5 text-emerald-600 dark:text-emerald-400" />
								{:else}
									<Copy class="size-3.5" />
								{/if}
							</button>
							<AiMarkdownMessage content={msg.content} />
						</div>
					{/if}

					{#if msg.memoryChange && msg.memoryChange.applied.length > 0}
						<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/35 px-2.5 py-1.5 text-[11px]">
							<div class="flex min-w-0 flex-1 items-start gap-1.5">
								<Brain class="mt-0.5 size-3.5 shrink-0 text-primary" />
								<span
									class={cn(
										'min-w-0 text-muted-foreground',
										msg.memoryChange.undone && 'line-through opacity-60'
									)}
								>
									<strong class="font-medium text-foreground">
										{msg.memoryChange.undone ? t('aiMemoryReverted') : t('aiMemoryUpdated')}:
									</strong>
									{msg.memoryChange.applied.map((c) => c.text).join(' · ')}
								</span>
							</div>
							<div class="flex shrink-0 items-center gap-1">
								{#if !msg.memoryChange.undone}
									<button
										type="button"
										onclick={() => void aiStore.undoMemoryChange(msg.id)}
										class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
									>
										<Undo2 class="size-3" />
										{t('undo')}
									</button>
								{/if}
								<button
									type="button"
									onclick={() => {
										aiStore.settingsTab = 'memory';
										uiStore.closeAi();
										uiStore.openSettings('ai');
									}}
									class="rounded px-1.5 py-0.5 text-[11px] font-medium text-primary transition-colors hover:bg-accent cursor-pointer"
								>
									{t('edit')}
								</button>
							</div>
						</div>
					{/if}

					<AiActionsCard {msg} />
				</div>
			{/if}
		{/each}

		{#if aiStore.isLoading}
			<div class="flex items-center gap-2 text-xs text-muted-foreground">
				<Sparkles class="size-3.5 animate-pulse" />
				<span>{aiStore.loadingStatus ?? t('aiThinking')}</span>
			</div>
		{/if}
	{/if}

	{#if aiStore.error}
		<div class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
			{aiStore.error}
		</div>
	{/if}
</div>
