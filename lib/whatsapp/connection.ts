// The studio's one WhatsApp connection: which number sends, and the token that
// lets it. A plain module, never "use server": what it returns holds the token.

import { openToken, sealToken } from "@/lib/crypto/token";
import { db } from "@/services/database";
import { whatsappConnection } from "@/services/database/schema";
import { type WaCredentials } from "@/services/whatsapp/templates";

import { and, eq, isNull } from "drizzle-orm";

const ID = "whatsapp";

export type WhatsappConnection = WaCredentials & {
	/** Her own number (coexistence), or a second one that only sends announcements. */
	mode: "own_number" | "second_number";
	displayPhone: string;
	displayName: string;
	/** Second number only: her usual number, for the automatic answer. */
	replyPhone: string | null;
	/** Since when Meta refuses the token. Nothing is sent until she reconnects. */
	brokenAt: Date | null;
};

export async function loadConnection(): Promise<WhatsappConnection | null> {
	const [row] = await db.select().from(whatsappConnection).where(eq(whatsappConnection.id, ID));
	if (!row) return null;
	return {
		mode: row.mode,
		wabaId: row.wabaId,
		phoneNumberId: row.phoneNumberId,
		displayPhone: row.displayPhone,
		displayName: row.displayName,
		token: openToken(row.token),
		replyPhone: row.replyPhone,
		brokenAt: row.brokenAt,
	};
}

/** Whether Meta refuses the token, so no message goes out until she reconnects. */
export async function whatsappNeedsReconnecting(): Promise<boolean> {
	const [row] = await db.select({ brokenAt: whatsappConnection.brokenAt }).from(whatsappConnection).where(eq(whatsappConnection.id, ID));
	return !!row?.brokenAt;
}

/** Connects, or reconnects: there is only ever one connection. */
export async function saveConnection(input: Omit<WhatsappConnection, "brokenAt">, connectedBy: string | null): Promise<void> {
	const now = new Date();
	const row = { ...input, token: sealToken(input.token), connectedBy, connectedAt: now, checkedAt: now, brokenAt: null };
	await db
		.insert(whatsappConnection)
		.values({ id: ID, ...row })
		.onConflictDoUpdate({ target: whatsappConnection.id, set: row });
}

/** Meta refused the token: remember since when. */
export async function markConnectionLapsed(): Promise<void> {
	await db
		.update(whatsappConnection)
		.set({ brokenAt: new Date() })
		.where(and(eq(whatsappConnection.id, ID), isNull(whatsappConnection.brokenAt)));
}

/** Meta answered: whatever was wrong is over. */
export async function markConnectionChecked(): Promise<void> {
	await db.update(whatsappConnection).set({ checkedAt: new Date(), brokenAt: null }).where(eq(whatsappConnection.id, ID));
}

export async function deleteConnection(): Promise<void> {
	await db.delete(whatsappConnection).where(eq(whatsappConnection.id, ID));
}
