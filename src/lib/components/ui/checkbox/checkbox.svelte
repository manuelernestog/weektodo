<script lang="ts">
	import { Checkbox as CheckboxPrimitive } from 'bits-ui';
	import Check from 'lucide-svelte/icons/check';
	import { cn } from '$lib/utils';

	let {
		ref = $bindable(null),
		checked = $bindable(false),
		variant = 'square',
		class: className,
		...restProps
	}: CheckboxPrimitive.RootProps & {
		variant?: 'square' | 'circle';
	} = $props();
</script>

<CheckboxPrimitive.Root
	bind:ref
	bind:checked
	class={cn(
		'peer shrink-0 transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 flex items-center justify-center cursor-pointer',
		variant === 'circle'
			? 'size-3.5 rounded-full border-[1.5px] border-muted-foreground/50 bg-transparent data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground'
			: 'size-4 rounded-[4px] border border-input bg-background shadow-xs data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground',
		className
	)}
	{...restProps}
>
	{#snippet children({ checked: isChecked })}
		{#if isChecked}
			<Check class={cn(variant === 'circle' ? 'size-2.5 stroke-[2.75]' : 'size-3 stroke-[2.5]')} />
		{/if}
	{/snippet}
</CheckboxPrimitive.Root>
