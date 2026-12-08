try {
	if (localStorage.getItem('weektodo_dark_mode') === 'true') {
		document.documentElement.classList.add('dark');
	}
	const accent = localStorage.getItem('weektodo_accent_color');
	if (
		accent === 'blue' ||
		accent === 'emerald' ||
		accent === 'violet' ||
		accent === 'amber' ||
		accent === 'rose'
	) {
		document.documentElement.setAttribute('data-accent', accent);
	}
} catch {
	// Ignore storage access failures before hydration
}
