import { describe, expect, it } from "vitest";

import { type FieldClient, FIELDS, fieldValues } from "./fields";

const today = "2026-06-15";
const card = (more: Partial<FieldClient["wallets"][number]> = {}) => ({
	status: "active",
	remainingCredits: 3,
	expiresOn: "2026-07-15",
	activatedAt: "2026-05-15T10:00:00Z",
	lastUsedAt: null,
	product: { name: "Carte 10" },
	...more,
});
const client = (more: Partial<FieldClient> = {}): FieldClient => ({
	fullName: "  Fatima  Bennani ",
	birthDate: "1990-01-01",
	wallets: [],
	lastCheckIn: null,
	...more,
});

describe("fieldValues", () => {
	it("has a first name for everyone, and nothing it doesn't know", () => {
		expect(fieldValues(client(), today)).toEqual({ first_name: "Fatima" });
	});

	it("reads the card she would check in with", () => {
		expect(fieldValues(client({ wallets: [card()] }), today)).toEqual({
			first_name: "Fatima",
			card: "Carte 10",
			sessions_left: "3",
			card_ends: "15 juillet",
		});
	});

	it("ignores a card that ended", () => {
		expect(fieldValues(client({ wallets: [card({ expiresOn: "2026-06-14" })] }), today)).toEqual({ first_name: "Fatima" });
	});

	it("takes the card that ends first", () => {
		const wallets = [
			card({ expiresOn: "2026-08-01", product: { name: "Août" } }),
			card({ expiresOn: "2026-07-01", product: { name: "Juillet" } }),
		];
		expect(fieldValues(client({ wallets }), today)).toMatchObject({ card: "Juillet", card_ends: "1er juillet" });
	});

	it("names a card from before the price list, and leaves out an end it doesn't have", () => {
		const values = fieldValues(client({ wallets: [card({ product: null, expiresOn: null })] }), today);
		expect(values).toEqual({ first_name: "Fatima", card: "votre carte", sessions_left: "3" });
	});

	it("says when they last came, in the studio's day", () => {
		expect(fieldValues(client({ lastCheckIn: new Date("2026-06-03T09:00:00Z") }), today).last_visit).toBe("3 juin");
	});

	it("keeps a value on one line, as WhatsApp asks", () => {
		expect(fieldValues(client({ wallets: [card({ product: { name: " Carte\n  10 " } })] }), today).card).toBe("Carte 10");
	});
});

it("offers the five fields by name, each with an example", () => {
	expect(FIELDS.map((field) => field.label)).toEqual(["First name", "Card", "Sessions left", "Card ends", "Last visit"]);
	expect(FIELDS.every((field) => field.example)).toBe(true);
});
