import { describe, expect, it } from "vitest";

import { fieldsUsed, fillText, fromSegments, textProblem, tidyText, toSegments } from "./text";

const hello = "Bonjour {{first_name}}, à bientôt.";

describe("segments", () => {
	it("splits the text around its fields, and puts it back", () => {
		expect(toSegments(hello)).toEqual([
			{ type: "text", text: "Bonjour " },
			{ type: "field", key: "first_name" },
			{ type: "text", text: ", à bientôt." },
		]);
		expect(fromSegments(toSegments(hello))).toBe(hello);
	});

	it("keeps lines, and leaves braces it doesn't know as text", () => {
		const text = "Un\n\n{{card}}{{prenom}} {ok}";
		expect(toSegments(text).filter((s) => s.type === "field")).toEqual([{ type: "field", key: "card" }]);
		expect(fromSegments(toSegments(text))).toBe(text);
	});

	it("has none for an empty text", () => expect(toSegments("")).toEqual([]));
});

it("lists the fields used, once each, in order", () => {
	expect(fieldsUsed("{{card}} {{first_name}} {{card}}")).toEqual(["card", "first_name"]);
});

describe("textProblem", () => {
	it.each([
		["   ", "empty"],
		["{{first_name}}, bonjour", "starts_with_field"],
		["  {{first_name}}, bonjour", "starts_with_field"],
		["Merci {{first_name}}", "ends_with_field"],
		["Merci {{first_name}}\n", "ends_with_field"],
		["a".repeat(1025), "too_long"],
		["Salut {{prenom}} !", "unknown_field"],
		["Salut {{ !", "unknown_field"],
	])("%j is %s", (text, problem) => expect(textProblem(text)).toBe(problem));

	it.each(["Merci {{first_name}}.", hello, "a".repeat(1024), "Salut {toi} !"])("%j is fine", (text) =>
		expect(textProblem(text)).toBeNull(),
	);
});

it("fills the fields in", () => {
	expect(fillText("Bonjour {{first_name}}.", { first_name: "Fatima" })).toBe("Bonjour Fatima.");
	expect(fillText("{{card}}: $& {{first_name}}", { card: "A $1", first_name: "B" })).toBe("A $1: $& B");
});

it("tidies a text the way WhatsApp takes it: no blank ends, one empty line at most", () => {
	expect(tidyText("  Bonjour,\r\n\r\n\r\n\r\nÀ bientôt. \n")).toBe("Bonjour,\n\nÀ bientôt.");
});
