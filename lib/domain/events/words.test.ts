import { describe, expect, it } from "vitest";

import { cleanText, POEM_LINE_MAX, siteWords, translateUrl, translationsFor, type WordsInput, wordsProblems, wordsRow } from "./words";

const input = (over: Partial<WordsInput> = {}): WordsInput => ({ form: "words", lang: "fr", body: "Un matin au bord du lac.", translationFr: "", translationEn: "", credit: "", ...over });

describe("translationsFor", () => {
	it("asks for the site languages a text isn't written in", () => {
		expect(translationsFor("fr")).toEqual(["en"]);
		expect(translationsFor("en")).toEqual(["fr"]);
		expect(translationsFor("ar")).toEqual(["fr", "en"]);
	});
});

describe("cleanText", () => {
	it("keeps the lines as written, without stray spaces or blank lines at the ends", () => {
		expect(cleanText("\r\n  صباح هادئ  \r\nماء ساكن\n\n")).toBe("صباح هادئ\nماء ساكن");
	});
});

describe("wordsProblems", () => {
	it("needs the words themselves", () => {
		expect(wordsProblems(input({ body: " \n " }))).toEqual(["Write the words"]);
	});

	it("keeps each line of a poem short enough to stay whole on a phone", () => {
		const long = "x".repeat(POEM_LINE_MAX + 1);
		expect(wordsProblems(input({ form: "poem", body: `short\n${long}` }))).toContain(`Keep each line of the poem under ${POEM_LINE_MAX} characters, so it fits a phone`);
		expect(wordsProblems(input({ form: "words", body: long }))).toEqual([]);
	});

	it("limits the name it is credited to", () => {
		expect(wordsProblems(input({ credit: "x".repeat(61) }))).toEqual(["Keep the name under 60 characters"]);
	});

	it("leaves translations optional", () => {
		expect(wordsProblems(input({ lang: "ar", body: "صباح هادئ" }))).toEqual([]);
	});
});

describe("wordsRow", () => {
	it("keeps only the translations the language needs, and none for an empty one", () => {
		expect(wordsRow(input({ lang: "fr", translationFr: "ignored", translationEn: " A morning by the lake. " }))).toMatchObject({ translationFr: null, translationEn: "A morning by the lake." });
		expect(wordsRow(input({ lang: "ar", body: "صباح هادئ", translationFr: "Un matin calme", translationEn: "  " }))).toMatchObject({ translationFr: "Un matin calme", translationEn: null });
	});

	it("credits a participant when no name is given", () => {
		expect(wordsRow(input({ credit: "  " })).credit).toBeNull();
		expect(wordsRow(input({ credit: " Samira " })).credit).toBe("Samira");
	});
});

describe("siteWords", () => {
	const row = (over: Record<string, unknown> = {}) => ({
		id: "w1",
		form: "poem" as const,
		lang: "ar" as const,
		body: "صباح هادئ\nماء ساكن",
		translationFr: "Un matin calme\nUne eau tranquille",
		translationEn: null,
		credit: null,
		photoUpdatedAt: null,
		createdAt: new Date("2026-06-10T10:00:00Z"),
		...over,
	});

	it("gives the website the words in the order she added them, with what it needs to show them", () => {
		const later = row({ id: "w2", createdAt: new Date("2026-06-11T10:00:00Z"), photoUpdatedAt: new Date("2026-06-12T08:00:00Z"), credit: "S." });
		expect(siteWords([later, row()])).toEqual([
			{ id: "w1", form: "poem", lang: "ar", text: "صباح هادئ\nماء ساكن", translation: { fr: "Un matin calme\nUne eau tranquille", en: null }, by: null, photo: false, photoVersion: null },
			{ id: "w2", form: "poem", lang: "ar", text: "صباح هادئ\nماء ساكن", translation: { fr: "Un matin calme\nUne eau tranquille", en: null }, by: "S.", photo: true, photoVersion: new Date("2026-06-12T08:00:00Z").getTime() },
		]);
	});

	it("never sends a translation into the language the words are written in", () => {
		expect(siteWords([row({ lang: "fr", body: "Un matin", translationFr: "stale" })])[0].translation).toEqual({ fr: null, en: null });
	});
});

describe("translateUrl", () => {
	it("opens Google Translate from the words' language, with the text in", () => {
		expect(translateUrl("صباح هادئ", "ar", "fr")).toBe(`https://translate.google.com/?sl=ar&tl=fr&op=translate&text=${encodeURIComponent("صباح هادئ")}`);
	});
});
