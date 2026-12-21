/**
 * Connects a WhatsApp number to the dashboard from a terminal: Meta's test
 * number while developing, or a second number that only sends announcements.
 * (Her own number connects from Settings → WhatsApp instead.)
 *
 * It reads, from the environment:
 *   WA_SETUP_TOKEN            a System User token of the Business portfolio
 *   WA_SETUP_WABA_ID          the WhatsApp Business account's id
 *   WA_SETUP_PHONE_NUMBER_ID  the number's id (not the number)
 *   WA_SETUP_MODE             second_number (default) or own_number
 *   WA_SETUP_REPLY_PHONE      second_number only: Ouarda's usual number
 *   DATABASE_URL, META_APP_SECRET, META_TOKEN_KEY
 *
 * Run: npx tsx --env-file=.env.local scripts/whatsapp-connect.ts
 * It writes to whatever DATABASE_URL points at, and says which first.
 */
import { toE164 } from "@/lib/domain/requests/phone";
import { saveConnection } from "@/lib/whatsapp/connection";
import { readPhoneNumber, subscribeApp } from "@/services/whatsapp/messages";

function need(name: string): string {
	const value = process.env[name]?.trim();
	if (!value) throw new Error(`${name} is missing`);
	return value;
}

async function main() {
	const mode = process.env.WA_SETUP_MODE?.trim() || "second_number";
	if (mode !== "second_number" && mode !== "own_number") throw new Error("WA_SETUP_MODE is second_number or own_number");
	const replyPhone = mode === "second_number" ? toE164(need("WA_SETUP_REPLY_PHONE")) : undefined;
	if (mode === "second_number" && !replyPhone) throw new Error("WA_SETUP_REPLY_PHONE isn't a phone number");

	const creds = {
		token: need("WA_SETUP_TOKEN"),
		wabaId: need("WA_SETUP_WABA_ID"),
		phoneNumberId: need("WA_SETUP_PHONE_NUMBER_ID"),
	};
	const { host, pathname } = new URL(need("DATABASE_URL"));
	console.log(`Database: ${host}${pathname}`);

	const { displayPhone, displayName, limitPerDay } = await readPhoneNumber(creds);
	// Without this, Meta never calls our webhook: no delivery reports, no Stop.
	await subscribeApp(creds);
	await saveConnection({ ...creds, mode, displayPhone, displayName, replyPhone: replyPhone ?? null }, null);
	console.log(`Connected ${displayName} (${displayPhone}), up to ${limitPerDay ?? "?"} people a day.`);
}

main().then(
	() => process.exit(0),
	(error: unknown) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	},
);
