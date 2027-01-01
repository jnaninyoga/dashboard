// What Instagram and Facebook accept from a post. Slice 3 adds the post's own schema here.

export const INSTAGRAM_CAPTION_MAX = 2200;
export const INSTAGRAM_HASHTAGS_MAX = 30;

const count = (n: number) => n.toLocaleString("en-US");

/**
 * Why Instagram would refuse this caption, in her words, or null. Its length is counted in UTF-16
 * units, as JavaScript does: an emoji counts two, which errs on the side Instagram accepts.
 */
export function captionProblem(text: string, network: "instagram" | "facebook"): string | null {
	if (network !== "instagram") return null;
	if (text.length > INSTAGRAM_CAPTION_MAX) return `Instagram takes ${count(INSTAGRAM_CAPTION_MAX)} characters at most: ${count(text.length)} here.`;
	const hashtags = text.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
	if (hashtags > INSTAGRAM_HASHTAGS_MAX) return `Instagram takes ${INSTAGRAM_HASHTAGS_MAX} hashtags at most: ${hashtags} here.`;
	return null;
}
