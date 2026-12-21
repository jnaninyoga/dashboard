import { phoneKey } from "@/lib/domain/requests/phone";
import { db } from "@/services/database";
import { whatsappPhones } from "@/services/database/schema";

import { z } from "zod";

export const consentChangeSchema = z.union([
	z.object({ agreed: z.literal(true), how: z.enum(["in_person", "whatsapp", "form"]) }),
	/** `stopped`: they asked. Otherwise she takes back an agreement she recorded. */
	z.object({ agreed: z.literal(false), stopped: z.boolean() }),
]);
export type ConsentChange = z.infer<typeof consentChangeSchema>;

type Executor = Pick<typeof db, "insert">;

/**
 * Records an agreement or a stop for a phone, so for everyone who shares it.
 * Returns false when the phone can't be one WhatsApp knows.
 */
export async function recordConsent(phone: string, change: ConsentChange, executor: Executor = db): Promise<boolean> {
	const key = phoneKey(phone);
	if (!key) return false;
	const now = new Date();
	const set = change.agreed
		? { okAt: now, okHow: change.how, updatedAt: now }
		: change.stopped
			? { stopAt: now, updatedAt: now }
			: { okAt: null, okHow: null, updatedAt: now };
	await executor
		.insert(whatsappPhones)
		.values({ phoneKey: key, ...set })
		.onConflictDoUpdate({ target: whatsappPhones.phoneKey, set });
	return true;
}

/** Whoever holds this phone asked for no more messages. */
export async function stopPhone(key: string, now: Date = new Date()): Promise<void> {
	const set = { stopAt: now, updatedAt: now };
	await db
		.insert(whatsappPhones)
		.values({ phoneKey: key, ...set })
		.onConflictDoUpdate({ target: whatsappPhones.phoneKey, set });
}
