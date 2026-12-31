import { PART_BYTES } from "@/lib/domain/whatsapp/attachment";

const TRIES = 3;
const LOST = "The connection dropped. Check it, then try again.";
const SIGNED_OUT = "You've been signed out. Sign in again in another tab, then try again.";

type Options = {
	signal?: AbortSignal;
	/** How much has arrived, from 0 to 1. At 1 the server still checks the whole. */
	onProgress?: (done: number) => void;
	fetch?: typeof fetch;
	pause?: (ms: number) => Promise<void>;
};

/**
 * Sends a file to `url` in parts, each tried again when the connection drops,
 * then asks the server to check the whole. Rejects only when it's aborted.
 */
export async function uploadFile(
	url: string,
	file: { blob: Blob; name: string; thumb: string | null },
	{ signal, onProgress, fetch: send = fetch, pause = (ms) => new Promise((done) => setTimeout(done, ms)) }: Options = {},
): Promise<{ error?: string; ref?: string }> {
	const ask = async (address: string, init: RequestInit): Promise<{ error?: string; ref?: string }> => {
		for (let attempt = 1; ; attempt++) {
			const response = await send(address, { ...init, signal }).catch(() => null);
			signal?.throwIfAborted();
			if (response?.redirected) return { error: SIGNED_OUT };
			if (response?.ok) return {};
			const refused = response !== null && response.status < 500;
			if (refused || attempt === TRIES) {
				const said: { error?: string; ref?: string } | null = response ? await response.json().catch(() => null) : null;
				return { error: said?.error ?? LOST, ref: said?.ref };
			}
			await pause(attempt * 800);
			signal?.throwIfAborted();
		}
	};

	const { blob, name, thumb } = file;
	for (let start = 0; start < blob.size; start += PART_BYTES) {
		const end = Math.min(blob.size, start + PART_BYTES);
		const result = await ask(`${url}?part=${start / PART_BYTES}`, { method: "PUT", body: blob.slice(start, end) });
		if (result.error) return result;
		onProgress?.(end / blob.size);
	}
	return ask(url, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ name, size: blob.size, thumb }),
	});
}
