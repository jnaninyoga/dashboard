import { phoneKey } from "@/lib/domain/requests/phone";
import { db } from "@/services/database";
import { whatsappPhones } from "@/services/database/schema";

import { gt, isNull, or } from "drizzle-orm";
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
 * Someone who asked to stop stays stopped (`"stopped"`), unless `overStop`:
 * only their profile, which shows her the Stop, may undo it. `"unusable"`
 * when the phone can't be one WhatsApp knows.
 */
export async function recordConsent(
	phone: string,
	change: ConsentChange,
	{ executor = db, overStop = false }: { executor?: Executor; overStop?: boolean } = {},
): Promise<"saved" | "stopped" | "unusable"> {
	const key = phoneKey(phone);
	if (!key) return "unusable";
	const now = new Date();
	const set = change.agreed
		? { okAt: now, okHow: change.how, updatedAt: now }
		: change.stopped
			? { stopAt: now, updatedAt: now }
			: { okAt: null, okHow: null, updatedAt: now };
	// Decided by the database, so a Stop that arrives at this very moment holds too.
	const notStopped = or(isNull(whatsappPhones.stopAt), gt(whatsappPhones.okAt, whatsappPhones.stopAt));
	const saved = await executor
		.insert(whatsappPhones)
		.values({ phoneKey: key, ...set })
		.onConflictDoUpdate({ target: whatsappPhones.phoneKey, set, setWhere: change.agreed && !overStop ? notStopped : undefined })
		.returning({ phoneKey: whatsappPhones.phoneKey });
	return saved.length ? "saved" : "stopped";
}

/** Whoever holds this phone asked for no more messages. */
export async function stopPhone(key: string, now: Date = new Date()): Promise<void> {
	const set = { stopAt: now, updatedAt: now };
	await db
		.insert(whatsappPhones)
		.values({ phoneKey: key, ...set })
		.onConflictDoUpdate({ target: whatsappPhones.phoneKey, set });
}
