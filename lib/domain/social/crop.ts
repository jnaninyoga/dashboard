/** Where a post's picture sits inside a photo, in the photo's pixels. */
export type Rect = { x: number; y: number; width: number; height: number };

/** Instagram's tallest feed shape: every photo goes there as 4:5, so a carousel is one shape throughout. */
export const INSTAGRAM_ASPECT = 4 / 5;

/** The largest picture Instagram keeps at 4:5. */
export const SOCIAL_MAX = { width: 1080, height: 1350 };

/**
 * The largest `aspect` (width / height) rectangle inside the photo, placed at `framing` along the
 * side it can slide on: 0 is the left or top edge, 1 the right or bottom, 0.5 the middle. Rounded
 * toward wider, never under `aspect`: Instagram refuses a picture even a pixel taller than 4:5.
 */
export function cropRect(width: number, height: number, aspect: number, framing: number): Rect {
	const at = Number.isNaN(framing) ? 0.5 : Math.min(1, Math.max(0, framing));
	if (width / height > aspect) {
		const w = Math.min(width, Math.ceil(height * aspect));
		return { x: Math.round((width - w) * at), y: 0, width: w, height };
	}
	const h = Math.min(height, Math.floor(width / aspect));
	return { x: 0, y: Math.round((height - h) * at), width, height: h };
}

/** The size a 4:5 crop is saved at: down to `SOCIAL_MAX`, never up, and still no taller than 4:5 once rounded. */
export function socialSize(crop: Rect): { width: number; height: number } {
	const scale = Math.min(1, SOCIAL_MAX.width / crop.width, SOCIAL_MAX.height / crop.height);
	const width = Math.round(crop.width * scale);
	return { width, height: Math.min(Math.round(crop.height * scale), Math.floor(width / INSTAGRAM_ASPECT)) };
}
