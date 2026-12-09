import * as Sentry from '@sentry/sveltekit';
import { isErrorReportingEnabled } from '$lib/domain/error-reporting';

const dsn = import.meta.env.VITE_SENTRY_DSN;

Sentry.init({
	dsn,
	enabled: Boolean(dsn) && isErrorReportingEnabled(),
	environment: import.meta.env.MODE,
	release: import.meta.env.VITE_APP_VERSION
		? `weektodo@${import.meta.env.VITE_APP_VERSION}`
		: undefined,
	tracesSampleRate: import.meta.env.DEV ? 1.0 : 0.1,
	integrations: [
		Sentry.replayIntegration(),
		Sentry.consoleLoggingIntegration({ levels: ['warn', 'error'] })
	],
	replaysSessionSampleRate: 0.1,
	replaysOnErrorSampleRate: 1.0,
	beforeSend(event) {
		return isErrorReportingEnabled() ? event : null;
	},
	beforeSendTransaction(event) {
		return isErrorReportingEnabled() ? event : null;
	}
});

export const handleError = Sentry.handleErrorWithSentry(({ error, event }) => {
	console.error('An error occurred on the client side:', error, event);
});
