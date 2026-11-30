<script lang="ts">
	import { Checkbox as CheckboxPrimitive } from 'bits-ui';
	import Check from 'lucide-svelte/icons/check';
	import { cn } from '$lib/utils';

	let {
		ref = $bindable(null),
		checked = $bindable(false),
		variant = 'square',
		color = null,
		class: className,
		style,
		...restProps
	}: CheckboxPrimitive.RootProps & {
		variant?: 'square' | 'circle';
		color?: string | null;
	} = $props();

	const computedStyle = $derived(
		[
			variant === 'circle' && color
				? `border-color: ${color}; background-color: ${color};`
				: color
					? `border-color: ${color};`
					: '',
			variant !== 'circle' && color && checked ? `background-color: ${color};` : '',
			style ?? ''
		]
			.filter(Boolean)
			.join(' ') || undefined
	);
</script>

<CheckboxPrimitive.Root
	bind:ref
	bind:checked
	style={computedStyle}
	class={cn(
		'peer shrink-0 transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 flex items-center justify-center cursor-pointer',
		variant === 'circle'
			? color
				? 'size-3.5 rounded-full border-[1.5px] text-white'
				: 'size-3.5 rounded-full border-[1.5px] border-muted-foreground/50 bg-transparent data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground'
			: 'size-4 rounded-[4px] border border-input bg-background shadow-xs data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground',
		color && checked && 'opacity-55',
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
