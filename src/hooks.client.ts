import * as Sentry from '@sentry/sveltekit';
import { isErrorReportingEnabled } from '$lib/domain/error-reporting';

const dsn = import.meta.env.VITE_SENTRY_DSN;
const isProd = !import.meta.env.DEV;

Sentry.init({
	dsn,
	enabled: isProd && Boolean(dsn) && isErrorReportingEnabled(),
	environment: import.meta.env.MODE,
	release: import.meta.env.VITE_APP_VERSION
		? `weektodo@${import.meta.env.VITE_APP_VERSION}`
		: undefined,
	tracesSampleRate: 0.1,
	beforeSend(event) {
		return isProd && isErrorReportingEnabled() ? event : null;
	},
	beforeSendTransaction(event) {
		return isProd && isErrorReportingEnabled() ? event : null;
	}
});

export const handleError = Sentry.handleErrorWithSentry(({ error, event }) => {
	console.error('An error occurred on the client side:', error, event);
});
