import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { executeMcpTool } from '$lib/ai/mcp-tools';
import { isTauriRuntime } from '$lib/db';
import { t } from '$lib/i18n';

const STORAGE_KEY = 'weektodo_mcp_config';
const DEFAULT_PORT = 3847;

interface McpConfig {
	enabled: boolean;
	port: number;
}

interface McpStatus {
	running: boolean;
	port: number;
	url: string;
	token?: string;
}

interface McpToolCallEvent {
	requestId: string;
	name: string;
	arguments: Record<string, unknown>;
}

function readStoredConfig(): McpConfig {
	if (typeof localStorage === 'undefined') {
		return { enabled: false, port: DEFAULT_PORT };
	}
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return { enabled: false, port: DEFAULT_PORT };
		const parsed = JSON.parse(raw) as Partial<McpConfig>;
		const port =
			typeof parsed.port === 'number' &&
			Number.isInteger(parsed.port) &&
			parsed.port >= 1024 &&
			parsed.port <= 65535
				? parsed.port
				: DEFAULT_PORT;
		return {
			enabled: Boolean(parsed.enabled),
			port
		};
	} catch {
		return { enabled: false, port: DEFAULT_PORT };
	}
}

class McpStore {
	private initial = readStoredConfig();
	enabled = $state<boolean>(this.initial.enabled);
	port = $state<number>(this.initial.port);
	running = $state<boolean>(false);
	url = $state<string>(`http://127.0.0.1:${this.initial.port}/mcp`);
	token = $state<string>('');
	busy = $state<boolean>(false);
	error = $state<string | null>(null);
	lastToolCall = $state<string | null>(null);
	private unlisten: UnlistenFn | null = null;
	private initialized = false;

	private persist() {
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(
				STORAGE_KEY,
				JSON.stringify({ enabled: this.enabled, port: this.port })
			);
		}
	}

	async init(): Promise<void> {
		if (this.initialized || !isTauriRuntime()) return;
		this.initialized = true;

		this.unlisten = await listen<McpToolCallEvent>('mcp-tool-call', (event) => {
			void this.handleToolCall(event.payload);
		});

		try {
			const status = await invoke<McpStatus>('mcp_status');
			this.running = status.running;
			this.url = status.url;
			if (status.token) this.token = status.token;
			if (this.enabled && !status.running) {
				await this.start();
			}
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		}
	}

	destroy() {
		this.unlisten?.();
		this.unlisten = null;
	}

	async start(): Promise<void> {
		if (!isTauriRuntime() || this.busy) return;
		this.busy = true;
		this.error = null;
		try {
			const status = await invoke<McpStatus>('mcp_start', { port: this.port });
			this.running = status.running;
			this.port = status.port;
			this.url = status.url;
			if (status.token) this.token = status.token;
			this.enabled = true;
			this.persist();
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
			this.enabled = false;
			this.running = false;
			this.persist();
		} finally {
			this.busy = false;
		}
	}

	async stop(): Promise<void> {
		if (!isTauriRuntime() || this.busy) return;
		this.busy = true;
		this.error = null;
		try {
			const status = await invoke<McpStatus>('mcp_stop');
			this.running = status.running;
			this.url = status.url;
			if (status.token) this.token = status.token;
			this.enabled = false;
			this.persist();
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		} finally {
			this.busy = false;
		}
	}

	async setEnabled(next: boolean): Promise<void> {
		if (next) {
			await this.start();
		} else {
			await this.stop();
		}
	}

	async setPort(nextPort: number): Promise<void> {
		if (!Number.isInteger(nextPort) || nextPort < 1024 || nextPort > 65535) {
			this.error = t('mcpErrorInvalidPort');
			return;
		}
		this.port = nextPort;
		this.url = `http://127.0.0.1:${nextPort}/mcp`;
		this.persist();
		if (this.running || this.enabled) {
			await this.start();
		}
	}

	async regenerateToken(): Promise<void> {
		if (!isTauriRuntime() || this.busy) return;
		this.busy = true;
		this.error = null;
		try {
			const status = await invoke<McpStatus>('mcp_regenerate_token');
			this.running = status.running;
			this.port = status.port;
			this.url = status.url;
			if (status.token) this.token = status.token;
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		} finally {
			this.busy = false;
		}
	}

	getClientConfigJson(): string {
		const serverConfig: Record<string, unknown> = {
			url: this.url
		};
		if (this.token) {
			serverConfig.headers = {
				Authorization: `Bearer ${this.token}`
			};
		}
		return JSON.stringify(
			{
				mcpServers: {
					weektodo: serverConfig
				}
			},
			null,
			2
		);
	}

	getStdioBridgeCommand(): string {
		if (this.token) {
			return `npx -y mcp-remote ${this.url} --header "Authorization: Bearer ${this.token}"`;
		}
		return `npx -y mcp-remote ${this.url}`;
	}

	private async handleToolCall(payload: McpToolCallEvent): Promise<void> {
		this.lastToolCall = payload.name;
		try {
			const result = await executeMcpTool(payload.name, payload.arguments ?? {});
			await invoke('mcp_tool_response', {
				requestId: payload.requestId,
				result,
				isError: false
			});
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			await invoke('mcp_tool_response', {
				requestId: payload.requestId,
				result: { error: msg },
				isError: true
			});
		}
	}
}

export const mcpStore = new McpStore();
