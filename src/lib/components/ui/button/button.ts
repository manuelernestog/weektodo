import { tv, type VariantProps } from 'tailwind-variants';
import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';
import type { WithElementRef } from '$lib/utils';

export const buttonVariants = tv({
	base: 'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
	variants: {
		variant: {
			default: 'bg-primary text-primary-foreground shadow-xs hover:bg-primary/90',
			destructive: 'bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90',
			outline: 'border border-input bg-background shadow-xs hover:bg-accent hover:text-accent-foreground',
			secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
			ghost: 'hover:bg-accent hover:text-accent-foreground',
			link: 'text-primary underline-offset-4 hover:underline'
		},
		size: {
			default: 'h-9 px-3.5 py-2',
			sm: 'h-8 rounded-md px-2.5 text-xs',
			lg: 'h-10 rounded-md px-5',
			icon: 'size-8'
		}
	},
	defaultVariants: {
		variant: 'default',
		size: 'default'
	}
});

export type ButtonVariant = VariantProps<typeof buttonVariants>['variant'];
export type ButtonSize = VariantProps<typeof buttonVariants>['size'];

export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
	WithElementRef<HTMLAnchorAttributes> & {
		variant?: ButtonVariant;
		size?: ButtonSize;
	};
