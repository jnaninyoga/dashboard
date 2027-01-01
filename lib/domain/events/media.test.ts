import { describe, expect, it } from "vitest";

import { keyRole, MAX_PICKED, mediaKey, photoDetails, STORAGE_BYTES, storageLine, uploadProblem } from "./media";

const ID = "0b6f3a52-6a1e-4c1f-9a53-2c4d5e6f7a8b";
const SESSION = "5d0c1b2a-3e4f-4a5b-8c6d-7e8f9a0b1c2d";

describe("uploadProblem", () => {
	it("accepts a web-sized photo, its thumbnail and its Instagram copy", () => {
		expect(uploadProblem({ role: "main", type: "image/webp", size: 600_000 })).toBeNull();
		expect(uploadProblem({ role: "main", type: "image/jpeg", size: 600_000 })).toBeNull();
		expect(uploadProblem({ role: "thumb", type: "image/webp", size: 60_000 })).toBeNull();
		expect(uploadProblem({ role: "social", type: "image/jpeg", size: 400_000 })).toBeNull();
	});

	it("refuses another kind of file", () => {
		expect(uploadProblem({ role: "main", type: "image/png", size: 600_000 })).toBe("A photo in JPEG or WebP.");
		expect(uploadProblem({ role: "social", type: "image/webp", size: 400_000 })).toMatch(/JPEG/);
	});

	it("refuses an empty file and one too big even resized", () => {
		expect(uploadProblem({ role: "main", type: "image/webp", size: 0 })).toMatch(/empty/);
		expect(uploadProblem({ role: "main", type: "image/webp", size: 5 * 1024 * 1024 })).toBe("This photo is too big, even resized. Try another.");
		expect(uploadProblem({ role: "thumb", type: "image/webp", size: 2 * 1024 * 1024 })).toMatch(/too big/);
	});
});

describe("mediaKey and keyRole", () => {
	it("puts each file under the session's folder", () => {
		expect(mediaKey(SESSION, ID, "main", "image/webp")).toBe(`events/${SESSION}/${ID}.webp`);
		expect(mediaKey(SESSION, ID, "main", "image/jpeg")).toBe(`events/${SESSION}/${ID}.jpg`);
		expect(mediaKey(SESSION, ID, "thumb", "image/webp")).toBe(`events/${SESSION}/${ID}-thumb.webp`);
		expect(mediaKey(SESSION, ID, "social", "image/jpeg")).toBe(`events/${SESSION}/${ID}-social.jpg`);
	});

	it("reads each key back", () => {
		for (const role of ["main", "thumb", "social"] as const) expect(keyRole(mediaKey(SESSION, ID, role, "image/jpeg"), SESSION)).toBe(role);
	});

	it("rejects a key from another session, a path trick or another type", () => {
		expect(keyRole(`events/${SESSION}/${ID}.webp`, ID)).toBeNull();
		expect(keyRole(`events/${SESSION}/../${ID}.webp`, SESSION)).toBeNull();
		expect(keyRole(`events/${SESSION}/${ID}.png`, SESSION)).toBeNull();
		expect(keyRole(`events/${SESSION}/not-a-uuid.webp`, SESSION)).toBeNull();
	});
});

describe("storageLine", () => {
	it("says how much of the 10 GB is used", () => {
		expect(storageLine(1.2 * 1024 ** 3)).toEqual({ text: "1.2 GB of 10 GB used", level: "ok" });
		expect(storageLine(340 * 1024 ** 2)).toEqual({ text: "340 MB of 10 GB used", level: "ok" });
		expect(storageLine(0)).toEqual({ text: "0 MB of 10 GB used", level: "ok" });
		expect(storageLine(28 * 1024).text).toBe("1 MB of 10 GB used");
	});

	it("warns from 8 GB and is full at 10 GB", () => {
		expect(storageLine(8.5 * 1024 ** 3)).toEqual({ text: "8.5 GB of 10 GB used", level: "warn" });
		expect(storageLine(STORAGE_BYTES)).toEqual({ text: "10 GB of 10 GB used", level: "full" });
	});

	it("lets her pick at most ten for a post", () => {
		expect(MAX_PICKED).toBe(10);
	});
});

describe("photoDetails", () => {
	it("says a photo's shape and size in her words", () => {
		expect(photoDetails(1600, 1067, 912_000)).toBe("Landscape · 0.9 MB");
		expect(photoDetails(1200, 1600, 1_300_000)).toBe("Portrait · 1.2 MB");
		expect(photoDetails(1600, 1590, 28 * 1024)).toBe("Square · 28 KB");
	});
});
