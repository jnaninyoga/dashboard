import { fromStudioTime } from "@/lib/utils/time";

import { describe, expect, it } from "vitest";

import { whenUnasked } from "./hours";

const at = (time: string, date = "2026-06-15") => fromStudioTime(date, time);

describe("whenUnasked", () => {
	it("goes out in the day", () => {
		expect(whenUnasked(at("07:00"), at("09:00"))).toBe("now");
		expect(whenUnasked(at("07:00"), at("20:59"))).toBe("now");
	});
	it("waits at night, so nobody's phone rings", () => {
		expect(whenUnasked(at("18:00"), at("21:00"))).toBe("morning");
		expect(whenUnasked(at("18:00"), at("02:00", "2026-06-16"))).toBe("morning");
		expect(whenUnasked(at("18:00"), at("08:59", "2026-06-16"))).toBe("morning");
	});
	it("still goes when she sent it within the hour: that's the time she chose", () => {
		expect(whenUnasked(at("21:30"), at("22:29"))).toBe("now");
		expect(whenUnasked(at("21:30"), at("22:31"))).toBe("morning");
	});
	it("goes by itself the day after at the latest: later, it may no longer be true", () => {
		expect(whenUnasked(at("00:10"), at("20:59", "2026-06-16"))).toBe("now");
		expect(whenUnasked(at("20:00"), at("09:30", "2026-06-17"))).toBe("ask");
		expect(whenUnasked(at("20:00"), at("09:30", "2026-07-15"))).toBe("ask");
	});
	it("doesn't promise a morning that would be too late", () => {
		expect(whenUnasked(at("20:00"), at("21:30", "2026-06-16"))).toBe("ask");
		expect(whenUnasked(at("20:00"), at("03:00", "2026-06-17"))).toBe("ask");
	});
});
