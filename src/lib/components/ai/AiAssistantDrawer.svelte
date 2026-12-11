<script lang="ts">
	import { onDestroy } from 'svelte';
	import { cubicIn, cubicOut } from 'svelte/easing';
	import { fade, fly } from 'svelte/transition';
	import ArrowUp from 'lucide-svelte/icons/arrow-up';
	import Eraser from 'lucide-svelte/icons/eraser';
	import Mic from 'lucide-svelte/icons/mic';
	import Settings from 'lucide-svelte/icons/settings';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import Square from 'lucide-svelte/icons/square';
	import X from 'lucide-svelte/icons/x';
	import { PROVIDER_DEFAULTS } from '$lib/ai/client';
	import type { AiChatMessage } from '$lib/ai/types';
	import { Button } from '$lib/components/ui/button';
	import { pushBackLayer } from '$lib/domain/back-navigation';
	import { t } from '$lib/i18n';
	import { aiStore } from '$lib/stores/ai.svelte';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';
	import AiMessageList from './AiMessageList.svelte';
	import { computeQuickSuggestions } from './ai-suggestions';
	import { createVoiceInputController, isVoiceInputAvailable } from './voice-input';

	let promptInput = $state('');
	let inputEl = $state<HTMLTextAreaElement | null>(null);
	let messagesContainer = $state<HTMLElement | null>(null);
	let isListening = $state(false);
	let voiceHint = $state<string | null>(null);
	let copiedMessageId = $state<string | null>(null);
	let voiceAvailable = $state(false);

	const needsSetup = $derived(
		!aiStore.configured ||
			(PROVIDER_DEFAULTS[aiStore.config.provider].requiresKey && !aiStore.config.apiKey.trim())
	);
	const needsMemoryIntro = $derived(
		!needsSetup &&
			aiStore.metaLoaded &&
			aiStore.behavior.memoryEnabled &&
			!aiStore.memoryMarkdown.trim()
	);
	const quickSuggestions = $derived.by(() => {
		if (!uiStore.aiOpen || aiStore.messages.length > 0) return [];
		return computeQuickSuggestions(
			plannerStore.weekTasks,
			plannerStore.overdueCount,
			plannerStore.lists.length,
			aiStore.behavior
		);
	});

	const voice = createVoiceInputController({
		getPrompt: () => promptInput,
		setPrompt: (value) => (promptInput = value),
		setListening: (listening) => (isListening = listening),
		setHint: (hint) => (voiceHint = hint),
		focusInput: () => inputEl?.focus(),
		scrollInputToBottom: () => {
			if (inputEl) inputEl.scrollTop = inputEl.scrollHeight;
		},
		isDrawerOpen: () => uiStore.aiOpen
	});

	async function copyAssistantMessage(msg: AiChatMessage) {
		if (typeof navigator === 'undefined' || !navigator.clipboard || !msg.content) return;
		await navigator.clipboard.writeText(msg.content);
		copiedMessageId = msg.id;
		setTimeout(() => {
			if (copiedMessageId === msg.id) copiedMessageId = null;
		}, 1600);
	}

	$effect(() => {
		void uiStore.aiOpen;
		voiceAvailable = isVoiceInputAvailable();
	});

	$effect(() => {
		if (uiStore.aiOpen) {
			void aiStore.init();
			queueMicrotask(() => inputEl?.focus());
		} else {
			voice.stop(true);
			voiceHint = null;
		}
	});

	$effect(() => {
		// Vertical auto-resize; avoid CSS field-sizing: content which overflows horizontally under page zoom
		const _text = promptInput;
		const _open = uiStore.aiOpen;
		const _zoom = uiStore.zoomLevel;
		if (!_open || !inputEl) return;
		inputEl.style.height = 'auto';
		inputEl.style.height = `${Math.min(inputEl.scrollHeight, 112)}px`;
		inputEl.style.overflowY = inputEl.scrollHeight > 112 ? 'auto' : 'hidden';
	});

	$effect(() => {
		const len = aiStore.messages.length;
		const loading = aiStore.isLoading;
		if ((len > 0 || loading) && messagesContainer) {
			queueMicrotask(() => {
				if (messagesContainer) {
					messagesContainer.scrollTop = messagesContainer.scrollHeight;
				}
			});
		}
	});

	onDestroy(() => {
		voice.stop(true);
	});

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && uiStore.aiOpen) {
			uiStore.closeAi();
		}
	}

	$effect(() => {
		if (!uiStore.aiOpen) return;
		return pushBackLayer('ai-drawer', () => uiStore.closeAi());
	});

	async function submitPrompt(raw?: string) {
		if (isListening) voice.stop();
		voiceHint = null;
		const text = (raw ?? promptInput).trim();
		if (!text || aiStore.isLoading) return;
		if (!raw) promptInput = '';
		await aiStore.sendMessage(text);
	}

	function handleTextareaKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			if (event.isComposing || event.keyCode === 229) return;
			void submitPrompt();
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if uiStore.aiOpen}
	<div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
		<button
			type="button"
			aria-label={t('close')}
			onclick={() => uiStore.closeAi()}
			in:fade={{ duration: uiStore.isMobile ? 200 : 110 }}
			out:fade={{ duration: uiStore.isMobile ? 170 : 90 }}
			class="fixed inset-0 bg-black/45 sm:bg-black/35 sm:backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={t('aiAssistant')}
			in:fly={{ y: uiStore.isMobile ? 320 : 0, duration: uiStore.isMobile ? 240 : 110, opacity: uiStore.isMobile ? 1 : 0, easing: cubicOut }}
			out:fly={{ y: uiStore.isMobile ? 320 : 0, duration: uiStore.isMobile ? 190 : 90, opacity: uiStore.isMobile ? 1 : 0, easing: cubicIn }}
			class="relative z-10 flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t bg-background shadow-2xl sm:h-[600px] sm:max-h-[85dvh] sm:max-w-xl sm:rounded-xl sm:border"
		>
			<header class="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3">
				<div class="flex min-w-0 items-center gap-2">
					<Sparkles class="size-4 shrink-0 text-primary" />
					<h2 class="truncate text-sm font-semibold">{t('aiAssistant')}</h2>
					<span class="hidden truncate rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline">
						{PROVIDER_DEFAULTS[aiStore.config.provider].label}
					</span>
				</div>
				<div class="flex items-center gap-1">
					{#if aiStore.messages.length > 0}
						<Button
							variant="ghost"
							size="icon"
							class="size-7"
							title={t('aiClearChat')}
							aria-label={t('aiClearChat')}
							onclick={() => aiStore.clearChat()}
						>
							<Eraser class="size-3.5" />
						</Button>
					{/if}
					<Button
						variant="ghost"
						size="icon"
						class="size-7"
						title={t('aiConfigure')}
						aria-label={t('aiConfigure')}
						onclick={() => {
							uiStore.closeAi();
							uiStore.openSettings('ai');
						}}
					>
						<Settings class="size-3.5" />
					</Button>
					<Button
						variant="ghost"
						size="icon"
						class="size-7"
						title={t('close')}
						aria-label={t('close')}
						onclick={() => uiStore.closeAi()}
					>
						<X class="size-4" />
					</Button>
				</div>
			</header>

			<AiMessageList
				bind:container={messagesContainer}
				{needsSetup}
				{needsMemoryIntro}
				{quickSuggestions}
				{copiedMessageId}
				onCopyMessage={(msg) => void copyAssistantMessage(msg)}
				onSubmitSuggestion={(prompt) => void submitPrompt(prompt)}
			/>

			<form
				onsubmit={(e) => {
					e.preventDefault();
					void submitPrompt();
				}}
				class="shrink-0 border-t border-border/60 bg-background/95 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
			>
				{#if isListening || voiceHint}
					<div
						role="status"
						aria-live="polite"
						class="mb-2 flex items-center justify-between gap-2 px-2 text-[11px] text-muted-foreground"
					>
						<div class="flex min-w-0 items-center gap-1.5">
							{#if isListening}
								<span
									class="size-2 shrink-0 animate-pulse rounded-full bg-destructive"
									aria-hidden="true"
								></span>
								<span class="truncate font-medium text-foreground">{t('aiVoiceListening')}</span>
							{:else if voiceHint}
								<span class="leading-snug">{voiceHint}</span>
							{/if}
						</div>
						{#if !isListening && voiceHint}
							<button
								type="button"
								aria-label={t('close')}
								onclick={() => (voiceHint = null)}
								class="shrink-0 cursor-pointer rounded-full p-0.5 text-muted-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
							>
								<X class="size-3" aria-hidden="true" />
							</button>
						{/if}
					</div>
				{/if}

				<div
					class={cn(
						'flex items-end gap-1.5 rounded-[24px] border border-border/80 bg-muted/40 py-1.5 pr-1.5 pl-4 shadow-xs transition-colors focus-within:border-foreground/30 focus-within:bg-card',
						isListening && 'border-destructive/50 bg-card ring-2 ring-destructive/20'
					)}
				>
					<label for="ai-prompt-input" class="sr-only">{t('aiInputPlaceholder')}</label>
					<textarea
						id="ai-prompt-input"
						name="prompt"
						bind:this={inputEl}
						bind:value={promptInput}
						rows={1}
						enterkeyhint="send"
						placeholder={t('aiInputPlaceholder')}
						onkeydown={handleTextareaKeydown}
						oninput={() => {
							if (voiceHint) voiceHint = null;
						}}
						class="min-h-8 max-h-28 w-full min-w-0 flex-1 resize-none overflow-x-hidden overflow-y-hidden bg-transparent py-1.5 text-sm leading-5 outline-none [overflow-wrap:anywhere] placeholder:truncate placeholder:text-muted-foreground/70 sm:text-[13px]"
					></textarea>

					<div class="flex shrink-0 items-center gap-1.5">
						{#if voiceAvailable}
							<Button
								type="button"
								variant={isListening ? 'destructive' : 'ghost'}
								size="icon"
								class={cn(
									'size-9 shrink-0 rounded-full transition-all sm:size-8',
									!isListening &&
										'text-muted-foreground hover:bg-background hover:text-foreground',
									isListening && 'animate-pulse shadow-sm'
								)}
								title={isListening ? t('aiVoiceStop') : t('aiVoiceStart')}
								aria-label={isListening ? t('aiVoiceStop') : t('aiVoiceStart')}
								aria-pressed={isListening}
								disabled={aiStore.isLoading}
								onclick={() => voice.toggle(isListening)}
							>
								{#if isListening}
									<Square class="size-3 fill-current" aria-hidden="true" />
								{:else}
									<Mic class="size-4" aria-hidden="true" />
								{/if}
							</Button>
						{/if}

						<Button
							type="submit"
							size="icon"
							class="size-9 shrink-0 rounded-full shadow-xs transition-transform active:scale-95 disabled:opacity-35 sm:size-8"
							title={t('aiSend')}
							aria-label={t('aiSend')}
							disabled={aiStore.isLoading || !promptInput.trim()}
						>
							<ArrowUp class="size-4" aria-hidden="true" />
						</Button>
					</div>
				</div>
			</form>
		</div>
	</div>
{/if}
