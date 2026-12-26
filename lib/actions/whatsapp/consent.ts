"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/require-user";
import { phoneKey } from "@/lib/domain/requests/phone";
import { type ConsentState, consentState, type OkHow } from "@/lib/domain/whatsapp/consent";
import { type MessageStatus } from "@/lib/domain/whatsapp/delivery";
import { fillText } from "@/lib/domain/whatsapp/text";
import { withoutVisitorData } from "@/lib/errors/redact";
import { logServerError } from "@/lib/errors/server";
import { type ConsentChange, consentChangeSchema, recordConsent } from "@/lib/whatsapp/consent";
import { db } from "@/services/database";
import { clients, whatsappMessages, whatsappPhones, whatsappSends } from "@/services/database/schema";

import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";

export type ClientWhatsapp = {
	state: ConsentState;
	okAt: Date | null;
	okHow: OkHow | null;
	stopAt: Date | null;
	/** The other clients on this phone: what it agrees to counts for them too. */
	sharedWith: { id: string; fullName: string }[];
	phoneUsable: boolean;
	/** The last messages this phone got, as they were read. */
	messages: { sendId: string; text: string; status: MessageStatus; createdAt: Date }[];
};

const LAST_MESSAGES = 5;

/** Where a client's phone stands on WhatsApp messages, and who shares it. */
export async function getClientWhatsappAction(
	clientId: string,
): Promise<{ data?: ClientWhatsapp; error?: string; ref?: string }> {
	await requireUser();
	try {
		// Phones are kept as she typed them, so they're compared by key here.
		const everyone = await db
			.select({ id: clients.id, fullName: clients.fullName, phone: clients.phone })
			.from(clients)
			.orderBy(asc(clients.fullName));
		const client = everyone.find((one) => one.id === clientId);
		if (!client) return { error: "This client isn't there any more" };
		const key = phoneKey(client.phone);
		if (!key) return { data: { state: "not_asked", okAt: null, okHow: null, stopAt: null, sharedWith: [], phoneUsable: false, messages: [] } };

		const [[row], messages] = await Promise.all([
			db.select().from(whatsappPhones).where(eq(whatsappPhones.phoneKey, key)),
			db
				.select({
					sendId: whatsappSends.id,
					text: whatsappSends.text,
					fields: whatsappMessages.fields,
					status: whatsappMessages.status,
					createdAt: whatsappSends.createdAt,
				})
				.from(whatsappMessages)
				.innerJoin(whatsappSends, eq(whatsappMessages.sendId, whatsappSends.id))
				// Still queued means it hasn't gone to this phone, and may never.
				.where(and(eq(whatsappMessages.phoneKey, key), ne(whatsappMessages.status, "queued")))
				.orderBy(desc(whatsappSends.createdAt))
				.limit(LAST_MESSAGES),
		]);
		return {
			data: {
				state: consentState(row),
				okAt: row?.okAt ?? null,
				okHow: row?.okHow ?? null,
				stopAt: row?.stopAt ?? null,
				sharedWith: everyone
					.filter((one) => one.id !== clientId && phoneKey(one.phone) === key)
					.map(({ id, fullName }) => ({ id, fullName })),
				phoneUsable: true,
				messages: messages.map(({ fields, text, ...message }) => ({ ...message, text: fillText(text, fields) })),
			},
		};
	} catch (error) {
		return { error: "Couldn't read the WhatsApp agreement", ref: logServerError("Reading a WhatsApp agreement", withoutVisitorData(error)) };
	}
}

/** Records that a client's phone agreed, asked to stop, or was never asked after all. */
export async function setPhoneConsentAction(
	clientId: string,
	change: ConsentChange,
): Promise<{ success?: true; error?: string; ref?: string }> {
	await requireUser();
	const parsed = consentChangeSchema.safeParse(change);
	if (!parsed.success) return { error: "Say how they agreed" };
	try {
		const [client] = await db.select({ phone: clients.phone }).from(clients).where(eq(clients.id, clientId));
		if (!client) return { error: "This client isn't there any more" };
		if ((await recordConsent(client.phone, parsed.data, { overStop: true })) === "unusable") return { error: "This phone can't receive WhatsApp" };
	} catch (error) {
		return { error: "Couldn't save the agreement", ref: logServerError("Saving a WhatsApp agreement", withoutVisitorData(error)) };
	}
	revalidatePath("/clients", "layout");
	revalidatePath("/messages", "layout");
	return { success: true };
}

const agreedSchema = z.object({ clientIds: z.array(z.uuid()).min(1).max(1000), how: z.enum(["in_person", "whatsapp", "form"]) });

/**
 * Records that several clients told her yes the same way, from New message.
 * A phone that asked to stop is skipped: only its own page can undo that.
 */
export async function markAgreedAction(
	clientIds: string[],
	how: OkHow,
): Promise<{ data?: { phones: number }; error?: string; ref?: string }> {
	await requireUser();
	const parsed = agreedSchema.safeParse({ clientIds, how });
	if (!parsed.success) return { error: "Say who agreed, and how" };
	try {
		const picked = await db.select({ phone: clients.phone }).from(clients).where(inArray(clients.id, parsed.data.clientIds));
		const phones = new Map(picked.flatMap(({ phone }) => (phoneKey(phone) ? [[phoneKey(phone)!, phone] as const] : [])));
		const saved = await db.transaction(async (tx) => {
			const outcomes = [];
			for (const phone of phones.values()) outcomes.push(await recordConsent(phone, { agreed: true, how: parsed.data.how }, { executor: tx }));
			return outcomes.filter((outcome) => outcome === "saved").length;
		});
		revalidatePath("/clients", "layout");
		return { data: { phones: saved } };
	} catch (error) {
		return { error: "Couldn't save the agreements", ref: logServerError("Saving WhatsApp agreements", withoutVisitorData(error)) };
	}
}
