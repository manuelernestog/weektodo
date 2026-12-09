import { readFileSync } from 'node:fs';
import { sentrySvelteKit } from '@sentry/sveltekit/vite';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
	version?: string;
};
const host = process.env.TAURI_DEV_HOST;

export default defineConfig(({ mode }) => {
	const env = loadEnv(mode, process.cwd(), '');

	return {
		plugins: [
			sentrySvelteKit({
				org: 'weektodo',
				project: 'weektodo-frontend',
				authToken: env.SENTRY_AUTH_TOKEN,
				autoUploadSourceMaps: Boolean(env.SENTRY_AUTH_TOKEN)
			}),
			tailwindcss(),
			sveltekit()
		],
		define: {
			'import.meta.env.VITE_APP_VERSION': JSON.stringify(pkg.version ?? '3.0.0-alpha.0')
		},
		optimizeDeps: {
			exclude: ['@sentry/sveltekit']
		},
		clearScreen: false,
		server: {
			port: 1420,
			strictPort: true,
			host: host || false,
			hmr: host
				? {
						protocol: 'ws',
						host,
						port: 1421
					}
				: undefined,
			watch: {
				ignored: ['**/src-tauri/**']
			}
		}
	};
});
