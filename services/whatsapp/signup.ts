// Connecting her own number: what follows Meta's window (Embedded Signup),
// for a number that stays in the WhatsApp Business app on her phone.

import { graph, GraphError } from "@/services/meta/graph";
import { type WaCredentials } from "@/services/whatsapp/templates";

type Deps = { fetch?: typeof fetch };

/** Trades the window's code (good for 5 minutes, once) for the token that sends from her number. */
export async function exchangeCode(code: string, deps: Deps = {}): Promise<{ token: string }> {
	const appId = process.env.META_APP_ID;
	const secret = process.env.META_APP_SECRET;
	if (!appId) throw new Error("META_APP_ID is not set");
	if (!secret) throw new Error("META_APP_SECRET is not set");
	const answer = await graph<{ access_token?: string }>("oauth/access_token", {
		token: null,
		query: { client_id: appId, client_secret: secret, code },
		fetch: deps.fetch,
	});
	if (!answer.access_token) throw new GraphError("unknown", "Meta answered without a token");
	return { token: answer.access_token };
}

type ListedNumber = { id: string; display_phone_number?: string; verified_name?: string; is_on_biz_app?: boolean };

/**
 * The number she connected. Meta's window only names the account, so we look
 * for the one that's on her phone's app. Null when that isn't clear.
 */
export async function businessAppNumber(
	account: { wabaId: string; token: string },
	deps: Deps = {},
): Promise<{ id: string; displayPhone: string; displayName: string } | null> {
	const { data = [] } = await graph<{ data?: ListedNumber[] }>(`${account.wabaId}/phone_numbers`, {
		token: account.token,
		query: { fields: "id,display_phone_number,verified_name,is_on_biz_app" },
		fetch: deps.fetch,
	});
	const onApp = data.filter((number) => number.is_on_biz_app);
	// Meta can take a moment to say it's on the app: a lone number is still hers.
	const candidates = onApp.length > 0 ? onApp : data.filter((number) => number.is_on_biz_app === undefined);
	if (candidates.length !== 1) return null;
	const [number] = candidates;
	return { id: number.id, displayPhone: number.display_phone_number ?? "", displayName: number.verified_name ?? "" };
}

const SYNCS = ["smb_app_state_sync", "history"] as const;

/**
 * Asks for her contacts, then her history. Meta wants both within 24 hours of
 * connecting, or she has to start over; what it sends back is dropped unread
 * (`parseWebhook`). Each runs once per connection, so a refusal usually means
 * Meta already has it: those are returned to be logged, and don't stop the rest.
 */
export async function startCoexistenceSync(creds: WaCredentials, deps: Deps = {}): Promise<GraphError[]> {
	const refused: GraphError[] = [];
	for (const sync of SYNCS) {
		const ask = () =>
			graph(`${creds.phoneNumberId}/smb_app_data`, {
				token: creds.token,
				method: "POST",
				body: { messaging_product: "whatsapp", sync_type: sync },
				fetch: deps.fetch,
			});
		try {
			await ask().catch((error: unknown) => {
				if (error instanceof GraphError && error.kind === "unavailable") return ask();
				throw error;
			});
		} catch (error) {
			if (!(error instanceof GraphError) || error.kind !== "refused") throw error;
			refused.push(error);
		}
	}
	return refused;
}
