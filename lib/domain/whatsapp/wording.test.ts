import { describe, expect, it } from "vitest";

import { templateButtons, templateFingerprint, templateName } from "./wording";

const input = { wabaId: "1", body: "Bonjour {{first_name}}.", language: "fr" as const, footer: "f", buttons: [] };

describe("templateFingerprint", () => {
	it("is the same for the same wording", () => expect(templateFingerprint({ ...input })).toBe(templateFingerprint(input)));

	it.each([{ language: "en" as const }, { body: "Bonsoir." }, { footer: "g" }, { wabaId: "2" }, { buttons: templateButtons({ mode: "own_number" }, "fr") }])(
		"changes with %j",
		(change) => expect(templateFingerprint({ ...input, ...change })).not.toBe(templateFingerprint(input)),
	);

	it("is another wording with a photo, a video or a PDF above it", () => {
		const hashes = [undefined, "image", "video", "document"].map((header) =>
			templateFingerprint({ ...input, header: header as "image" | undefined }),
		);
		expect(new Set(hashes).size).toBe(4);
		// Text alone keeps the hash it had before attachments existed.
		expect(hashes[0]).toBe(templateFingerprint(input));
	});

	it("gives a name Meta takes", () => expect(templateName(templateFingerprint(input))).toMatch(/^jy_[0-9a-f]{12}$/));
});

describe("templateButtons", () => {
	it("has only Stop on her own number, where people can just answer", () => {
		expect(templateButtons({ mode: "own_number" }, "fr")).toEqual([{ type: "quick_reply", text: "Stop" }]);
	});

	it("adds the way to Ouarda on the announcements number", () => {
		const url = (language: "fr" | "en" | "ar") =>
			templateButtons({ mode: "second_number" }, language).flatMap((button) => (button.type === "url" ? [button.url] : []));
		expect(url("fr")).toEqual(["https://jnaninyoga.com/studio/"]);
		expect(url("ar")).toEqual(["https://jnaninyoga.com/studio/"]);
		expect(url("en")).toEqual(["https://jnaninyoga.com/en/studio/"]);
		expect(templateButtons({ mode: "second_number" }, "fr")[0]).toEqual({ type: "quick_reply", text: "Stop" });
	});
});
