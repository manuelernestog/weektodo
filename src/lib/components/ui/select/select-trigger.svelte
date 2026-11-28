<script lang="ts">
	import { Select as SelectPrimitive } from 'bits-ui';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import { cn } from '$lib/utils';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: SelectPrimitive.TriggerProps = $props();
</script>

<SelectPrimitive.Trigger
	bind:ref
	class={cn(
		'flex h-8 items-center justify-between gap-2 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium shadow-xs transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer',
		className
	)}
	{...restProps}
>
	{@render children?.()}
	<ChevronDown class="size-3.5 text-muted-foreground shrink-0" />
</SelectPrimitive.Trigger>
