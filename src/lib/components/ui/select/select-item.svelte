<script lang="ts">
	import { Select as SelectPrimitive } from 'bits-ui';
	import Check from 'lucide-svelte/icons/check';
	import { cn } from '$lib/utils';

	let {
		ref = $bindable(null),
		class: className,
		children,
		label,
		...restProps
	}: SelectPrimitive.ItemProps = $props();
</script>

<SelectPrimitive.Item
	bind:ref
	{label}
	class={cn(
		'relative flex w-full cursor-pointer select-none items-center rounded-sm py-1.5 pl-2 pr-7 text-xs outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
		className
	)}
	{...restProps}
>
	{#snippet children({ selected })}
		{#if children}
			{@render children({ selected, highlighted: false })}
		{:else}
			{label}
		{/if}
		{#if selected}
			<span class="absolute right-2 flex size-3.5 items-center justify-center">
				<Check class="size-3.5" />
			</span>
		{/if}
	{/snippet}
</SelectPrimitive.Item>
