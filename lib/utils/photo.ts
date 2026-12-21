/** Asks the canvas for an image of a type, at a quality (canvas.toBlob, as a promise). */
export type Encoder = (type: string, quality: number) => Promise<Blob | null>;

const QUALITY = 0.82;

/**
 * Encodes a photo as WebP, or as JPEG where the browser can't make WebP: an
 * iPhone's canvas quietly returns a PNG instead (too big, and wrongly named
 * if sent as WebP). The type returned is what the bytes really are. With
 * "jpeg" it's always a JPEG, which is what Meta takes everywhere.
 */
export async function encodePhoto(
	encode: Encoder,
	format: "web" | "jpeg" = "web",
): Promise<{ blob: Blob; type: "image/webp" | "image/jpeg" }> {
	const webp = format === "web" ? await encode("image/webp", QUALITY) : null;
	if (webp?.type === "image/webp") return { blob: webp, type: "image/webp" };
	const jpeg = await encode("image/jpeg", QUALITY);
	if (jpeg?.type === "image/jpeg") return { blob: jpeg, type: "image/jpeg" };
	throw new Error("This browser can't encode the photo");
}

/**
 * A photo from her phone made web-sized in the browser (longest side `longSide`, 1600px by
 * default; WebP, or JPEG on an iPhone and when asked) before it's sent. Call it in the browser only.
 */
export async function resizePhoto(file: File, longSide = 1600, format: "web" | "jpeg" = "web") {
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, longSide / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);
	const context = canvas.getContext("2d")!;
	if (format === "jpeg") {
		// A JPEG has no transparency: a poster's clear background would turn black.
		context.fillStyle = "#fff";
		context.fillRect(0, 0, canvas.width, canvas.height);
	}
	context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	return encodePhoto((type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality)), format);
}

/** The resized photo as a file to send, named after what its bytes are. */
export function photoFile(photo: Awaited<ReturnType<typeof resizePhoto>>) {
	return new File([photo.blob], photo.type === "image/webp" ? "photo.webp" : "photo.jpg", { type: photo.type });
}
