import { type LeftOut, type LeftOutReason, type Recipient } from "./audience";
import { type FieldKey } from "./fields";

// What New message says about who gets it.

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** "2 phones · 3 clients": one message each, so phones come first. */
export function phonesLabel(recipients: Pick<Recipient, "clientIds">[]): string {
	const clients = recipients.reduce((sum, recipient) => sum + recipient.clientIds.length, 0);
	const phones = count(recipients.length, "phone");
	return clients === recipients.length ? phones : `${phones} · ${count(clients, "client")}`;
}

export function costLabel({ usd, foreign }: { usd: number; foreign: number }): string {
	if (!usd) return `${foreign} abroad, at that country's price`;
	return `about $${usd.toFixed(2)}${foreign ? `, plus ${foreign} abroad` : ""}`;
}

/** Why these phones are too many for today, or null. The limit counts phones not yet written to in 24 hours. */
export function limitProblem(newPhones: number, today: { limitPerDay: number | null; usedToday: number }): string | null {
	if (today.limitPerDay === null) return null;
	const room = Math.max(0, today.limitPerDay - today.usedToday);
	if (newPhones <= room) return null;
	return room ? `WhatsApp lets you reach ${count(room, "more phone")} today.` : "You've reached WhatsApp's limit for today. Try again tomorrow.";
}

const TITLES: Record<Exclude<LeftOutReason, "missing_field">, string> = {
	not_agreed: "Haven't said yes yet",
	stopped: "Asked to stop",
	bad_phone: "Number that can't get WhatsApp",
};
const MISSING: Record<FieldKey, string> = {
	first_name: "No name",
	card: "No active card",
	sessions_left: "No active card",
	card_ends: "No card with an end date",
	last_visit: "No visit yet",
};
/** First the ones she can do something about here. */
const ORDER: LeftOutReason[] = ["not_agreed", "missing_field", "stopped", "bad_phone"];

export type LeftOutGroup = { reason: LeftOutReason; title: string; phones: LeftOut[] };

/** Who doesn't get it, by why. */
export function leftOutGroups(leftOut: LeftOut[]): LeftOutGroup[] {
	const groups = new Map<string, LeftOutGroup>();
	for (const phone of leftOut) {
		const title = phone.reason === "missing_field" ? MISSING[phone.missing ?? "first_name"] : TITLES[phone.reason];
		const group = groups.get(title) ?? { reason: phone.reason, title, phones: [] };
		group.phones.push(phone);
		groups.set(title, group);
	}
	return [...groups.values()].sort((a, b) => ORDER.indexOf(a.reason) - ORDER.indexOf(b.reason));
}
