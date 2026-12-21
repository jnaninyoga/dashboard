import { phoneKey } from "@/lib/domain/requests/phone";

/** Where a phone stands on WhatsApp messages from the studio. */
export type ConsentState = "agreed" | "stopped" | "not_asked";

/** Asking to stop wins over agreeing, until she records a newer agreement. */
export function consentState(row: { okAt: Date | null; stopAt: Date | null } | undefined): ConsentState {
	if (row?.stopAt && (!row.okAt || row.stopAt >= row.okAt)) return "stopped";
	return row?.okAt ? "agreed" : "not_asked";
}

/** How someone told her yes. */
export const OK_HOW = { in_person: "In person", whatsapp: "On WhatsApp", form: "On a form" } as const;
export type OkHow = keyof typeof OK_HOW;

type Agreement = { phone?: string; ok?: boolean; how?: OkHow };

const samePhone = (before: Agreement, after: Agreement) => phoneKey(before.phone ?? "") === phoneKey(after.phone ?? "");

/**
 * Whether the client form's switch is on: as she set it (`after.ok`), or,
 * until she touches it, as this phone stands. A phone agrees, not a client,
 * so typing a new number turns it off: nobody asked that one yet.
 */
export function switchedOn(before: Agreement, after: Agreement): boolean {
	return after.ok ?? (!!before.ok && samePhone(before, after));
}

/**
 * What saving the client form changes: a yes, taking one back, or nothing.
 * Nothing when she didn't touch the switch, so saving another detail never
 * re-dates an agreement or undoes a Stop that came in meanwhile. A switch
 * left off never takes back what whoever shares a new phone agreed to.
 */
export function agreementToSave(before: Agreement, after: Agreement): "yes" | "no" | null {
	const agreedHere = !!before.ok && samePhone(before, after);
	if (switchedOn(before, after)) return agreedHere && before.how === after.how ? null : "yes";
	return agreedHere ? "no" : null;
}

/** Letters only, lower case, no accents: "Arrêter !" and "arreter" are the same word. */
const plain = (text: string) =>
	text
		.normalize("NFD")
		.replace(/[^\p{L}\s]/gu, "")
		.trim()
		.toLowerCase();

const STOP_WORDS = new Set(["stop", "arrêt", "arrêter", "désabonner", "unsubscribe", "توقف", "إيقاف"].map(plain));

/** Someone who types only a stop word means it. "Stop the 5pm class?" is a question. */
export function isStopWord(text: string): boolean {
	return STOP_WORDS.has(plain(text));
}
