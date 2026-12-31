import { cardForCheckIn } from "@/lib/domain/clients/membership-sale";
import { studioDateString } from "@/lib/utils/time";

/** What a message can say about each client. */
export type FieldKey = "first_name" | "card" | "sessions_left" | "card_ends" | "last_visit";

/** The examples are what the preview shows before anyone is picked, and what Meta reviews. */
export const FIELDS: { key: FieldKey; label: string; example: string }[] = [
	{ key: "first_name", label: "First name", example: "Fatima" },
	{ key: "card", label: "Card", example: "Carte 10" },
	{ key: "sessions_left", label: "Sessions left", example: "3" },
	{ key: "card_ends", label: "Card ends", example: "15 janvier" },
	{ key: "last_visit", label: "Last visit", example: "3 décembre" },
];

export type FieldClient = {
	fullName: string;
	birthDate: string;
	wallets: {
		status: string;
		remainingCredits: number;
		expiresOn: string | null;
		activatedAt: Date | string | null;
		lastUsedAt: Date | string | null;
		product: { name: string } | null;
	}[];
	lastCheckIn: Date | null;
};

const frenchDay = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
/** "15 juillet"; the first of a month is "1er" in French. */
const inFrench = (date: string) => frenchDay.format(new Date(`${date}T12:00:00Z`)).replace(/^1 /, "1er ");
/** WhatsApp refuses a value with a line break or a run of spaces. */
const oneLine = (text: string) => text.trim().replace(/\s+/g, " ");

/**
 * A client's own values, in French as the studio writes them. A field with
 * nothing to say is absent, never empty: a message is not sent with a hole.
 */
export function fieldValues(client: FieldClient, today: string): Partial<Record<FieldKey, string>> {
	const values: Partial<Record<FieldKey, string>> = {};
	const [firstName] = oneLine(client.fullName).split(" ");
	if (firstName) values.first_name = firstName;

	const card = cardForCheckIn(client.wallets, today);
	if (card) {
		values.card = oneLine(card.product?.name ?? "") || "votre carte";
		values.sessions_left = String(card.remainingCredits);
		if (card.expiresOn) values.card_ends = inFrench(card.expiresOn);
	}
	if (client.lastCheckIn) values.last_visit = inFrench(studioDateString(new Date(client.lastCheckIn)));
	return values;
}
