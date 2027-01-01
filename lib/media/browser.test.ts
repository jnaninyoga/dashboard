import { afterEach, describe, expect, it, vi } from "vitest";

import { editUrl, makePhotoFiles, makeSocialFromUrl, putFile, savedName, saveFiles } from "./browser";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

/** A canvas that records what is drawn on it, and encodes to an empty file of the type asked. */
function fakeCanvases() {
	const canvases: { width: number; height: number; drawn: unknown[][] }[] = [];
	vi.stubGlobal("document", {
		createElement: () => {
			const canvas = {
				width: 0,
				height: 0,
				drawn: [] as unknown[][],
				getContext: () => ({ fillRect() {}, drawImage: (...args: unknown[]) => canvas.drawn.push(args) }),
				toBlob: (done: (blob: Blob) => void, type: string) => done(new Blob(["x"], { type })),
			};
			canvases.push(canvas);
			return canvas;
		},
	});
	return canvases;
}

describe("makePhotoFiles", () => {
	it("makes Instagram's copy from the photo as taken, so a landscape still gives 1080 × 1350", async () => {
		const canvases = fakeCanvases();
		const original = { width: 4032, height: 3024, close: vi.fn() };
		vi.stubGlobal("createImageBitmap", async () => original);
		const files = await makePhotoFiles(new File(["x"], "photo.jpg", { type: "image/jpeg" }), 0.5);
		expect(files).toMatchObject({ width: 1600, height: 1200, type: "image/webp" });
		const [main, thumb, social] = canvases;
		expect([main.width, main.height]).toEqual([1600, 1200]);
		expect([thumb.width, thumb.height]).toEqual([600, 450]);
		expect([social.width, social.height]).toEqual([1080, 1350]);
		// Drawn from the middle of the original, at its full height.
		expect(social.drawn[0].slice(1, 5)).toEqual([806, 0, 2420, 3024]);
		expect(original.close).toHaveBeenCalled();
	});
});

describe("editUrl", () => {
	it("gives the dashboard its own address for a stored photo, apart from what the website loads", () => {
		expect(editUrl("https://media.jnaninyoga.com/events/s/a.webp")).toBe("https://media.jnaninyoga.com/events/s/a.webp?for=dashboard");
		expect(editUrl("https://media.test/events/s/a.webp?v=2")).toBe("https://media.test/events/s/a.webp?v=2&for=dashboard");
	});
});

describe("makeSocialFromUrl", () => {
	it("reads the photo at the dashboard's own address, with CORS", async () => {
		const fetch = vi.fn(async () => new Response(null, { status: 404 }));
		vi.stubGlobal("fetch", fetch);
		await expect(makeSocialFromUrl("https://media.test/events/s/a.webp", 1600, 1200, 0.5)).rejects.toThrow("(404)");
		expect(fetch).toHaveBeenCalledWith("https://media.test/events/s/a.webp?for=dashboard", { mode: "cors" });
	});
});

/** An upload that records what it was asked and lets the test play the network. */
function fakeRequests() {
	const requests: FakeRequest[] = [];
	class FakeRequest {
		upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
		onload?: () => void;
		onerror?: () => void;
		onabort?: () => void;
		status = 0;
		aborted = false;
		constructor() {
			requests.push(this);
		}
		open() {}
		setRequestHeader() {}
		send() {}
		abort() {
			this.aborted = true;
			this.onabort?.();
		}
	}
	vi.stubGlobal("XMLHttpRequest", FakeRequest);
	return requests;
}

describe("putFile", () => {
	it("gives up on an upload that stops moving, instead of spinning for ever", async () => {
		vi.useFakeTimers();
		const requests = fakeRequests();
		const sent = putFile("https://storage.test/put", new Blob(["x"], { type: "image/webp" }));
		const outcome = sent.catch((error: Error) => error.message);
		await vi.advanceTimersByTimeAsync(29_000);
		requests[0].upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
		await vi.advanceTimersByTimeAsync(29_000);
		expect(requests[0].aborted).toBe(false);
		await vi.advanceTimersByTimeAsync(2_000);
		expect(requests[0].aborted).toBe(true);
		expect(await outcome).toBe("The upload stopped moving. Check the connection, then try again.");
	});

	it("finishes like before when the file gets there", async () => {
		vi.useFakeTimers();
		const requests = fakeRequests();
		const sent = putFile("https://storage.test/put", new Blob(["x"], { type: "image/webp" }));
		requests[0].status = 200;
		requests[0].onload?.();
		await expect(sent).resolves.toBeUndefined();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(requests[0].aborted).toBe(false);
	});
});

const file = (name: string) => new File(["x"], name, { type: "image/jpeg" });

describe("savedName", () => {
	it("names a saved photo after the event, its place in the post and the network", () => {
		expect(savedName("lever-agafay", 0, "instagram", "image/jpeg")).toBe("jnaninyoga-lever-agafay-1-instagram.jpg");
		expect(savedName("lever-agafay", 2, "facebook", "image/webp")).toBe("jnaninyoga-lever-agafay-3-facebook.webp");
	});
});

describe("saveFiles", () => {
	it("opens the phone's share sheet with every photo at once", async () => {
		const share = vi.fn(async () => {});
		const download = vi.fn();
		const files = [file("a.jpg"), file("b.jpg")];
		expect(await saveFiles(files, { canShare: () => true, share }, download)).toBe("shared");
		expect(share).toHaveBeenCalledTimes(1);
		expect(share).toHaveBeenCalledWith({ files });
		expect(download).not.toHaveBeenCalled();
	});

	it("takes closing the share sheet as a change of mind", async () => {
		const share = vi.fn(async () => {
			throw new DOMException("Share canceled", "AbortError");
		});
		const download = vi.fn();
		expect(await saveFiles([file("a.jpg")], { canShare: () => true, share }, download)).toBe("cancelled");
		expect(download).not.toHaveBeenCalled();
	});

	it("downloads them where sharing files isn't possible or is refused", async () => {
		const download = vi.fn();
		const files = [file("a.jpg")];
		expect(await saveFiles(files, { canShare: () => false, share: vi.fn() }, download)).toBe("downloaded");
		expect(await saveFiles(files, {}, download)).toBe("downloaded");
		const refused = vi.fn(async () => {
			throw new DOMException("Not allowed", "NotAllowedError");
		});
		expect(await saveFiles(files, { canShare: () => true, share: refused }, download)).toBe("downloaded");
		expect(download).toHaveBeenCalledTimes(3);
	});
});
