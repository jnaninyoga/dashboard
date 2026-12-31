"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/require-user";
import { logServerError } from "@/lib/errors/server";
import { type WhatsappSignupInput, whatsappSignupSchema } from "@/lib/validators/whatsapp";
import {
	deleteConnection,
	loadConnection,
	markConnectionChecked,
	markConnectionLapsed,
	saveConnection,
} from "@/lib/whatsapp/connection";
import { GRAPH_VERSION, GraphError } from "@/services/meta/graph";
import { readPhoneNumber, subscribeApp } from "@/services/whatsapp/messages";
import { businessAppNumber, exchangeCode, startCoexistenceSync } from "@/services/whatsapp/signup";

/** What the page needs to open Meta's connection window. None of it is secret. */
export type SignupConfig = { appId: string; configId: string; version: string };

export type WhatsappSettings =
	/** `signup` is null until the developer has set up the window with Meta. */
	| { connected: false; signup: SignupConfig | null }
	| {
			connected: true;
			mode: "own_number" | "second_number";
			displayPhone: string;
			displayName: string;
			/** How many different people it may write to in 24 hours; null when Meta doesn't say. */
			limitPerDay: number | null;
			lapsed: boolean;
			/** To connect her own number again when it lapsed. */
			signup: SignupConfig | null;
	  };

function signupConfig(): SignupConfig | null {
	const appId = process.env.META_APP_ID;
	const configId = process.env.WHATSAPP_CONFIG_ID;
	return appId && configId ? { appId, configId, version: GRAPH_VERSION } : null;
}

/** The connection as Settings shows it, checked with Meta on the way. The token never leaves the server. */
export async function getWhatsappSettingsAction(): Promise<{ data?: WhatsappSettings; error?: string; ref?: string }> {
	await requireUser();
	try {
		const connection = await loadConnection();
		if (!connection) return { data: { connected: false, signup: signupConfig() } };
		const { mode, displayPhone, displayName } = connection;
		// The announcements number is connected by the developer, not from the page.
		const signup = mode === "own_number" ? signupConfig() : null;
		const shown = { connected: true as const, mode, displayPhone, displayName, signup };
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

/**
 * Connects her own number, once she's been through Meta's window. Nothing is
 * saved until every step went through: a number that sends but never reports
 * a Stop would be worse than none.
 */
export async function completeSignupAction(
	input: WhatsappSignupInput,
): Promise<{ success?: true; error?: string; ref?: string }> {
	const user = await requireUser();
	const parsed = whatsappSignupSchema.safeParse(input);
	if (!parsed.success) return { error: "Meta didn't say which number you connected. Try again." };
	const { code, wabaId } = parsed.data;
	try {
		const { token } = await exchangeCode(code);
		const number = await businessAppNumber({ wabaId, token });
		if (!number) {
			return { error: "That number isn't on the WhatsApp Business app. Try again and pick the one on your phone." };
		}
		const creds = { wabaId, token, phoneNumberId: number.id };
		await subscribeApp(creds);
		for (const refused of await startCoexistenceSync(creds)) logServerError("Syncing WhatsApp after connecting", refused);
		const { displayPhone, displayName } = number;
		await saveConnection({ ...creds, mode: "own_number", displayPhone, displayName, replyPhone: null }, user.id);
	} catch (error) {
		const ref = logServerError("Connecting WhatsApp", error);
		const quiet = error instanceof GraphError && error.kind === "unavailable";
		return { error: quiet ? "Meta didn't answer. Try again." : "Meta didn't accept the connection. Try again.", ref };
	}
	revalidatePath("/settings/whatsapp");
	revalidatePath("/messages");
	return { success: true };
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
