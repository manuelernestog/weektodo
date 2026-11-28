/**
 * Genera un UUIDv7 conforme a RFC 9562 (ordenable cronológicamente).
 */
export function uuidv7(): string {
	const bytes = new Uint8Array(16);
	crypto.getRandomValues(bytes);

	const now = Date.now();
	// 48-bit timestamp big-endian
	bytes[0] = Math.floor(now / 2 ** 40) & 0xff;
	bytes[1] = Math.floor(now / 2 ** 32) & 0xff;
	bytes[2] = Math.floor(now / 2 ** 24) & 0xff;
	bytes[3] = Math.floor(now / 2 ** 16) & 0xff;
	bytes[4] = Math.floor(now / 2 ** 8) & 0xff;
	bytes[5] = now & 0xff;

	// Version 7 (0111)
	bytes[6] = (bytes[6] & 0x0f) | 0x70;
	// Variant RFC 4122 (10xx)
	bytes[8] = (bytes[8] & 0x3f) | 0x80;

	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Timestamp actual en milisegundos epoch UTC.
 */
export function nowUtcMs(): number {
	return Date.now();
}
