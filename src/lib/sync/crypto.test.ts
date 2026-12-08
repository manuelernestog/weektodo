import { describe, expect, it } from 'vitest';
import { decodeSyncPayload, encodeSyncPayload } from './crypto';

describe('sync crypto', () => {
	const samplePayload = {
		version: 1,
		items: [
			{ id: 't1', title: 'Revisar arquitectura' },
			{ id: 't2', title: 'Añadir tests' }
		]
	};

	it('roundtrips plaintext when passphrase is null or whitespace-only', async () => {
		const bytesNull = await encodeSyncPayload(samplePayload, null);
		expect(JSON.parse(new TextDecoder().decode(bytesNull))).toEqual(samplePayload);
		expect(await decodeSyncPayload(bytesNull, null)).toEqual(samplePayload);

		const bytesBlank = await encodeSyncPayload(samplePayload, '   \t ');
		expect(JSON.parse(new TextDecoder().decode(bytesBlank))).toEqual(samplePayload);
		expect(await decodeSyncPayload(bytesBlank, '')).toEqual(samplePayload);
	});

	it('encrypts into an AES-GCM / PBKDF2-SHA256 envelope and decrypts with valid passphrase', async () => {
		const encrypted = await encodeSyncPayload(samplePayload, 'mi-clave-secreta');
		const envelope = JSON.parse(new TextDecoder().decode(encrypted)) as Record<string, unknown>;

		expect(envelope.e2ee).toBe(1);
		expect(envelope.alg).toBe('AES-GCM');
		expect(envelope.kdf).toBe('PBKDF2-SHA256');
		expect(typeof envelope.salt).toBe('string');
		expect(typeof envelope.iv).toBe('string');
		expect(typeof envelope.ct).toBe('string');

		const decoded = await decodeSyncPayload<typeof samplePayload>(encrypted, 'mi-clave-secreta');
		expect(decoded).toEqual(samplePayload);
	});

	it('generates distinct salt and iv on repeated encryptions of the same payload', async () => {
		const first = JSON.parse(
			new TextDecoder().decode(await encodeSyncPayload(samplePayload, 'same-passphrase'))
		) as { salt: string; iv: string };
		const second = JSON.parse(
			new TextDecoder().decode(await encodeSyncPayload(samplePayload, 'same-passphrase'))
		) as { salt: string; iv: string };

		expect(first.salt).not.toBe(second.salt);
		expect(first.iv).not.toBe(second.iv);
	});

	it('throws when decoding encrypted payload without a passphrase', async () => {
		const encrypted = await encodeSyncPayload(samplePayload, 'secret-123');
		await expect(decodeSyncPayload(encrypted, null)).rejects.toThrow();
		await expect(decodeSyncPayload(encrypted, '   ')).rejects.toThrow();
	});

	it('throws when decoding encrypted payload with the wrong passphrase', async () => {
		const encrypted = await encodeSyncPayload(samplePayload, 'secret-123');
		await expect(decodeSyncPayload(encrypted, 'wrong-passphrase')).rejects.toThrow();
	});
});
