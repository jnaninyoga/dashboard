import { describe, expect, it } from "vitest";

import { type Candidate, estimateCost, groupByPhone, matchesPreset, type Recipient } from "./audience";

const today = "2026-06-15";
const day = (date: string) => new Date(`${date}T10:00:00Z`);
const card = (more: Partial<Candidate["wallets"][number]> = {}) => ({
	status: "active",
	remainingCredits: 5,
	expiresOn: "2026-08-15" as string | null,
	activatedAt: day("2026-05-15"),
	lastUsedAt: day("2026-06-10"),
	product: { name: "Carte 10" },
	...more,
});
const person = (id: string, more: Partial<Candidate> = {}): Candidate => ({
	id,
	fullName: `${id} Test`,
	birthDate: "1985-01-01",
	phone: "0661000001",
	wallets: [],
	lastCheckIn: null,
	...more,
});
const agreed = new Map([["212661000001", { okAt: day("2026-06-01"), stopAt: null }]]);

const family = [
	person("Adam", { birthDate: "2017-03-01", phone: "06 61 00 00 01", wallets: [card()] }),
	person("Yasmine", { birthDate: "2015-03-01", phone: "+212661000001", wallets: [card({ product: { name: "Enfants" } })] }),
	person("Amina"),
];

describe("groupByPhone", () => {
	it("sends one message per phone, for the oldest who has every field", () => {
		const { recipients, leftOut } = groupByPhone(family, agreed, ["card"], today);
		expect(leftOut).toEqual([]);
		expect(recipients).toEqual([
			{
				phoneKey: "212661000001",
				phone: "+212661000001",
				clientId: "Yasmine",
				clientIds: ["Amina", "Yasmine", "Adam"],
				names: ["Amina Test", "Yasmine Test", "Adam Test"],
				fields: { first_name: "Yasmine", card: "Enfants" },
			},
		]);
	});

	it("is for the mother when she has every field", () => {
		expect(groupByPhone(family, agreed, ["first_name"], today).recipients[0]).toMatchObject({
			clientId: "Amina",
			fields: { first_name: "Amina" },
		});
	});

	it("leaves out phones that stopped, or never agreed", () => {
		const stopped = new Map([["212661000001", { okAt: day("2026-06-01"), stopAt: day("2026-06-02") }]]);
		expect(groupByPhone(family, stopped, [], today)).toMatchObject({ recipients: [], leftOut: [{ reason: "stopped" }] });
		expect(groupByPhone(family, new Map(), [], today)).toMatchObject({
			recipients: [],
			leftOut: [{ reason: "not_agreed", clientIds: ["Amina", "Yasmine", "Adam"] }],
		});
	});

	it("leaves out a phone it can't use, one line per client", () => {
		const bad = [person("a", { phone: "12" }), person("b", { phone: "" })];
		expect(groupByPhone(bad, agreed, [], today).leftOut).toEqual([
			{ reason: "bad_phone", phoneKey: null, clientIds: ["a"], names: ["a Test"] },
			{ reason: "bad_phone", phoneKey: null, clientIds: ["b"], names: ["b Test"] },
		]);
	});

	it("says which field is missing", () => {
		expect(groupByPhone([person("Amina")], agreed, ["first_name", "card"], today).leftOut).toEqual([
			{ reason: "missing_field", phoneKey: "212661000001", clientIds: ["Amina"], names: ["Amina Test"], missing: "card" },
		]);
	});
});

describe("matchesPreset", () => {
	const matches = (preset: Parameters<typeof matchesPreset>[1], more: Partial<Candidate>) =>
		matchesPreset(person("x", more), preset, today, "agreed");

	it("everyone who agreed", () => {
		expect(matches("agreed", {})).toBe(true);
		expect(matchesPreset(person("x"), "agreed", today, "stopped")).toBe(false);
	});
	it("active card", () => {
		expect(matches("active_card", { wallets: [card()] })).toBe(true);
		expect(matches("active_card", { wallets: [card({ remainingCredits: 0 })] })).toBe(false);
	});
	it("card ends soon, by date or by credits", () => {
		expect(matches("card_ends_soon", { wallets: [card({ expiresOn: "2026-06-20" })] })).toBe(true);
		expect(matches("card_ends_soon", { wallets: [card({ remainingCredits: 1 })] })).toBe(true);
		expect(matches("card_ends_soon", { wallets: [card()] })).toBe(false);
		expect(matches("card_ends_soon", { wallets: [card({ expiresOn: "2026-06-10" })] })).toBe(false);
	});
	it("card ended, in the past three months", () => {
		expect(matches("card_ended", { wallets: [card({ expiresOn: "2026-04-01" })] })).toBe(true);
		expect(matches("card_ended", { wallets: [card({ expiresOn: "2026-01-01" })] })).toBe(false);
		expect(matches("card_ended", { wallets: [card({ remainingCredits: 0, lastUsedAt: day("2026-04-01") })] })).toBe(true);
		expect(matches("card_ended", { wallets: [card({ expiresOn: "2026-04-01" }), card()] })).toBe(false);
		expect(matches("card_ended", { wallets: [card({ status: "cancelled" })] })).toBe(false);
		expect(matches("card_ended", {})).toBe(false);
	});
	it("came recently", () => {
		expect(matches("came_recently", { lastCheckIn: day("2026-05-16") })).toBe(true);
		expect(matches("came_recently", { lastCheckIn: day("2026-05-15") })).toBe(false);
	});
	it("children, until the day they turn 16", () => {
		expect(matches("children", { birthDate: "2010-06-16" })).toBe(true);
		expect(matches("children", { birthDate: "2010-06-15" })).toBe(false);
	});
});

it("estimates the price for Morocco, and only counts other countries", () => {
	const to = (phoneKey: string) => ({ phoneKey }) as Recipient;
	const cost = estimateCost([to("212661000001"), to("212661000002"), to("212661000003"), to("33612345678")]);
	expect(cost.usd).toBeCloseTo(0.1242);
	expect(cost.foreign).toBe(1);
});
