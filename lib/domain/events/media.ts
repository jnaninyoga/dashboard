// An outdoor session's photos: what may be uploaded, where each file goes in storage, and how much
// of it is used. Slice 1 takes photos only; videos come later with their own types.

/** The three files her browser makes from each photo: the website's, its thumbnail, and Instagram's 4:5 copy. */
export type MediaRole = "main" | "thumb" | "social";
export type UploadRequest = { role: MediaRole; type: string; size: number };

const MB = 1024 * 1024;

export const MEDIA_TYPES: Record<MediaRole, readonly string[]> = {
	main: ["image/webp", "image/jpeg"],
	thumb: ["image/webp", "image/jpeg"],
	social: ["image/jpeg"],
};

export const MEDIA_MAX_BYTES: Record<MediaRole, number> = { main: 4 * MB, thumb: 1 * MB, social: 8 * MB };

/** R2's free storage, and where she's warned before adding more. */
export const STORAGE_BYTES = 10 * 1024 ** 3;
export const STORAGE_WARN_BYTES = 8 * 1024 ** 3;

/** Instagram takes at most ten pictures in one post. */
export const MAX_PICKED = 10;

/** Why this file can't be uploaded, in her words, or null when it can. */
export function uploadProblem({ role, type, size }: UploadRequest): string | null {
	if (!MEDIA_TYPES[role].includes(type)) return role === "social" ? "Instagram's copy must be a JPEG." : "A photo in JPEG or WebP.";
	if (!(size > 0)) return "This photo is empty. Try another.";
	if (size > MEDIA_MAX_BYTES[role]) return "This photo is too big, even resized. Try another.";
	return null;
}

const SUFFIX: Record<MediaRole, string> = { main: "", thumb: "-thumb", social: "-social" };

/** Where a file goes: `events/<session>/<id>.webp`, with -thumb or -social for the other two. */
export function mediaKey(sessionId: string, id: string, role: MediaRole, type: string): string {
	return `events/${sessionId}/${id}${SUFFIX[role]}.${type === "image/webp" ? "webp" : "jpg"}`;
}

const KEY = /^events\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb|-social)?\.(webp|jpg)$/;

/** Which of a photo's files this key is, when it lies in this session's folder; null otherwise. */
export function keyRole(key: string, sessionId: string): MediaRole | null {
	const match = KEY.exec(key);
	if (!match || match[1] !== sessionId) return null;
	return match[2] === "-thumb" ? "thumb" : match[2] === "-social" ? "social" : "main";
}

// Rounded up below a gigabyte, so something stored never reads "0 MB".
const amount = (bytes: number) =>
	bytes >= 1024 ** 3 ? `${Number((bytes / 1024 ** 3).toFixed(1))} GB` : `${Math.ceil(bytes / 1024 ** 2)} MB`;

/** "1.2 GB of 10 GB used", and whether to warn her or stop adding. */
export function storageLine(usedBytes: number): { text: string; level: "ok" | "warn" | "full" } {
	const level = usedBytes >= STORAGE_BYTES ? "full" : usedBytes >= STORAGE_WARN_BYTES ? "warn" : "ok";
	return { text: `${amount(usedBytes)} of ${amount(STORAGE_BYTES)} used`, level };
}

/** One of a session's photos as the dashboard shows it: public addresses, never storage keys. */
export type MediaItem = {
	id: string;
	kind: "photo" | "video";
	position: number;
	url: string;
	thumbUrl: string;
	socialUrl: string | null;
	framing: number;
	width: number;
	height: number;
	bytes: number;
	durationMs: number | null;
	createdAt: Date;
};

/** "Landscape · 0.9 MB": what she needs to tell her photos apart. */
export function photoDetails(width: number, height: number, bytes: number): string {
	const shape = Math.abs(width / height - 1) < 0.02 ? "Square" : width > height ? "Landscape" : "Portrait";
	const size = bytes < 100 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
	return `${shape} · ${size}`;
}
