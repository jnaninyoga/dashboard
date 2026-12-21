import { ageOn } from "@/lib/domain/clients/health";
import { cardForCheckIn } from "@/lib/domain/clients/membership-sale";
import { renewalFor } from "@/lib/domain/clients/renewal";
import { phoneKey } from "@/lib/domain/requests/phone";
import { addDays, studioDateString } from "@/lib/utils/time";

import { type ConsentState, consentState } from "./consent";
import { type FieldClient, type FieldKey, fieldValues } from "./fields";

// Who a message goes to: the groups she can start from, then one message per
// phone, since a mother and her children often share one.

export const CARD_ENDED_WITHIN_DAYS = 90;
export const CAME_RECENTLY_DAYS = 30;
export const CHILD_UNDER = 16;

export type Preset = "agreed" | "active_card" | "card_ends_soon" | "card_ended" | "came_recently" | "children" | { listId: string };
export type NamedPreset = Exclude<Preset, { listId: string }>;

export const PRESET_LABELS: Record<NamedPreset, string> = {
	agreed: "Everyone who agreed",
	active_card: "Active card",
	card_ends_soon: "Card ends soon",
	card_ended: "Card ended",
	came_recently: "Came recently",
	children: "Children",
};

export type Candidate = FieldClient & { id: string; phone: string };

export function matchesPreset(client: Candidate, preset: NamedPreset, today: string, consent: ConsentState): boolean {
	switch (preset) {
		case "agreed":
			return consent === "agreed";
		case "active_card":
			return cardForCheckIn(client.wallets, today) !== null;
		case "card_ends_soon": {
			const reason = renewalFor(client.wallets, today)?.reason;
			return reason === "ends" || reason === "low";
		}
		case "card_ended": {
			const reason = renewalFor(client.wallets, today, CARD_ENDED_WITHIN_DAYS)?.reason;
			return reason === "expired" || reason === "used-up";
		}
		case "came_recently":
			return client.lastCheckIn !== null && studioDateString(new Date(client.lastCheckIn)) >= addDays(today, -CAME_RECENTLY_DAYS);
		case "children":
			return ageOn(client.birthDate, today) < CHILD_UNDER;
	}
}

/** One phone that gets the message. */
export type Recipient = {
	phoneKey: string;
	phone: string;
	/** Whose details fill it in. */
	clientId: string;
	/** Everyone picked on that phone, the oldest first. */
	clientIds: string[];
	names: string[];
	fields: Partial<Record<FieldKey, string>>;
};

export type LeftOutReason = "not_agreed" | "stopped" | "bad_phone" | "missing_field";
export type LeftOut = {
	reason: LeftOutReason;
	phoneKey: string | null;
	clientIds: string[];
	names: string[];
	/** The field the oldest of them has no value for. */
	missing?: FieldKey;
};

type Consents = Map<string, { okAt: Date | null; stopAt: Date | null }>;

/**
 * One message per phone, filled in for the oldest client on it who has every
 * field the text uses: the mother when she can be, otherwise the eldest
 * child. Phones that didn't agree, or would get a message with a hole in it,
 * are left out, with why.
 */
export function groupByPhone(
	picked: Candidate[],
	consent: Consents,
	used: FieldKey[],
	today: string,
): { recipients: Recipient[]; leftOut: LeftOut[] } {
	const recipients: Recipient[] = [];
	const leftOut: LeftOut[] = [];
	const phones = new Map<string, Candidate[]>();

	for (const client of picked) {
		const key = phoneKey(client.phone);
		if (key) phones.set(key, [...(phones.get(key) ?? []), client]);
		else leftOut.push({ reason: "bad_phone", phoneKey: null, clientIds: [client.id], names: [client.fullName] });
	}

	for (const [key, sharing] of phones) {
		const oldestFirst = [...sharing].sort((a, b) => a.birthDate.localeCompare(b.birthDate));
		const group = { phoneKey: key, clientIds: oldestFirst.map((c) => c.id), names: oldestFirst.map((c) => c.fullName) };

		const state = consentState(consent.get(key));
		if (state !== "agreed") {
			leftOut.push({ reason: state === "stopped" ? "stopped" : "not_agreed", ...group });
			continue;
		}

		const values = oldestFirst.map((client) => fieldValues(client, today));
		const chosen = values.findIndex((own) => used.every((field) => own[field]));
		if (chosen < 0) {
			leftOut.push({ reason: "missing_field", ...group, missing: used.find((field) => !values[0][field]) });
			continue;
		}
		const fields = Object.fromEntries(
			Object.entries(values[chosen]).filter(([field]) => field === "first_name" || used.includes(field as FieldKey)),
		);
		recipients.push({ ...group, phone: `+${key}`, clientId: oldestFirst[chosen].id, fields });
	}
	return { recipients, leftOut };
}

/**
 * One Marketing message to Morocco, in dollars: third-party rate cards from
 * October 2026, not yet confirmed on Meta's own.
 */
const MOROCCO_USD = 0.0414;

/** Roughly what a send costs. Numbers abroad have other prices, so they're only counted. */
export function estimateCost(recipients: Recipient[]): { usd: number; foreign: number } {
	const moroccan = recipients.filter((recipient) => recipient.phoneKey.startsWith("212")).length;
	return { usd: moroccan * MOROCCO_USD, foreign: recipients.length - moroccan };
}
