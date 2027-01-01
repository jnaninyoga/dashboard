import { afterEach, describe, expect, it, vi } from "vitest";

import { deleteObjects, MediaNotConfigured, mediaStore, mediaUrl, readObject, signUpload } from "./r2";

const LOCAL = {
	R2_ENDPOINT: "http://localhost:59000",
	R2_ACCOUNT_ID: "local",
	R2_ACCESS_KEY_ID: "jnanin",
	R2_SECRET_ACCESS_KEY: "jnanin-dev-secret",
	R2_BUCKET: "jnanin-media-dev",
	MEDIA_PUBLIC_URL: "http://localhost:59000/jnanin-media-dev",
};

afterEach(() => vi.unstubAllGlobals());

describe("signUpload", () => {
	it("signs a PUT for one key, type and size, for ten minutes", async () => {
		const url = new URL(await signUpload("events/s1/a.webp", "image/webp", 512_000, mediaStore(LOCAL), new Date("2026-06-27T07:00:00Z")));
		expect(url.origin).toBe("http://localhost:59000");
		expect(url.pathname).toBe("/jnanin-media-dev/events/s1/a.webp");
		expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
		expect(url.searchParams.get("X-Amz-Date")).toBe("20260627T070000Z");
		expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
		expect(url.searchParams.get("X-Amz-Credential")).toBe("jnanin/20260627/auto/s3/aws4_request");
		expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
	});

	it("signs a different URL for a different size", async () => {
		const now = new Date("2026-06-27T07:00:00Z");
		const a = await signUpload("events/s1/a.webp", "image/webp", 512_000, mediaStore(LOCAL), now);
		const b = await signUpload("events/s1/a.webp", "image/webp", 512_001, mediaStore(LOCAL), now);
		expect(a).not.toBe(b);
	});
});

describe("mediaStore", () => {
	it("reaches R2 by the account id when no endpoint is given", () => {
		const { R2_ENDPOINT: _, ...env } = LOCAL;
		expect(mediaStore({ ...env, R2_ACCOUNT_ID: "abc123" }).endpoint).toBe("https://abc123.r2.cloudflarestorage.com");
	});

	it("refuses a bucket not named -dev outside production", () => {
		expect(() => mediaStore({ ...LOCAL, R2_BUCKET: "jnaninyoga-media" })).toThrow(MediaNotConfigured);
		expect(() => mediaStore({ ...LOCAL, R2_BUCKET: "jnaninyoga-media", VERCEL_ENV: "preview" })).toThrow(MediaNotConfigured);
		expect(mediaStore({ ...LOCAL, R2_BUCKET: "jnaninyoga-media", VERCEL_ENV: "production" }).bucket).toBe("jnaninyoga-media");
	});

	it("says when storage isn't set up", () => {
		expect(() => mediaStore({ ...LOCAL, R2_SECRET_ACCESS_KEY: undefined })).toThrow(MediaNotConfigured);
		expect(() => mediaStore({ ...LOCAL, MEDIA_PUBLIC_URL: "" })).toThrow(MediaNotConfigured);
	});
});

describe("mediaUrl", () => {
	it("builds the public address", () => {
		expect(mediaUrl("events/s1/a.webp", "https://media.jnaninyoga.com/")).toBe("https://media.jnaninyoga.com/events/s1/a.webp");
		expect(mediaUrl("events/s1/a.webp", "http://localhost:59000/jnanin-media-dev")).toBe("http://localhost:59000/jnanin-media-dev/events/s1/a.webp");
	});
});

describe("readObject and deleteObjects", () => {
	it("reads an object's size and type, and null when it's missing", async () => {
		const seen: string[] = [];
		vi.stubGlobal("fetch", async (request: Request) => {
			seen.push(`${request.method} ${new URL(request.url).pathname} ${request.headers.has("authorization")}`);
			return new URL(request.url).pathname.endsWith("a.webp")
				? new Response(null, { status: 200, headers: { "content-length": "512000", "content-type": "image/webp" } })
				: new Response(null, { status: 404 });
		});
		const store = mediaStore(LOCAL);
		expect(await readObject("events/s1/a.webp", store)).toEqual({ size: 512_000, type: "image/webp" });
		expect(await readObject("events/s1/b.webp", store)).toBeNull();
		expect(seen).toEqual(["HEAD /jnanin-media-dev/events/s1/a.webp true", "HEAD /jnanin-media-dev/events/s1/b.webp true"]);
	});

	it("throws when storage answers with an error", async () => {
		vi.stubGlobal("fetch", async () => new Response(null, { status: 403 }));
		await expect(readObject("events/s1/a.webp", mediaStore(LOCAL))).rejects.toThrow(/403/);
	});

	it("deletes each object, taking a 404 as done", async () => {
		const seen: string[] = [];
		vi.stubGlobal("fetch", async (request: Request) => {
			seen.push(`${request.method} ${new URL(request.url).pathname}`);
			return new Response(null, { status: request.url.endsWith("gone.webp") ? 404 : 204 });
		});
		await deleteObjects(["events/s1/a.webp", "events/s1/gone.webp"], mediaStore(LOCAL));
		expect(seen).toEqual(["DELETE /jnanin-media-dev/events/s1/a.webp", "DELETE /jnanin-media-dev/events/s1/gone.webp"]);
	});

	it("throws when a delete is refused", async () => {
		vi.stubGlobal("fetch", async () => new Response(null, { status: 500 }));
		await expect(deleteObjects(["events/s1/a.webp"], mediaStore(LOCAL))).rejects.toThrow(/500/);
	});
});
