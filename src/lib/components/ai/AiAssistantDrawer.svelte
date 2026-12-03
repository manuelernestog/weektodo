<script lang="ts">
	import { onDestroy } from 'svelte';
	import ArrowUp from 'lucide-svelte/icons/arrow-up';
	import Check from 'lucide-svelte/icons/check';
	import Eraser from 'lucide-svelte/icons/eraser';
	import Mic from 'lucide-svelte/icons/mic';
	import Settings from 'lucide-svelte/icons/settings';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import Square from 'lucide-svelte/icons/square';
	import X from 'lucide-svelte/icons/x';
	import { describeAiAction, PROVIDER_DEFAULTS } from '$lib/ai/client';
	import type { AiChatMessage, AiProposedAction } from '$lib/ai/types';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { isTauriRuntime } from '$lib/db';
	import { i18n, t } from '$lib/i18n';
	import { aiStore } from '$lib/stores/ai.svelte';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	type SpeechRecognitionResultLike = {
		isFinal: boolean;
		0: { transcript: string };
	};

	type SpeechRecognitionEventLike = Event & {
		results: ArrayLike<SpeechRecognitionResultLike>;
	};

	type SpeechRecognitionErrorEventLike = Event & {
		error: string;
	};

	type SpeechRecognitionInstance = {
		lang: string;
		continuous: boolean;
		interimResults: boolean;
		onresult: ((event: SpeechRecognitionEventLike) => void) | null;
		onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
		onend: (() => void) | null;
		start: () => void;
		stop: () => void;
		abort: () => void;
	};

	let promptInput = $state('');
	let inputEl = $state<HTMLTextAreaElement | null>(null);
	let messagesContainer = $state<HTMLElement | null>(null);
	let isListening = $state(false);
	let voiceHint = $state<string | null>(null);

	let recognition: SpeechRecognitionInstance | null = null;
	let voiceBaseText = '';

	function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
		if (typeof window === 'undefined') return null;
		const win = window as unknown as {
			SpeechRecognition?: new () => SpeechRecognitionInstance;
			webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
		};
		return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
	}

	function isVoiceInputAvailable(): boolean {
		// Unbundled macOS Tauri dev binaries lack a signed .app bundle, so macOS TCC
		// terminates the process with SIGABRT when WKWebView starts SpeechRecognition.
		const isMacDevTauri =
			import.meta.env.DEV &&
			isTauriRuntime() &&
			typeof navigator !== 'undefined' &&
			/Mac/i.test(navigator.platform || navigator.userAgent);
		if (isMacDevTauri) return false;
		return getSpeechRecognitionCtor() !== null;
	}

	const voiceAvailable = isVoiceInputAvailable();

	function resolveSpeechLang(): string {
		const nav = typeof navigator !== 'undefined' ? navigator.language : '';
		if (nav && nav.toLowerCase().startsWith(i18n.locale)) return nav;
		return i18n.locale === 'es' ? 'es-ES' : 'en-US';
	}

	function stopVoiceInput(abort = false) {
		if (recognition) {
			recognition.onresult = null;
			recognition.onerror = null;
			recognition.onend = null;
			try {
				if (abort) {
					recognition.abort();
				} else {
					recognition.stop();
				}
			} catch {
			}
			recognition = null;
		}
		isListening = false;
	}

	function toggleVoiceInput() {
		voiceHint = null;
		if (isListening) {
			stopVoiceInput();
			inputEl?.focus();
			return;
		}

		if (!isVoiceInputAvailable()) {
			inputEl?.focus();
			voiceHint = t('aiVoiceUnavailable');
			return;
		}

		const RecognitionCtor = getSpeechRecognitionCtor();
		if (!RecognitionCtor) {
			inputEl?.focus();
			voiceHint = t('aiVoiceUnavailable');
			return;
		}

		const rec = new RecognitionCtor();
		rec.lang = resolveSpeechLang();
		rec.continuous = true;
		rec.interimResults = true;
		voiceBaseText = promptInput;

		rec.onresult = (event) => {
			let transcript = '';
			for (let i = 0; i < event.results.length; i++) {
				const segment = event.results[i]?.[0]?.transcript ?? '';
				if (segment) {
					transcript += segment;
				}
			}
			const cleanTranscript = transcript.trimStart();
			if (!cleanTranscript) {
				promptInput = voiceBaseText;
				return;
			}
			const needsSpace =
				voiceBaseText.length > 0 && !/\s$/.test(voiceBaseText);
			promptInput = `${voiceBaseText}${needsSpace ? ' ' : ''}${cleanTranscript}`;
			queueMicrotask(() => {
				if (inputEl) {
					inputEl.scrollTop = inputEl.scrollHeight;
				}
			});
		};

		rec.onerror = (event) => {
			const code = event.error;
			stopVoiceInput();
			if (code === 'aborted') return;
			if (code === 'no-speech') {
				voiceHint = t('aiVoiceNoSpeech');
			} else {
				inputEl?.focus();
				voiceHint = t('aiVoiceDenied');
			}
		};

		rec.onend = () => {
			isListening = false;
			recognition = null;
		};

		try {
			rec.start();
			recognition = rec;
			isListening = true;
		} catch {
			stopVoiceInput();
			inputEl?.focus();
			voiceHint = t('aiVoiceDenied');
		}
	}

	function describeActionForMessage(action: AiProposedAction, msg: AiChatMessage): string {
		return describeAiAction(action, {
			getTaskTitle: (id: string) =>
				plannerStore.getTaskByIdFromCache(id)?.title ?? msg.resolvedTitles?.[id] ?? null,
			getListTitle: (id: string) =>
				plannerStore.getListTitleById(id) ?? msg.resolvedTitles?.[id] ?? null,
			getSpaceTitle: (id: string) =>
				plannerStore.getSpaceTitleById(id) ?? msg.resolvedTitles?.[id] ?? null,
			locale: i18n.locale,
			timeFormat: uiStore.timeFormat
		});
	}

	$effect(() => {
		if (uiStore.aiOpen) {
			queueMicrotask(() => {
				inputEl?.focus();
			});
		} else {
			stopVoiceInput(true);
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
		stopVoiceInput(true);
	});

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && uiStore.aiOpen) {
			uiStore.closeAi();
		}
	}

	async function submitPrompt(raw?: string) {
		if (isListening) stopVoiceInput();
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
			class="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={t('aiAssistant')}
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

			<div bind:this={messagesContainer} class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
				{#if aiStore.messages.length === 0}
					<div class="space-y-4 py-6">
						<div class="space-y-1 text-center">
							<p class="text-sm font-medium">{t('aiEmptyTitle')}</p>
							<p class="text-xs leading-relaxed text-muted-foreground">{t('aiEmptyHint')}</p>
						</div>
						<div class="flex flex-col gap-2">
							{#each [t('aiPromptToday'), t('aiPromptCreateSample'), t('aiPromptScheduleToday')] as sample (sample)}
								<button
									type="button"
									onclick={() => void submitPrompt(sample)}
									class="rounded-lg border bg-card px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-accent cursor-pointer"
								>
									{sample}
								</button>
							{/each}
						</div>
					</div>
				{:else}
					{#each aiStore.messages as msg (msg.id)}
						{#if msg.role === 'user'}
							<div class="flex justify-end">
								<div class="max-w-[85%] rounded-xl bg-primary px-3 py-2 text-xs text-primary-foreground">
									<p class="whitespace-pre-wrap">{msg.content}</p>
								</div>
							</div>
						{:else}
							<div class="space-y-2">
								{#if msg.content && msg.content !== '...'}
									<div class="rounded-xl border bg-card px-3 py-2.5 text-xs leading-relaxed">
										<p class="whitespace-pre-wrap">{msg.content}</p>
									</div>
								{/if}

								{#if msg.actions && msg.actions.length > 0}
									{@const selected = msg.selectedIndices ?? []}
									<div class="space-y-2 rounded-xl border bg-muted/30 p-3">
										<div class="flex items-center justify-between gap-2">
											<span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
												{t('aiProposedActions')} ({msg.actions.length})
											</span>
											{#if msg.applied && msg.applySummary}
												<span class="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
													<Check class="size-3" />
													{msg.applySummary}
												</span>
											{:else if msg.cancelled}
												<span class="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
													<X class="size-3" />
													{t('aiCancelled')}
												</span>
											{/if}
										</div>

										<div class="space-y-1.5">
											{#each msg.actions as action, idx (`${msg.id}-${idx}`)}
												{@const checked = selected.includes(idx)}
												<div
													class={cn(
														'flex items-start gap-2 rounded-lg border bg-background px-2.5 py-2 text-xs',
														action.type === 'delete_task' && 'border-destructive/30'
													)}
												>
													<div class="pt-0.5">
														<Checkbox
															{checked}
															disabled={Boolean(msg.applied || msg.applying || msg.cancelled)}
															onCheckedChange={() => aiStore.toggleActionSelection(msg.id, idx)}
														/>
													</div>
													<span
														class={cn(
															'min-w-0 flex-1 leading-snug',
															action.type === 'delete_task' && 'text-destructive',
															msg.cancelled && 'opacity-55 line-through'
														)}
													>
														{describeActionForMessage(action, msg)}
													</span>
												</div>
											{/each}
										</div>

										{#if !msg.applied && !msg.cancelled}
											<div class="flex items-center justify-end gap-2 pt-1">
												<Button
													variant="ghost"
													size="sm"
													class="h-7 text-xs text-muted-foreground hover:text-foreground"
													disabled={Boolean(msg.applying)}
													onclick={() => aiStore.cancelMessageActions(msg.id)}
												>
													{t('cancel')}
												</Button>
												<Button
													size="sm"
													class="h-7 text-xs"
													disabled={Boolean(msg.applying) || selected.length === 0}
													onclick={() => void aiStore.applyMessageActions(msg.id)}
												>
													<Check class="size-3.5" />
													{t('aiApplySelected')} ({selected.length})
												</Button>
											</div>
										{/if}
									</div>
								{/if}
							</div>
						{/if}
					{/each}

					{#if aiStore.isLoading}
						<div class="flex items-center gap-2 text-xs text-muted-foreground">
							<Sparkles class="size-3.5 animate-pulse" />
							<span>{t('aiThinking')}</span>
						</div>
					{/if}
				{/if}

				{#if aiStore.error}
					<div class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
						{aiStore.error}
					</div>
				{/if}
			</div>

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
						class="min-h-9 max-h-28 w-full min-w-0 flex-1 resize-none overflow-x-hidden overflow-y-auto bg-transparent py-1.5 text-base leading-6 outline-none [overflow-wrap:anywhere] placeholder:text-muted-foreground/70 sm:min-h-8 sm:text-[13px] sm:leading-5"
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
								onclick={toggleVoiceInput}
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
