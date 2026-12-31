import { describe, expect, it } from "vitest";

import { advanceStatus, messageFailure, templateRefusal } from "./delivery";

describe("advanceStatus", () => {
	it.each([
		["sending", "sent", "sent"],
		["sending", "delivered", "delivered"],
		["sent", "delivered", "delivered"],
		["sent", "read", "read"],
		["delivered", "read", "read"],
		// Meta sends "delivered" before "sent" for the same message (seen 2026-12-21).
		["delivered", "sent", null],
		["read", "delivered", null],
		["read", "read", null],
		["sending", "failed", "failed"],
		["sent", "held_back", "held_back"],
		["delivered", "failed", null],
		["failed", "delivered", null],
		["held_back", "read", null],
	] as const)("%s + %s → %s", (current, incoming, expected) => expect(advanceStatus(current, incoming)).toBe(expected));
});

describe("messageFailure", () => {
	it("held back by WhatsApp, not charged", () => {
		expect(messageFailure(131049)).toMatchObject({ status: "held_back", stopsPhone: false });
		expect(messageFailure(131049).reason).toContain("Not charged");
		expect(messageFailure(130472).status).toBe("held_back");
	});
	it("someone who turned marketing off counts as Stop", () =>
		expect(messageFailure(131050)).toMatchObject({ status: "failed", stopsPhone: true }));
	it("not on WhatsApp", () => expect(messageFailure(131026).reason).toContain("isn't on WhatsApp"));
	it("a refused field", () => expect(messageFailure(132012).reason).toContain("wording or a field"));
	it("gives the code when it has no words for it", () =>
		expect(messageFailure(131999).reason).toBe("WhatsApp couldn't deliver it (code 131999)."));
	it("no code", () => expect(messageFailure(undefined).reason).toContain("unknown"));
});

describe("templateRefusal", () => {
	it("says what to change", () => {
		expect(templateRefusal("INVALID_FORMAT")).toContain("start or end with a field");
		expect(templateRefusal("TAG_CONTENT_MISMATCH")).toContain("language");
		expect(templateRefusal("SCAM")).toBe(templateRefusal("ABUSIVE_CONTENT"));
		expect(templateRefusal("INCORRECT_CATEGORY")).toContain("classed it differently");
	});
	it.each([null, undefined, "NONE", "SOMETHING_NEW"])("%s falls back", (reason) =>
		expect(templateRefusal(reason)).toBe("WhatsApp refused this wording."),
	);
});
