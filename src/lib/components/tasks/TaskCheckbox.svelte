<script lang="ts">
	import type { Checkbox as CheckboxPrimitive } from 'bits-ui';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { cn } from '$lib/utils';

	let {
		ref = $bindable(null),
		checked = $bindable(false),
		color = null,
		class: className,
		style,
		...restProps
	}: CheckboxPrimitive.RootProps & {
		color?: string | null;
	} = $props();

	const computedStyle = $derived(
		[color ? `border-color: ${color}; background-color: ${color};` : '', style ?? '']
			.filter(Boolean)
			.join(' ') || undefined
	);
</script>

<Checkbox
	bind:ref
	bind:checked
	variant="circle"
	style={computedStyle}
	class={cn(
		color
			? cn('text-white', checked && 'opacity-55')
			: 'border-muted-foreground/50 bg-transparent data-[state=checked]:border-muted-foreground/45 data-[state=checked]:bg-transparent data-[state=checked]:text-muted-foreground data-[state=checked]:opacity-65',
		className
	)}
	{...restProps}
/>
