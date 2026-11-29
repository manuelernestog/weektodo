const PBKDF2_ITERATIONS = 150_000;

interface EncryptedEnvelope {
	e2ee: 1;
	alg: 'AES-GCM';
	kdf: 'PBKDF2-SHA256';
	salt: string;
	iv: string;
	ct: string;
}

function bytesToBase64(bytes: Uint8Array): string {
	let binary = '';
	const chunkSize = 0x8000;
	for (let i = 0; i < bytes.length; i += chunkSize) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
	}
	return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
	const binary = atob(b64);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		out[i] = binary.charCodeAt(i);
	}
	return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
	const enc = new TextEncoder();
	const keyMaterial = await crypto.subtle.importKey(
		'raw',
		enc.encode(passphrase),
		'PBKDF2',
		false,
		['deriveKey']
	);
	return crypto.subtle.deriveKey(
		{
			name: 'PBKDF2',
			salt: salt.buffer as ArrayBuffer,
			iterations: PBKDF2_ITERATIONS,
			hash: 'SHA-256'
		},
		keyMaterial,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
}

export async function encodeSyncPayload(
	payload: unknown,
	passphrase: string | null
): Promise<Uint8Array> {
	const json = JSON.stringify(payload);
	const plainBytes = new TextEncoder().encode(json);
	const trimmedPass = passphrase?.trim() ?? '';
	if (!trimmedPass) {
		return plainBytes;
	}

	const salt = crypto.getRandomValues(new Uint8Array(16));
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const key = await deriveAesKey(trimmedPass, salt);
	const encrypted = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
		key,
		plainBytes.buffer as ArrayBuffer
	);

	const envelope: EncryptedEnvelope = {
		e2ee: 1,
		alg: 'AES-GCM',
		kdf: 'PBKDF2-SHA256',
		salt: bytesToBase64(salt),
		iv: bytesToBase64(iv),
		ct: bytesToBase64(new Uint8Array(encrypted))
	};
	return new TextEncoder().encode(JSON.stringify(envelope));
}

export async function decodeSyncPayload<T>(
	bytes: Uint8Array,
	passphrase: string | null
): Promise<T> {
	const rawText = new TextDecoder().decode(bytes);
	const parsed = JSON.parse(rawText) as Record<string, unknown>;

	if (parsed && typeof parsed === 'object' && parsed.e2ee === 1) {
		const trimmedPass = passphrase?.trim() ?? '';
		if (!trimmedPass) {
			throw new Error('Los datos remotos están cifrados. Ingresa tu contraseña de sincronización.');
		}
		const env = parsed as unknown as EncryptedEnvelope;
		const salt = base64ToBytes(env.salt);
		const iv = base64ToBytes(env.iv);
		const ct = base64ToBytes(env.ct);
		const key = await deriveAesKey(trimmedPass, salt);
		try {
			const decrypted = await crypto.subtle.decrypt(
				{ name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
				key,
				ct.buffer as ArrayBuffer
			);
			const plainText = new TextDecoder().decode(decrypted);
			return JSON.parse(plainText) as T;
		} catch {
			throw new Error('Contraseña de sincronización incorrecta o archivo corrupto.');
		}
	}

	return parsed as T;
}
