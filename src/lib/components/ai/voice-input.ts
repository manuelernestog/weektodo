import { isTauriRuntime } from '$lib/db';
import { i18n, t } from '$lib/i18n';
import { uiStore } from '$lib/stores/ui.svelte';

type SpeechRecognitionResultLike = {
	isFinal: boolean;
	0: { transcript: string };
};

type SpeechRecognitionEventLike = Event & {
	results: ArrayLike<SpeechRecognitionResultLike>;
};

type SpeechRecognitionErrorEventLike = Event & {
	error: string;
};

type SpeechRecognitionInstance = {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	onresult: ((event: SpeechRecognitionEventLike) => void) | null;
	onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
	onend: (() => void) | null;
	start: () => void;
	stop: () => void;
	abort: () => void;
};

type AndroidVoiceBridge = {
	isVoiceAvailable?: () => boolean;
	startVoiceInput?: (lang: string) => void;
	restartVoiceInput?: (lang: string) => void;
	stopVoiceInput?: (abort: boolean) => void;
};

const ANDROID_SILENCE_TIMEOUT_MS = 10_000;

function getAndroidVoiceBridge(): AndroidVoiceBridge | null {
	if (typeof window === 'undefined') return null;
	const bridge = (window as unknown as { WeekToDoAndroid?: AndroidVoiceBridge })
		.WeekToDoAndroid;
	return typeof bridge?.startVoiceInput === 'function' ? bridge : null;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
	if (typeof window === 'undefined') return null;
	const win = window as unknown as {
		SpeechRecognition?: new () => SpeechRecognitionInstance;
		webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
	};
	return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isVoiceInputAvailable(): boolean {
	// Unbundled macOS Tauri dev binaries lack a signed .app bundle, so macOS TCC
	// terminates the process with SIGABRT when WKWebView starts SpeechRecognition.
	const isMacDevTauri =
		import.meta.env.DEV &&
		isTauriRuntime() &&
		typeof navigator !== 'undefined' &&
		/Mac/i.test(navigator.platform || navigator.userAgent);
	if (isMacDevTauri) return false;
	if (getAndroidVoiceBridge()) return true;
	// Android browsers without the native Tauri bridge stall on Web Speech API.
	const isAndroid =
		typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
	if (isAndroid) return false;
	return getSpeechRecognitionCtor() !== null;
}

function resolveSpeechLang(): string {
	const nav = typeof navigator !== 'undefined' ? navigator.language : '';
	if (nav && nav.toLowerCase().startsWith(i18n.locale)) return nav;
	if (i18n.locale === 'es') return 'es-ES';
	if (i18n.locale === 'en') return 'en-US';
	return i18n.locale;
}

export interface VoiceInputCallbacks {
	getPrompt: () => string;
	setPrompt: (value: string) => void;
	setListening: (listening: boolean) => void;
	setHint: (hint: string | null) => void;
	focusInput: () => void;
	scrollInputToBottom: () => void;
	isDrawerOpen: () => boolean;
}

export function createVoiceInputController(cb: VoiceInputCallbacks) {
	let recognition: SpeechRecognitionInstance | null = null;
	let usingAndroidBridge = false;
	let androidRestartTimer: ReturnType<typeof setTimeout> | null = null;
	let androidSilenceTimer: ReturnType<typeof setTimeout> | null = null;
	let androidDictatedAny = false;
	let voiceBaseText = '';

	function applyTranscript(transcript: string) {
		const cleanTranscript = transcript.trimStart();
		if (!cleanTranscript) {
			cb.setPrompt(voiceBaseText);
			return;
		}
		const needsSpace = voiceBaseText.length > 0 && !/\s$/.test(voiceBaseText);
		cb.setPrompt(`${voiceBaseText}${needsSpace ? ' ' : ''}${cleanTranscript}`);
		queueMicrotask(() => cb.scrollInputToBottom());
	}

	function clearAndroidTimers() {
		if (androidRestartTimer) {
			clearTimeout(androidRestartTimer);
			androidRestartTimer = null;
		}
		if (androidSilenceTimer) {
			clearTimeout(androidSilenceTimer);
			androidSilenceTimer = null;
		}
	}

	function resetAndroidSilenceTimer() {
		if (androidSilenceTimer) clearTimeout(androidSilenceTimer);
		androidSilenceTimer = setTimeout(() => {
			androidSilenceTimer = null;
			if (!usingAndroidBridge) return;
			const hadText = androidDictatedAny;
			stop(true);
			if (!hadText) cb.setHint(t('aiVoiceNoSpeech'));
		}, ANDROID_SILENCE_TIMEOUT_MS);
	}

	function stop(abort = false) {
		clearAndroidTimers();
		if (usingAndroidBridge) {
			usingAndroidBridge = false;
			getAndroidVoiceBridge()?.stopVoiceInput?.(abort);
		}
		if (typeof window !== 'undefined') {
			delete (window as unknown as { __weektodoAndroidVoice?: unknown }).__weektodoAndroidVoice;
		}
		if (recognition) {
			recognition.onresult = null;
			recognition.onerror = null;
			recognition.onend = null;
			try {
				if (abort) recognition.abort();
				else recognition.stop();
			} catch {
				// Ignore stop/abort errors on already-ended recognition
			}
			recognition = null;
		}
		cb.setListening(false);
	}

	function toggle(currentlyListening: boolean) {
		cb.setHint(null);
		if (currentlyListening) {
			stop();
			cb.focusInput();
			return;
		}

		if (!isVoiceInputAvailable()) {
			cb.focusInput();
			cb.setHint(t('aiVoiceUnavailable'));
			return;
		}

		const androidBridge = getAndroidVoiceBridge();
		if (androidBridge?.startVoiceInput) {
			voiceBaseText = cb.getPrompt();
			usingAndroidBridge = true;
			androidDictatedAny = false;
			cb.setListening(true);
			resetAndroidSilenceTimer();
			(
				window as unknown as {
					__weektodoAndroidVoice?: (type: string, payload: string | null) => void;
				}
			).__weektodoAndroidVoice = (type, payload) => {
				if (!usingAndroidBridge) return;
				if (type === 'start') {
					cb.setListening(true);
				} else if (type === 'partial') {
					if (payload) {
						androidDictatedAny = true;
						resetAndroidSilenceTimer();
						applyTranscript(payload);
					}
				} else if (type === 'final') {
					if (payload) {
						androidDictatedAny = true;
						resetAndroidSilenceTimer();
						applyTranscript(payload);
						voiceBaseText = cb.getPrompt();
					}
				} else if (type === 'error') {
					if (payload === 'no-speech') return;
					if (payload === 'aborted') {
						stop(true);
						return;
					}
					stop(true);
					if (payload === 'unavailable') {
						cb.setHint(t('aiVoiceUnavailable'));
					} else {
						cb.focusInput();
						cb.setHint(t('aiVoiceDenied'));
					}
				} else if (type === 'end') {
					if (!usingAndroidBridge || !cb.isDrawerOpen()) {
						cb.setListening(false);
						return;
					}
					if (androidRestartTimer) clearTimeout(androidRestartTimer);
					androidRestartTimer = setTimeout(() => {
						androidRestartTimer = null;
						if (usingAndroidBridge && cb.isDrawerOpen()) {
							if (typeof androidBridge.restartVoiceInput === 'function') {
								androidBridge.restartVoiceInput(resolveSpeechLang());
							} else {
								androidBridge.startVoiceInput?.(resolveSpeechLang());
							}
						}
					}, 120);
				}
			};
			androidBridge.startVoiceInput(resolveSpeechLang());
			return;
		}

		const RecognitionCtor = getSpeechRecognitionCtor();
		if (!RecognitionCtor) {
			cb.focusInput();
			cb.setHint(t('aiVoiceUnavailable'));
			return;
		}

		const rec = new RecognitionCtor();
		rec.lang = resolveSpeechLang();
		// iOS Safari / mobile WebKit and Android Chrome fail or stall with continuous = true
		const isMobileSpeech =
			uiStore.isMobile ||
			(typeof navigator !== 'undefined' &&
				/iPhone|iPad|iPod|Android/i.test(navigator.userAgent));
		rec.continuous = !isMobileSpeech;
		rec.interimResults = true;
		voiceBaseText = cb.getPrompt();

		rec.onresult = (event) => {
			let transcript = '';
			for (let i = 0; i < event.results.length; i++) {
				const segment = event.results[i]?.[0]?.transcript ?? '';
				if (segment) {
					if (transcript && !/\s$/.test(transcript) && !/^\s/.test(segment)) {
						transcript += ' ';
					}
					transcript += segment;
				}
			}
			applyTranscript(transcript);
		};

		rec.onerror = (event) => {
			const code = event.error;
			stop();
			if (code === 'aborted') return;
			if (code === 'no-speech') {
				cb.setHint(t('aiVoiceNoSpeech'));
			} else {
				cb.focusInput();
				cb.setHint(t('aiVoiceDenied'));
			}
		};

		rec.onend = () => {
			cb.setListening(false);
			recognition = null;
		};

		try {
			rec.start();
			recognition = rec;
			cb.setListening(true);
		} catch {
			stop();
			cb.focusInput();
			cb.setHint(t('aiVoiceDenied'));
		}
	}

	return { stop, toggle };
}
