import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & {
	ref?: U | null;
};

export function focusOnMount(node: HTMLElement) {
	queueMicrotask(() => node.focus());
}

/** Marca el contenedor padre con `data-fade-bottom` cuando queda contenido debajo al hacer scroll. */
export function scrollFade(node: HTMLElement) {
	const update = () => {
		const hasMore = node.scrollHeight - node.scrollTop - node.clientHeight > 4;
		node.parentElement?.toggleAttribute('data-fade-bottom', hasMore);
	};
	update();
	const ro = new ResizeObserver(update);
	ro.observe(node);
	const mo = new MutationObserver(update);
	mo.observe(node, { childList: true, subtree: true });
	node.addEventListener('scroll', update, { passive: true });
	return {
		destroy() {
			ro.disconnect();
			mo.disconnect();
			node.removeEventListener('scroll', update);
		}
	};
}
