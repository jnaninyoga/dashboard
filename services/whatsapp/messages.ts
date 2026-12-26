import { phoneKey } from "@/lib/domain/requests/phone";
import { type AttachmentKind } from "@/lib/domain/whatsapp/attachment";
import { type Language } from "@/lib/domain/whatsapp/copy";
import { graph, GraphError } from "@/services/meta/graph";

import { type WaCredentials } from "./templates";

/** What the Stop button sends back, whatever language it's written in. */
export const STOP_PAYLOAD = "STOP";

type Deps = { fetch?: typeof fetch };

/**
 * The sending lock. Only the production deploy may write to clients; anywhere
 * else (a developer's machine, a preview deploy, a local production build) only
 * the numbers in WHATSAPP_TEST_RECIPIENTS get anything. NODE_ENV is asked too,
 * because `vercel env pull` can write VERCEL_ENV into a developer's own file.
 */
export function maySendTo(digits: string): boolean {
	if (process.env.VERCEL_ENV === "production" && process.env.NODE_ENV === "production") return true;
	const key = phoneKey(digits);
	return key !== null && (process.env.WHATSAPP_TEST_RECIPIENTS ?? "").split(",").some((one) => phoneKey(one) === key);
}

async function send(creds: WaCredentials, to: string, content: object, deps: Deps): Promise<{ wamid: string }> {
	if (!maySendTo(to)) {
		throw new GraphError("refused", "Outside production, only WHATSAPP_TEST_RECIPIENTS can be written to");
	}
	const answer = await graph<{ messages?: { id: string }[] }>(`${creds.phoneNumberId}/messages`, {
		token: creds.token,
		method: "POST",
		body: { messaging_product: "whatsapp", recipient_type: "individual", to, ...content },
		fetch: deps.fetch,
	});
	const wamid = answer.messages?.[0]?.id;
	if (!wamid) throw new GraphError("unavailable", "Meta gave no message id");
	return { wamid };
}

/** The attachment of one message: a file Meta already has. */
export type MessageHeader = { kind: AttachmentKind; mediaId: string; name: string };

function headerComponent({ kind, mediaId, name }: MessageHeader) {
	const media = kind === "document" ? { id: mediaId, filename: name } : { id: mediaId };
	return { type: "header", parameters: [{ type: kind, [kind]: media }] };
}

/** Sends an approved wording to one phone, filled with that phone's fields. */
export function sendTemplate(
	creds: WaCredentials,
	message: { to: string; template: string; language: Language; fields: Record<string, string>; header?: MessageHeader },
	deps: Deps = {},
): Promise<{ wamid: string }> {
	const fields = Object.entries(message.fields).map(([name, text]) => ({ type: "text", parameter_name: name, text }));
	return send(
		creds,
		message.to,
		{
			type: "template",
			template: {
				name: message.template,
				language: { code: message.language },
				components: [
					...(message.header ? [headerComponent(message.header)] : []),
					...(fields.length ? [{ type: "body", parameters: fields }] : []),
					{
						type: "button",
						sub_type: "quick_reply",
						index: "0",
						parameters: [{ type: "payload", payload: STOP_PAYLOAD }],
					},
				],
			},
		},
		deps,
	);
}

/** A plain answer, allowed for 24 hours after the person wrote. */
export function sendText(creds: WaCredentials, message: { to: string; body: string }, deps: Deps = {}): Promise<{ wamid: string }> {
	return send(creds, message.to, { type: "text", text: { body: message.body } }, deps);
}

const TIER_LIMITS: Record<string, number> = {
	TIER_250: 250,
	TIER_1K: 1000,
	TIER_2K: 2000,
	TIER_10K: 10_000,
	TIER_100K: 100_000,
};

/** The number as Meta shows it, and how many different people it may write to in 24 hours. */
export async function readPhoneNumber(
	creds: WaCredentials,
	deps: Deps & { timeoutMs?: number } = {},
): Promise<{ displayPhone: string; displayName: string; limitPerDay: number | null }> {
	const number = await graph<{ display_phone_number?: string; verified_name?: string; messaging_limit_tier?: string }>(
		creds.phoneNumberId,
		{
			token: creds.token,
			query: { fields: "display_phone_number,verified_name,messaging_limit_tier" },
			fetch: deps.fetch,
			timeoutMs: deps.timeoutMs,
		},
	);
	return {
		displayPhone: number.display_phone_number ?? "",
		displayName: number.verified_name ?? "",
		limitPerDay: TIER_LIMITS[number.messaging_limit_tier ?? ""] ?? null,
	};
}

/** Asks Meta to send this account's events to our webhook. Without it, none arrive. */
export async function subscribeApp(creds: WaCredentials, deps: Deps = {}): Promise<void> {
	await graph(`${creds.wabaId}/subscribed_apps`, { token: creds.token, method: "POST", fetch: deps.fetch });
}
