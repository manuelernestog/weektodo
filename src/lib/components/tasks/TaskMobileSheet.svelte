<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cubicIn, cubicOut } from 'svelte/easing';
	import { fade, fly } from 'svelte/transition';
	import X from 'lucide-svelte/icons/x';
	import { t } from '$lib/i18n';

	interface Props {
		title: string;
		onClose: () => void;
		children: Snippet;
	}

	let { title, onClose, children }: Props = $props();
</script>

<div class="fixed inset-0 z-[60] flex items-end justify-center sm:hidden">
	<button
		type="button"
		aria-label={t('close')}
		onclick={onClose}
		in:fade={{ duration: 180 }}
		out:fade={{ duration: 150 }}
		class="fixed inset-0 bg-black/35"
	></button>
	<div
		role="dialog"
		aria-modal="true"
		aria-label={title}
		in:fly={{ y: 280, duration: 220, opacity: 1, easing: cubicOut }}
		out:fly={{ y: 280, duration: 170, opacity: 1, easing: cubicIn }}
		class="relative z-10 max-h-[82dvh] w-full overflow-y-auto rounded-t-2xl border-t bg-background px-4 pt-3 pb-6 shadow-2xl"
	>
		<div class="mb-3 flex items-center justify-between">
			<span class="text-sm font-semibold">{title}</span>
			<button
				type="button"
				aria-label={t('close')}
				onclick={onClose}
				class="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
			>
				<X class="size-4" />
			</button>
		</div>
		{@render children()}
	</div>
</div>
