import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { uploadMedia, uploadSample } from "./media";

const creds = { wabaId: "waba", phoneNumberId: "phone", token: "tok" };
const file = { bytes: Buffer.from("%PDF-1.7 test"), mime: "application/pdf", name: "Planning décembre.pdf" };

function fakeMeta(...bodies: unknown[]) {
	const calls: { url: URL; init: RequestInit; headers: Headers }[] = [];
	const fake: typeof fetch = async (address, init) => {
		calls.push({ url: new URL(String(address)), init: init!, headers: new Headers(init?.headers) });
		return new Response(JSON.stringify(bodies[calls.length - 1] ?? {}));
	};
	return { fetch: fake, calls };
}

beforeEach(() => {
	vi.stubEnv("META_APP_ID", "app-1");
	vi.stubEnv("META_APP_SECRET", "sec");
});
afterEach(() => vi.unstubAllEnvs());

describe("uploadMedia", () => {
	it("hands the file to the number that will send it", async () => {
		const meta = fakeMeta({ id: "media-9" });
		expect(await uploadMedia(creds, file, { fetch: meta.fetch })).toEqual({ mediaId: "media-9" });
		const [{ url, init, headers }] = meta.calls;
		expect(url.pathname).toMatch(/\/phone\/media$/);
		expect(init.method).toBe("POST");
		expect(headers.get("authorization")).toBe("Bearer tok");
		// The form sets its own content type, with its boundary.
		expect(headers.has("content-type")).toBe(false);
		const form = init.body as FormData;
		expect(form.get("messaging_product")).toBe("whatsapp");
		expect(form.get("type")).toBe("application/pdf");
		const sent = form.get("file") as File;
		expect([sent.name, sent.type, Buffer.from(await sent.arrayBuffer()).equals(file.bytes)]).toEqual([file.name, file.mime, true]);
	});

	it("says when Meta won't take it, or takes it without an id", async () => {
		const refused = fakeMeta({ error: { code: 100, message: "Param file must be a file with one of the following types" } });
		await expect(uploadMedia(creds, file, { fetch: refused.fetch })).rejects.toMatchObject({ kind: "refused" });
		await expect(uploadMedia(creds, file, { fetch: fakeMeta({}).fetch })).rejects.toMatchObject({ kind: "unavailable" });
	});
});

describe("uploadSample", () => {
	it("opens an upload on the app, sends the bytes, and returns the handle", async () => {
		const meta = fakeMeta({ id: "upload:abc" }, { h: "4::aW" });
		expect(await uploadSample("tok", file, { fetch: meta.fetch })).toEqual({ handle: "4::aW" });
		const [start, bytes] = meta.calls;
		expect(start.url.pathname).toMatch(/\/app-1\/uploads$/);
		expect(Object.fromEntries(start.url.searchParams)).toMatchObject({
			file_name: file.name,
			file_length: String(file.bytes.length),
			file_type: "application/pdf",
		});
		expect(bytes.url.pathname).toMatch(/\/upload:abc$/);
		expect(bytes.headers.get("authorization")).toBe("OAuth tok");
		expect(bytes.headers.get("file_offset")).toBe("0");
		expect(Buffer.from(bytes.init.body as Uint8Array).equals(file.bytes)).toBe(true);
	});
});
