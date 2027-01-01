import { describe, expect, it } from "vitest";

import { waitingLine } from "./waiting";

const at = (iso: string) => new Date(iso);
const now = at("2027-01-15T10:00:00Z");

describe("waitingLine", () => {
	it("says nothing about bookings from today", () => {
		expect(waitingLine([at("2027-01-15T06:00:00Z")], now)).toBeNull();
		expect(waitingLine([], now)).toBeNull();
	});

	it("counts the studio's days, not 24 hours", () => {
		expect(waitingLine([at("2027-01-14T22:30:00Z")], now)).toBe("It's been waiting since yesterday.");
	});

	it("speaks of the oldest when there are several", () => {
		expect(waitingLine([at("2027-01-15T06:00:00Z"), at("2027-01-12T09:00:00Z"), at("2027-01-14T09:00:00Z")], now)).toBe("The oldest has been waiting 3 days.");
	});

	it("says the days for a single one", () => {
		expect(waitingLine([at("2027-01-08T09:00:00Z")], now)).toBe("It's been waiting 7 days.");
	});
});
