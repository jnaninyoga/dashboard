import { fromStudioTime } from "@/lib/utils/time";

import { describe, expect, it } from "vitest";

import { maySendUnasked } from "./hours";

const at = (time: string, date = "2026-06-15") => fromStudioTime(date, time);

describe("maySendUnasked", () => {
	it("goes out in the day", () => {
		expect(maySendUnasked(at("07:00"), at("09:00"))).toBe(true);
		expect(maySendUnasked(at("07:00"), at("20:59"))).toBe(true);
	});
	it("waits at night, so nobody's phone rings", () => {
		expect(maySendUnasked(at("18:00"), at("21:00"))).toBe(false);
		expect(maySendUnasked(at("18:00"), at("02:00", "2026-06-16"))).toBe(false);
		expect(maySendUnasked(at("18:00"), at("08:59", "2026-06-16"))).toBe(false);
	});
	it("still goes when she sent it within the hour: that's the time she chose", () => {
		expect(maySendUnasked(at("21:30"), at("22:29"))).toBe(true);
		expect(maySendUnasked(at("21:30"), at("22:31"))).toBe(false);
	});
});
