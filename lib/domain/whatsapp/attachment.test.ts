import { describe, expect, it } from "vitest";

import { ATTACHMENT_PROBLEM, fileName, inspectFile, MAX_FILE_BYTES, partsOf, sizeLabel } from "./attachment";

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
/** An MP4 box: its size, its name, what's in it. */
const box = (name: string, ...inside: number[][]) => {
	const content = inside.flat();
	return [...u32(content.length + 8), ...ascii(name), ...content];
};
const track = (codec: string) =>
	box("trak", box("mdia", box("minf", box("stbl", box("stsd", [0, 0, 0, 0], u32(1), box(codec, u32(0)))))));
const video = (brand: string, ...codecs: string[]) =>
	new Uint8Array([...box("ftyp", ascii(brand), u32(0)), ...box("mdat", ascii("hvc1 avc1 noise")), ...box("moov", ...codecs.map(track))]);

describe("inspectFile", () => {
	it("goes by the bytes, not the name", () => {
		expect(inspectFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toEqual({ kind: "image", mime: "image/jpeg" });
		expect(inspectFile(new Uint8Array([0x89, ...ascii("PNG"), 13, 10, 26, 10]))).toEqual({ kind: "image", mime: "image/png" });
		expect(inspectFile(new Uint8Array(ascii("%PDF-1.7\n")))).toEqual({ kind: "document", mime: "application/pdf" });
	});

	it("takes an MP4 with H.264, with or without sound", () => {
		const mp4 = { kind: "video", mime: "video/mp4" };
		expect(inspectFile(video("isom", "avc1", "mp4a"))).toEqual(mp4);
		expect(inspectFile(video("mp42", "mp4a", "avc1"))).toEqual(mp4);
		expect(inspectFile(video("isom", "avc1"))).toEqual(mp4);
	});

	it.each([
		["an iPhone's HEVC", video("isom", "hvc1", "mp4a")],
		["a QuickTime file, even with H.264", video("qt  ", "avc1", "mp4a")],
		["two sound tracks", video("isom", "avc1", "mp4a", "mp4a")],
		["a sound WhatsApp doesn't play", video("isom", "avc1", "ac-3")],
		["sound alone", video("M4A ", "mp4a")],
		["a video cut before its index", video("isom", "avc1").slice(0, 40)],
	])("refuses %s", (_, bytes) => expect(inspectFile(bytes)).toEqual({ problem: "video_format" }));

	it("bears a file that lies about its sizes", () => {
		const ftyp = box("ftyp", ascii("isom"), u32(0));
		for (const size of [0, 1, 7, 0xffffffff]) {
			expect(inspectFile(new Uint8Array([...ftyp, ...u32(size), ...ascii("moov"), 1, 2, 3]))).toEqual({ problem: "video_format" });
		}
	});

	it("refuses what WhatsApp has no place for", () => {
		expect(inspectFile(new Uint8Array())).toEqual({ problem: "empty" });
		for (const other of ["GIF89a", "hello", "PK\u0003\u0004"]) expect(inspectFile(new Uint8Array(ascii(other)))).toEqual({ problem: "unknown" });
		// A photo straight from an iPhone, which her browser turns into a JPEG first.
		expect(inspectFile(new Uint8Array(box("ftyp", ascii("heic"), u32(0))))).toEqual({ problem: "unknown" });
	});

	it("refuses what's too big, and says more for a video", () => {
		const big = (start: number[] | Uint8Array) => {
			const bytes = new Uint8Array(MAX_FILE_BYTES + 1);
			bytes.set(start);
			return bytes;
		};
		expect(inspectFile(big(ascii("%PDF-1.7")))).toEqual({ problem: "too_big" });
		expect(inspectFile(big(video("isom", "avc1")))).toEqual({ problem: "video_too_big" });
		expect(inspectFile(big(video("qt  ", "hvc1")))).toEqual({ problem: "video_too_big" });
		// A film of a whole class: its first bytes are enough.
		expect(inspectFile(video("qt  ", "hvc1").slice(0, 32), 900_000_000)).toEqual({ problem: "video_too_big" });
	});

	it("has words for each problem", () => {
		for (const words of Object.values(ATTACHMENT_PROBLEM)) expect(words).toMatch(/^[A-Z].+\.$/);
	});
});

describe("fileName", () => {
	it("keeps what a client should see on a PDF", () => {
		expect(fileName("Planning décembre.pdf", "document")).toBe("Planning décembre.pdf");
		expect(fileName("programme", "document")).toBe("programme.pdf");
		expect(fileName("Scan.PDF", "document")).toBe("Scan.pdf");
	});

	it("gives a photo and a video the ending their bytes have", () => {
		expect(fileName("IMG_1234.HEIC", "image")).toBe("IMG_1234.jpg");
		expect(fileName("clip.mov", "video")).toBe("clip.mp4");
	});

	it("drops paths, control characters and endless names", () => {
		expect(fileName("../../etc/plan\n\u202e.pdf", "document")).toBe("plan.pdf");
		expect(fileName("C:\\Users\\O\\plan.pdf", "document")).toBe("plan.pdf");
		expect(fileName("", "document")).toBe("document.pdf");
		expect(fileName(".pdf", "document")).toBe("document.pdf");
		expect(fileName(`${"a".repeat(400)}.pdf`, "document")).toHaveLength(100);
	});
});

describe("sizeLabel", () => {
	it("says it as a phone does", () => {
		expect([566, 480_000, 1_049_000, 1_300_000, MAX_FILE_BYTES].map(sizeLabel)).toEqual(["1 KB", "469 KB", "1 MB", "1.2 MB", "16 MB"]);
	});
});

describe("partsOf", () => {
	it("counts the 2 MB parts", () => {
		expect([1, 2_097_152, 2_097_153, MAX_FILE_BYTES].map(partsOf)).toEqual([1, 1, 2, 8]);
	});
});
