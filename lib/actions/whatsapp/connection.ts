"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/require-user";
import { logServerError } from "@/lib/errors/server";
import { deleteConnection, loadConnection, markConnectionChecked, markConnectionLapsed } from "@/lib/whatsapp/connection";
import { GraphError } from "@/services/meta/graph";
import { readPhoneNumber } from "@/services/whatsapp/messages";

export type WhatsappSettings =
	| { connected: false }
	| {
			connected: true;
			mode: "own_number" | "second_number";
			displayPhone: string;
			displayName: string;
			/** How many different people it may write to in 24 hours; null when Meta doesn't say. */
			limitPerDay: number | null;
			lapsed: boolean;
	  };

/** The connection as Settings shows it, checked with Meta on the way. The token never leaves the server. */
export async function getWhatsappSettingsAction(): Promise<{ data?: WhatsappSettings; error?: string; ref?: string }> {
	await requireUser();
	try {
		const connection = await loadConnection();
		if (!connection) return { data: { connected: false } };
		const { mode, displayPhone, displayName } = connection;
		const shown = { connected: true as const, mode, displayPhone, displayName };
		try {
			const { limitPerDay } = await readPhoneNumber(connection);
			await markConnectionChecked();
			return { data: { ...shown, limitPerDay, lapsed: false } };
		} catch (error) {
			if (!(error instanceof GraphError)) throw error;
			if (error.kind === "lapsed" || error.kind === "permission") {
				await markConnectionLapsed();
				return { data: { ...shown, limitPerDay: null, lapsed: true } };
			}
			// Meta didn't answer: what we last knew still stands.
			return { data: { ...shown, limitPerDay: null, lapsed: connection.brokenAt !== null } };
		}
	} catch (error) {
		return { error: "Couldn't read the WhatsApp connection", ref: logServerError("Reading the WhatsApp connection", error) };
	}
}

/** Forgets the token. Messages already sent stay in Messages. */
export async function disconnectWhatsappAction(): Promise<{ success?: true; error?: string; ref?: string }> {
	await requireUser();
	try {
		await deleteConnection();
	} catch (error) {
		return { error: "Couldn't disconnect WhatsApp", ref: logServerError("Disconnecting WhatsApp", error) };
	}
	revalidatePath("/settings/whatsapp");
	revalidatePath("/messages");
	return { success: true };
}
