import { describe, expect, it, vi } from "vitest";

import { savedName,saveFiles } from "./browser";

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
