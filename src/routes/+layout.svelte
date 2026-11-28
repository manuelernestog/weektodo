<script lang="ts">
	import '../app.css';
	let { children } = $props();
</script>

<div class="min-h-dvh bg-background text-foreground flex flex-col">
	{@render children()}
</div>
