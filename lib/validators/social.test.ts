import { describe, expect, it } from "vitest";

import { captionProblem, INSTAGRAM_CAPTION_MAX, INSTAGRAM_HASHTAGS_MAX } from "./social";

describe("captionProblem", () => {
	it("takes an Instagram caption up to 2,200 characters", () => {
		expect(INSTAGRAM_CAPTION_MAX).toBe(2200);
		expect(captionProblem("a".repeat(2200), "instagram")).toBeNull();
		expect(captionProblem("a".repeat(2201), "instagram")).toBe("Instagram takes 2,200 characters at most: 2,201 here.");
	});

	it("takes up to 30 hashtags", () => {
		expect(INSTAGRAM_HASHTAGS_MAX).toBe(30);
		const tags = (n: number) => Array.from({ length: n }, (_, i) => `#tag${i}`).join(" ");
		expect(captionProblem(tags(30), "instagram")).toBeNull();
		expect(captionProblem(tags(31), "instagram")).toBe("Instagram takes 30 hashtags at most: 31 here.");
		expect(captionProblem("#yoga #marrakech #jnaninyoga #éveil", "instagram")).toBeNull();
	});

	it("has no limit on Facebook", () => {
		expect(captionProblem("a".repeat(5000), "facebook")).toBeNull();
	});
});
