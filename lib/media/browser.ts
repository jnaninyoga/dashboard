// In her browser: the three files made from each photo, their upload straight to storage, and
// saving photos to her phone or computer for posting by hand. Browser only; no server import.
import { cropRect, INSTAGRAM_ASPECT, type Rect, socialSize } from "@/lib/domain/social/crop";
import { encodePhoto } from "@/lib/utils/photo";

const MAIN_SIDE = 1600;
const THUMB_SIDE = 600;

type PhotoType = "image/webp" | "image/jpeg";

/** Draws `source` (or its `crop`) onto a new canvas of this size, and encodes it. */
async function render(source: ImageBitmap, crop: Rect, width: number, height: number, format: "web" | "jpeg") {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d")!;
	context.imageSmoothingQuality = "high";
	if (format === "jpeg") {
		// A JPEG has no transparency: a clear background would turn black.
		context.fillStyle = "#fff";
		context.fillRect(0, 0, width, height);
	}
	context.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
	return encodePhoto((type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality)), format);
}

/** Instagram's 4:5 JPEG of a photo `width` × `height` px wide as stored, drawn from `source` (any size). */
function renderSocial(source: ImageBitmap, width: number, height: number, framing: number) {
	const crop = cropRect(width, height, INSTAGRAM_ASPECT, framing);
	const scale = source.width / width;
	const inSource = { x: crop.x * scale, y: crop.y * scale, width: crop.width * scale, height: crop.height * scale };
	const size = socialSize(crop);
	return render(source, inSource, size.width, size.height, "jpeg");
}

/**
 * The files stored for a photo from her phone: the website's (1600 px, WebP or JPEG on an iPhone),
 * a 600 px thumbnail in the same type, and Instagram's 4:5 JPEG (at most 1080 × 1350, never enlarged).
 */
export async function makePhotoFiles(file: File, framing = 0.5): Promise<{ main: Blob; thumb: Blob; social: Blob; type: PhotoType; width: number; height: number }> {
	const bitmap = await createImageBitmap(file);
	try {
		const whole = { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
		const scale = Math.min(1, MAIN_SIDE / Math.max(bitmap.width, bitmap.height));
		const width = Math.round(bitmap.width * scale);
		const height = Math.round(bitmap.height * scale);
		const main = await render(bitmap, whole, width, height, "web");
		const thumbScale = Math.min(1, THUMB_SIDE / Math.max(width, height));
		// Same type as the photo, so both keys end the same way on the server.
		const thumb = await render(bitmap, whole, Math.round(width * thumbScale), Math.round(height * thumbScale), main.type === "image/webp" ? "web" : "jpeg");
		if (thumb.type !== main.type) throw new Error("This browser can't encode the photo");
		const social = await renderSocial(bitmap, width, height, framing);
		return { main: main.blob, thumb: thumb.blob, social: social.blob, type: main.type, width, height };
	} finally {
		bitmap.close();
	}
}

/** Instagram's 4:5 JPEG of a stored photo, with the frame where she moved it. Needs the bucket's CORS for this origin. */
export async function makeSocialFromUrl(url: string, width: number, height: number, framing: number): Promise<Blob> {
	const response = await fetch(url, { mode: "cors" });
	if (!response.ok) throw new Error(`The photo didn't load (${response.status})`);
	const bitmap = await createImageBitmap(await response.blob());
	try {
		return (await renderSocial(bitmap, width, height, framing)).blob;
	} finally {
		bitmap.close();
	}
}

/** A stored photo as a JPEG, for places that may not take WebP (Facebook's composer). A JPEG comes back as it is. */
export async function asJpeg(blob: Blob): Promise<Blob> {
	if (blob.type === "image/jpeg") return blob;
	const bitmap = await createImageBitmap(blob);
	try {
		return (await render(bitmap, { x: 0, y: 0, width: bitmap.width, height: bitmap.height }, bitmap.width, bitmap.height, "jpeg")).blob;
	} finally {
		bitmap.close();
	}
}

/** Uploads a file to a signed URL, reporting progress from 0 to 1. */
export function putFile(url: string, blob: Blob, onProgress?: (fraction: number) => void): Promise<void> {
	return new Promise((resolve, reject) => {
		const request = new XMLHttpRequest();
		request.open("PUT", url);
		request.setRequestHeader("Content-Type", blob.type);
		request.upload.onprogress = (event) => {
			if (event.lengthComputable) onProgress?.(event.loaded / event.total);
		};
		request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(new Error(`Storage refused the upload (${request.status})`)));
		request.onerror = () => reject(new Error("The connection dropped. Check it, then try again."));
		request.send(blob);
	});
}

/** Downloads each file, as a computer does. */
export function downloadFiles(files: File[]): void {
	for (const file of files) {
		const url = URL.createObjectURL(file);
		const link = document.createElement("a");
		link.href = url;
		link.download = file.name;
		document.body.append(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
	}
}

type Sharer = { canShare?: (data: ShareData) => boolean; share?: (data: ShareData) => Promise<void> };

/**
 * Saves photos for posting by hand: on a phone, the share sheet (Save to Photos, or straight to
 * Instagram); elsewhere, or when the browser refuses, a download.
 */
export async function saveFiles(files: File[], sharer: Sharer = navigator, download: (files: File[]) => void = downloadFiles): Promise<"shared" | "downloaded" | "cancelled"> {
	if (sharer.share && sharer.canShare?.({ files })) {
		try {
			await sharer.share({ files });
			return "shared";
		} catch (error) {
			if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
		}
	}
	download(files);
	return "downloaded";
}

/** "jnaninyoga-lever-agafay-1-instagram.jpg". */
export function savedName(slug: string, index: number, network: "instagram" | "facebook", type: string): string {
	return `jnaninyoga-${slug}-${index + 1}-${network}.${type === "image/webp" ? "webp" : "jpg"}`;
}
