import { describe, expect, it } from "vitest";

import { type LeftOut, type Recipient } from "./audience";
import { costLabel, leftOutGroups, limitProblem, phonesLabel } from "./audience-words";

const to = (...names: string[]) => ({ names, clientIds: names }) as Recipient;
const out = (more: Partial<LeftOut>): LeftOut => ({ reason: "not_agreed", phoneKey: "1", clientIds: ["a"], names: ["Amina"], ...more });

it("counts phones, and clients when they share some", () => {
	expect(phonesLabel([to("Amina")])).toBe("1 phone");
	expect(phonesLabel([to("Amina"), to("Salma")])).toBe("2 phones");
	expect(phonesLabel([to("Amina", "Yasmine"), to("Salma")])).toBe("2 phones · 3 clients");
});

it("says the price, and that abroad isn't in it", () => {
	expect(costLabel({ usd: 1.5318, foreign: 0 })).toBe("about $1.53");
	expect(costLabel({ usd: 1.5318, foreign: 2 })).toBe("about $1.53, plus 2 abroad");
	expect(costLabel({ usd: 0, foreign: 1 })).toBe("1 abroad, at that country's price");
});

describe("limitProblem", () => {
	it("says how many too many", () => {
		expect(limitProblem(12, { limitPerDay: 250, usedToday: 240 })).toBe("WhatsApp lets you reach 10 more phones today.");
		expect(limitProblem(12, { limitPerDay: 250, usedToday: 249 })).toBe("WhatsApp lets you reach 1 more phone today.");
		expect(limitProblem(1, { limitPerDay: 250, usedToday: 260 })).toBe("You've reached WhatsApp's limit for today. Try again tomorrow.");
	});
	it("has nothing to say when it fits, or when WhatsApp gives no limit", () => {
		expect(limitProblem(10, { limitPerDay: 250, usedToday: 240 })).toBeNull();
		expect(limitProblem(0, { limitPerDay: 250, usedToday: 250 })).toBeNull();
		expect(limitProblem(5000, { limitPerDay: null, usedToday: 0 })).toBeNull();
	});
});

it("groups who's left out by what she can do about it, those she can ask first", () => {
	const groups = leftOutGroups([
		out({ reason: "bad_phone", phoneKey: null }),
		out({ reason: "stopped" }),
		out({ reason: "missing_field", missing: "card" }),
		out({ reason: "missing_field", missing: "sessions_left" }),
		out({ reason: "missing_field", missing: "last_visit" }),
		out({}),
	]);
	expect(groups.map((group) => [group.reason, group.title, group.phones.length])).toEqual([
		["not_agreed", "Haven't said yes yet", 1],
		["missing_field", "No active card", 2],
		["missing_field", "No visit yet", 1],
		["stopped", "Asked to stop", 1],
		["bad_phone", "Number that can't get WhatsApp", 1],
	]);
});
