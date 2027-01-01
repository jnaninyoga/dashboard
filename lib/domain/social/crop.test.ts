import { describe, expect, it } from "vitest";

import { cropRect, INSTAGRAM_ASPECT, socialSize } from "./crop";

describe("cropRect", () => {
	it("slides a 4:5 frame across a landscape photo", () => {
		expect(cropRect(1600, 1067, INSTAGRAM_ASPECT, 0)).toEqual({ x: 0, y: 0, width: 854, height: 1067 });
		expect(cropRect(1600, 1067, INSTAGRAM_ASPECT, 0.5)).toEqual({ x: 373, y: 0, width: 854, height: 1067 });
		expect(cropRect(1600, 1067, INSTAGRAM_ASPECT, 1)).toEqual({ x: 746, y: 0, width: 854, height: 1067 });
	});

	it("slides it down a portrait photo taller than 4:5", () => {
		expect(cropRect(1200, 1600, INSTAGRAM_ASPECT, 0)).toEqual({ x: 0, y: 0, width: 1200, height: 1500 });
		expect(cropRect(1200, 1600, INSTAGRAM_ASPECT, 0.5)).toEqual({ x: 0, y: 50, width: 1200, height: 1500 });
		expect(cropRect(1200, 1600, INSTAGRAM_ASPECT, 1)).toEqual({ x: 0, y: 100, width: 1200, height: 1500 });
	});

	it("takes the full height of a square photo", () => {
		expect(cropRect(1600, 1600, INSTAGRAM_ASPECT, 0.5)).toEqual({ x: 160, y: 0, width: 1280, height: 1600 });
	});

	it("keeps a photo that is already 4:5 whole, wherever the frame is", () => {
		for (const framing of [0, 0.3, 1]) expect(cropRect(1080, 1350, INSTAGRAM_ASPECT, framing)).toEqual({ x: 0, y: 0, width: 1080, height: 1350 });
	});

	it("keeps a very wide panorama's frame inside the photo", () => {
		const rect = cropRect(1600, 400, INSTAGRAM_ASPECT, 1);
		expect(rect).toEqual({ x: 1280, y: 0, width: 320, height: 400 });
		expect(rect.x + rect.width).toBeLessThanOrEqual(1600);
	});

	it("treats a framing outside 0–1 as the nearest edge", () => {
		expect(cropRect(1600, 1067, INSTAGRAM_ASPECT, -1)).toEqual(cropRect(1600, 1067, INSTAGRAM_ASPECT, 0));
		expect(cropRect(1600, 1067, INSTAGRAM_ASPECT, 2)).toEqual(cropRect(1600, 1067, INSTAGRAM_ASPECT, 1));
		expect(cropRect(1600, 1067, INSTAGRAM_ASPECT, Number.NaN)).toEqual(cropRect(1600, 1067, INSTAGRAM_ASPECT, 0.5));
	});
});

describe("socialSize", () => {
	it("scales a large frame down to 1080 × 1350", () => {
		expect(socialSize({ x: 0, y: 0, width: 1280, height: 1600 })).toEqual({ width: 1080, height: 1350 });
	});

	it("never scales a small photo up", () => {
		expect(socialSize({ x: 0, y: 0, width: 320, height: 400 })).toEqual({ width: 320, height: 400 });
		expect(socialSize({ x: 0, y: 0, width: 854, height: 1067 })).toEqual({ width: 854, height: 1067 });
	});
});
