// What a message can carry: one photo, one video or one PDF. Decided on the
// file's bytes, in her browser before the upload and again on the server.

export type AttachmentKind = "image" | "video" | "document";
export type AttachmentMime = "image/jpeg" | "image/png" | "video/mp4" | "application/pdf";
export type AttachmentProblem = "empty" | "too_big" | "video_too_big" | "video_format" | "unknown";

/** WhatsApp's limit for a video, and ours for the rest. */
export const MAX_FILE_BYTES = 16 * 1024 * 1024;
/** Files travel in parts: the server takes no more than 4.5 MB at once. */
export const PART_BYTES = 2 * 1024 * 1024;

export const partsOf = (size: number): number => Math.max(1, Math.ceil(size / PART_BYTES));

// WhatsApp makes any video small enough and the right format when she sends it by hand.
const WAY_OUT = "Send it to yourself on WhatsApp, save it, then pick that copy.";
export const ATTACHMENT_PROBLEM: Record<AttachmentProblem, string> = {
	empty: "This file is empty.",
	too_big: "This file is over 16 MB. Try a lighter one.",
	video_too_big: `This video is over 16 MB. ${WAY_OUT}`,
	video_format: `Clients couldn't play this video's format. ${WAY_OUT}`,
	unknown: "Only a photo, a video or a PDF can be attached.",
};

const ascii = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));

type Box = { name: string; start: number; end: number };

/** The boxes of an MP4 between two places. A size that makes no sense ends the list. */
function boxes(bytes: Uint8Array, start: number, end: number): Box[] {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const found: Box[] = [];
	let at = start;
	while (at + 8 <= end) {
		let header = 8;
		let size = view.getUint32(at);
		if (size === 1 && at + 16 <= end) {
			header = 16;
			size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12);
		} else if (size === 0) size = end - at;
		if (size < header || at + size > end) break;
		found.push({ name: ascii(bytes, at + 4, 4), start: at + header, end: at + size });
		at += size;
	}
	return found;
}

/** The codec of each track: "avc1" for H.264, "hvc1" for an iPhone's HEVC, "mp4a" for AAC. */
function codecs(bytes: Uint8Array): string[] {
	const inside = (parents: Box[], name: string) =>
		parents.flatMap((parent) => boxes(bytes, parent.start, parent.end)).filter((box) => box.name === name);
	let level: Box[] = [{ name: "", start: 0, end: bytes.length }];
	for (const name of ["moov", "trak", "mdia", "minf", "stbl", "stsd"]) level = inside(level, name);
	// After its version and its count, "stsd" holds one box per codec.
	return level.flatMap((box) => boxes(bytes, box.start + 8, box.end)).map((box) => box.name);
}

/** iPhone photos and other pictures use the same container as MP4. */
const PICTURES = new Set(["heic", "heix", "hevc", "mif1", "msf1", "avif", "avis"]);

/** What a file is. For one too big to read whole, its first bytes and its `size` say enough. */
export function inspectFile(
	bytes: Uint8Array,
	size = bytes.length,
): { kind: AttachmentKind; mime: AttachmentMime } | { problem: AttachmentProblem } {
	if (!bytes.length) return { problem: "empty" };
	const brand = ascii(bytes, 4, 4) === "ftyp" ? ascii(bytes, 8, 4) : null;
	const isVideo = brand !== null && !PICTURES.has(brand);
	if (size > MAX_FILE_BYTES) return { problem: isVideo ? "video_too_big" : "too_big" };
	if (isVideo) {
		const tracks = codecs(bytes);
		const sounds = tracks.filter((codec) => codec !== "avc1" && codec !== "avc3");
		const plays = tracks.length > sounds.length && sounds.length <= 1 && sounds.every((codec) => codec === "mp4a");
		const mp4 = brand !== "qt  " && !brand.startsWith("3g");
		return mp4 && plays ? { kind: "video", mime: "video/mp4" } : { problem: "video_format" };
	}
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { kind: "image", mime: "image/jpeg" };
	if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === "PNG") return { kind: "image", mime: "image/png" };
	if (ascii(bytes, 0, 5) === "%PDF-") return { kind: "document", mime: "application/pdf" };
	return { problem: "unknown" };
}

const ENDING: Record<AttachmentKind, string> = { image: ".jpg", video: ".mp4", document: ".pdf" };
const NAME_LENGTH = 100;

/** A file's name as clients see it on a PDF: no folder, nothing invisible, and the ending its bytes have. */
export function fileName(raw: string, kind: AttachmentKind): string {
	const base = raw
		.replace(/^[\s\S]*[\\/]/, "")
		.replace(/[\p{Cc}\p{Cf}]/gu, "")
		.replace(/\.[a-z0-9]{1,5}$/i, "")
		.trim();
	return `${(base || kind).slice(0, NAME_LENGTH - ENDING[kind].length)}${ENDING[kind]}`;
}

export function sizeLabel(bytes: number): string {
	const megabytes = bytes / 1024 / 1024;
	if (megabytes < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
	return `${Math.round(megabytes * 10) / 10} MB`;
}
