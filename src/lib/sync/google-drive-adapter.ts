import { invoke } from '@tauri-apps/api/core';
import type { SyncAdapter } from './types';

export interface GoogleDriveConfig {
	clientId: string;
	clientSecret: string;
	accessToken: string;
	refreshToken: string;
	expiresAt: number;
}

export const DEFAULT_GOOGLE_CLIENT_ID =
	(import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID as string | undefined) ?? '';
export const DEFAULT_GOOGLE_CLIENT_SECRET =
	(import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_SECRET as string | undefined) ?? '';

interface HttpResponsePayload {
	status: number;
	body: number[];
}

interface OAuthCallbackPayload {
	code: string;
	redirect_uri: string;
}

interface DriveFileMeta {
	id: string;
	name: string;
}

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const DRIVE_FILES_ENDPOINT = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_ENDPOINT = 'https://www.googleapis.com/upload/drive/v3/files';
const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

function toBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateRandomUrlSafe(byteCount = 32): string {
	return toBase64Url(crypto.getRandomValues(new Uint8Array(byteCount)));
}

async function computePkceChallenge(verifier: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
	return toBase64Url(new Uint8Array(digest));
}

async function httpRequest(
	method: string,
	url: string,
	headers: [string, string][] = [],
	body?: Uint8Array,
	timeoutSecs = 30
): Promise<{ status: number; bytes: Uint8Array }> {
	const resp = await invoke<HttpResponsePayload>('sync_http_request', {
		method,
		url,
		headers,
		body: body ? Array.from(body) : null,
		timeoutSecs
	});
	return {
		status: resp.status,
		bytes: new Uint8Array(resp.body)
	};
}

