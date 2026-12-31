import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

function readKey(keyBase64 = process.env.META_TOKEN_KEY): Buffer {
	const key = Buffer.from(keyBase64 ?? "", "base64");
	if (key.length !== 32) {
		throw new Error("META_TOKEN_KEY must be 32 bytes in base64 (openssl rand -base64 32)");
	}
	return key;
}

/**
 * Seals a Meta token for the database: AES-256-GCM, written
 * `v1:<iv>:<tag>:<ciphertext>` in base64url. Whoever reads the row without
 * META_TOKEN_KEY has nothing.
 */
export function sealToken(plain: string, keyBase64?: string): string {
	const iv = randomBytes(IV_BYTES);
	const cipher = createCipheriv("aes-256-gcm", readKey(keyBase64), iv);
	const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
	return [VERSION, ...[iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url"))].join(":");
}

/** Opens a sealed token. Its errors never repeat what it was given. */
export function openToken(sealed: string, keyBase64?: string): string {
	const key = readKey(keyBase64);
	const [version, iv, tag, data] = sealed.split(":");
	const tagBytes = Buffer.from(tag ?? "", "base64url");
	if (version !== VERSION || !iv || data === undefined || tagBytes.length !== TAG_BYTES) {
		throw new Error("Not a sealed token");
	}
	try {
		const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"), { authTagLength: TAG_BYTES });
		decipher.setAuthTag(tagBytes);
		return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
	} catch {
		throw new Error("The sealed token can't be opened: META_TOKEN_KEY changed, or the row was altered");
	}
}
