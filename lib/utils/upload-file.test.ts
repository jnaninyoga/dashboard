import { describe, expect, it, vi } from "vitest";

import { uploadFile } from "./upload-file";

const MB = 1024 * 1024;
const file = { blob: new Blob([new Uint8Array(5 * MB)]), name: "planning.pdf", thumb: null };
const ok = () => Response.json({ ok: true });

/** Answers each call in turn; past the end, everything is fine. */
function server(...answers: (() => Response | Promise<Response>)[]) {
	const calls: string[] = [];
	const sizes: number[] = [];
	const fake: typeof fetch = async (address, init) => {
		if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
		calls.push(`${init?.method} ${String(address)}`);
		if (init?.body instanceof Blob) sizes.push(init.body.size);
		return (answers[calls.length - 1] ?? ok)();
	};
	return { fetch: fake, calls, sizes };
}
const lost = () => Promise.reject(new TypeError("Failed to fetch"));
const quick = { pause: async () => {} };

describe("uploadFile", () => {
	it("sends the parts in order, then asks for the whole to be checked", async () => {
		const at = server();
		const progress = vi.fn();
		expect(await uploadFile("/files/1", file, { ...quick, fetch: at.fetch, onProgress: progress })).toEqual({});
		expect(at.calls).toEqual(["PUT /files/1?part=0", "PUT /files/1?part=1", "PUT /files/1?part=2", "POST /files/1"]);
		expect(at.sizes).toEqual([2 * MB, 2 * MB, MB]);
		expect(progress.mock.calls.flat()).toEqual([0.4, 0.8, 1]);
	});

	it("sends a part again when the connection drops or the server stumbles", async () => {
		const at = server(ok, lost, () => Response.json({ error: "x" }, { status: 500 }), ok);
		expect(await uploadFile("/files/1", file, { ...quick, fetch: at.fetch })).toEqual({});
		expect(at.calls.filter((call) => call.endsWith("part=1"))).toHaveLength(3);
	});

	it("gives up after three tries, and says so", async () => {
		const at = server(lost, lost, lost);
		const result = await uploadFile("/files/1", file, { ...quick, fetch: at.fetch });
		expect(result.error).toMatch(/connection/i);
		expect(at.calls).toHaveLength(3);
	});

	it("passes on why the file was refused, without insisting", async () => {
		const at = server(ok, ok, ok, () => Response.json({ error: "Only a photo, a video or a PDF can be attached." }, { status: 422 }));
		expect(await uploadFile("/files/1", file, { ...quick, fetch: at.fetch })).toEqual({
			error: "Only a photo, a video or a PDF can be attached.",
			ref: undefined,
		});
		expect(at.calls).toHaveLength(4);
	});

	it("says to sign in when the session ended", async () => {
		const login = () => Object.defineProperty(new Response("<html>"), "redirected", { value: true });
		expect((await uploadFile("/files/1", file, { ...quick, fetch: server(login).fetch })).error).toMatch(/sign in/i);
	});

	it("stops at once when she removes the file", async () => {
		const abort = new AbortController();
		const at = server(ok, () => {
			abort.abort();
			return lost();
		});
		await expect(uploadFile("/files/1", file, { ...quick, fetch: at.fetch, signal: abort.signal })).rejects.toThrow();
		expect(at.calls).toHaveLength(2);
	});
});