function parseJsonBody<T>(bytes: Uint8Array): T {
	return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

function formatDriveApiError(action: string, status: number, bytes: Uint8Array): string {
	try {
		const parsed = parseJsonBody<{ error?: { message?: string } }>(bytes);
		if (parsed?.error?.message) {
			return `${action} (HTTP ${status}): ${parsed.error.message}`;
		}
	} catch {
	}
	return `${action} (HTTP ${status}).`;
}

export async function authorizeGoogleDrive(
	clientId: string,
	clientSecret = ''
): Promise<GoogleDriveConfig> {
	const trimmedId = clientId.trim();
	if (!trimmedId) {
		throw new Error('Ingresa un Google OAuth Client ID válido.');
	}

	const codeVerifier = generateRandomUrlSafe(32);
	const codeChallenge = await computePkceChallenge(codeVerifier);
	const state = generateRandomUrlSafe(16);

	const authUrlTemplate =
		`${GOOGLE_AUTH_ENDPOINT}?client_id=${encodeURIComponent(trimmedId)}` +
		`&redirect_uri={redirect_uri}` +
		`&response_type=code` +
		`&scope=${encodeURIComponent(DRIVE_APPDATA_SCOPE)}` +
		`&code_challenge=${encodeURIComponent(codeChallenge)}` +
		`&code_challenge_method=S256` +
		`&state=${encodeURIComponent(state)}` +
		`&access_type=offline` +
		`&prompt=consent`;

	const callback = await invoke<OAuthCallbackPayload>('sync_oauth_loopback', {
		authUrlTemplate,
		expectedState: state
	});

	const params = new URLSearchParams({
		client_id: trimmedId,
		code: callback.code,
		code_verifier: codeVerifier,
		grant_type: 'authorization_code',
		redirect_uri: callback.redirect_uri
	});
	if (clientSecret.trim()) {
		params.set('client_secret', clientSecret.trim());
	}

	const tokenResp = await httpRequest(
		'POST',
		GOOGLE_TOKEN_ENDPOINT,
		[['Content-Type', 'application/x-www-form-urlencoded']],
		new TextEncoder().encode(params.toString())
	);

	const tokenJson = parseJsonBody<{
		access_token?: string;
		refresh_token?: string;
		expires_in?: number;
		error?: string;
		error_description?: string;
	}>(tokenResp.bytes);

	if (tokenResp.status < 200 || tokenResp.status >= 300 || !tokenJson.access_token) {
		throw new Error(
			tokenJson.error_description || tokenJson.error || 'No se pudo obtener el token de Google Drive.'
		);
	}

	return {
		clientId: trimmedId,
		clientSecret: clientSecret.trim(),
		accessToken: tokenJson.access_token,
		refreshToken: tokenJson.refresh_token ?? '',
		expiresAt: Date.now() + (tokenJson.expires_in ?? 3600) * 1000
	};
}

export class GoogleDriveSyncAdapter implements SyncAdapter {
	readonly id = 'google_drive';
	private fileIdCache = new Map<string, string>();

	constructor(
		private config: GoogleDriveConfig,
		private readonly onTokensUpdated?: (next: GoogleDriveConfig) => void
	) {}

	private async ensureAccessToken(): Promise<string> {
		if (this.config.accessToken && Date.now() < this.config.expiresAt - 60_000) {
			return this.config.accessToken;
		}
		if (!this.config.refreshToken) {
			throw new Error('La sesión de Google Drive expiró. Vuelve a conectar tu cuenta.');
		}

		const params = new URLSearchParams({
			client_id: this.config.clientId,
			refresh_token: this.config.refreshToken,
			grant_type: 'refresh_token'
		});
		if (this.config.clientSecret.trim()) {
			params.set('client_secret', this.config.clientSecret.trim());
		}

		const resp = await httpRequest(
			'POST',
			GOOGLE_TOKEN_ENDPOINT,
			[['Content-Type', 'application/x-www-form-urlencoded']],
			new TextEncoder().encode(params.toString())
		);
		const json = parseJsonBody<{
			access_token?: string;
			expires_in?: number;
			error?: string;
			error_description?: string;
		}>(resp.bytes);

		if (resp.status < 200 || resp.status >= 300 || !json.access_token) {
			throw new Error(
				json.error_description || json.error || 'No se pudo renovar el token de Google Drive.'
			);
		}

		this.config = {
			...this.config,
			accessToken: json.access_token,
			expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000
		};
		this.onTokensUpdated?.(this.config);
		return this.config.accessToken;
	}

	private async listAppDataFiles(queryFilter?: string): Promise<DriveFileMeta[]> {
		const token = await this.ensureAccessToken();
		const out: DriveFileMeta[] = [];
		let pageToken = '';

		do {
			const params = new URLSearchParams({
				spaces: 'appDataFolder',
				fields: 'nextPageToken,files(id,name)',
				pageSize: '1000'
			});
			if (queryFilter) {
				params.set('q', queryFilter);
			}
			if (pageToken) {
				params.set('pageToken', pageToken);
			}

			const resp = await httpRequest('GET', `${DRIVE_FILES_ENDPOINT}?${params.toString()}`, [
				['Authorization', `Bearer ${token}`]
			]);
			if (resp.status < 200 || resp.status >= 300) {
				throw new Error(formatDriveApiError('Error listando Google Drive', resp.status, resp.bytes));
			}
			const data = parseJsonBody<{ files?: DriveFileMeta[]; nextPageToken?: string }>(resp.bytes);
			for (const f of data.files ?? []) {
				out.push(f);
				this.fileIdCache.set(f.name, f.id);
			}
			pageToken = data.nextPageToken ?? '';
		} while (pageToken);

		return out;
	}

	private async findFileId(path: string): Promise<string | null> {
		const cached = this.fileIdCache.get(path);
		if (cached) return cached;
		const safeName = path.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
		const files = await this.listAppDataFiles(`name = '${safeName}' and trashed = false`);
		return files[0]?.id ?? null;
	}

	async list(prefix: string): Promise<string[]> {
		const cleanPrefix = prefix.trim().replace(/^\/+/, '');
		const files = await this.listAppDataFiles('trashed = false');
		return files
			.map((f) => f.name)
			.filter((name) => !cleanPrefix || name.startsWith(cleanPrefix))
			.sort();
	}

	async read(path: string): Promise<Uint8Array | null> {
		const fileId = await this.findFileId(path);
		if (!fileId) return null;
		const token = await this.ensureAccessToken();
		const resp = await httpRequest(
			'GET',
			`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}?alt=media`,
			[['Authorization', `Bearer ${token}`]],
			undefined,
			60
		);
		if (resp.status === 404) {
			this.fileIdCache.delete(path);
			return null;
		}
		if (resp.status < 200 || resp.status >= 300) {
			throw new Error(
				formatDriveApiError('Error descargando archivo de Google Drive', resp.status, resp.bytes)
			);
		}
		return resp.bytes;
	}

	async write(path: string, data: Uint8Array): Promise<void> {
		const existingId = await this.findFileId(path);
		const token = await this.ensureAccessToken();

		if (existingId) {
			const resp = await httpRequest(
				'PATCH',
				`${DRIVE_UPLOAD_ENDPOINT}/${encodeURIComponent(existingId)}?uploadType=media`,
				[
					['Authorization', `Bearer ${token}`],
					['Content-Type', 'application/octet-stream']
				],
				data,
				60
			);
			if (resp.status >= 200 && resp.status < 300) return;
			if (resp.status !== 404) {
				throw new Error(
					formatDriveApiError('Error actualizando archivo en Google Drive', resp.status, resp.bytes)
				);
			}
			this.fileIdCache.delete(path);
		}

		const boundary = `weektodo_${Date.now()}_${Math.random().toString(36).slice(2)}`;
		const metadataPart =
			`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
			JSON.stringify({ name: path, parents: ['appDataFolder'] }) +
			`\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`;
		const closingPart = `\r\n--${boundary}--`;

		const enc = new TextEncoder();
		const head = enc.encode(metadataPart);
		const tail = enc.encode(closingPart);
		const body = new Uint8Array(head.length + data.length + tail.length);
		body.set(head, 0);
		body.set(data, head.length);
		body.set(tail, head.length + data.length);

		const resp = await httpRequest(
			'POST',
			`${DRIVE_UPLOAD_ENDPOINT}?uploadType=multipart&fields=id,name`,
			[
				['Authorization', `Bearer ${token}`],
				['Content-Type', `multipart/related; boundary=${boundary}`]
			],
			body,
			60
		);
		if (resp.status < 200 || resp.status >= 300) {
			throw new Error(
				formatDriveApiError('Error subiendo archivo a Google Drive', resp.status, resp.bytes)
			);
		}
		const created = parseJsonBody<DriveFileMeta>(resp.bytes);
		if (created?.id) {
			this.fileIdCache.set(path, created.id);
		}
	}

	async delete(path: string): Promise<void> {
		const fileId = await this.findFileId(path);
		if (!fileId) return;
		const token = await this.ensureAccessToken();
		const resp = await httpRequest('DELETE', `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}`, [
			['Authorization', `Bearer ${token}`]
		]);
		if (resp.status === 404 || (resp.status >= 200 && resp.status < 300)) {
			this.fileIdCache.delete(path);
			return;
		}
		throw new Error(
			formatDriveApiError('Error eliminando archivo en Google Drive', resp.status, resp.bytes)
		);
	}
}
