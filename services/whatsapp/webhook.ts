import { createHmac, timingSafeEqual } from "node:crypto";

import { type TemplateCategory, toTemplateCategory } from "./templates";

/** Checks that a webhook comes from Meta: an HMAC of the raw body, keyed by the app secret. */
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
	if (!appSecret || !header) return false;
	const expected = Buffer.from(`sha256=${createHmac("sha256", appSecret).update(rawBody).digest("hex")}`);
	const given = Buffer.from(header);
	return given.length === expected.length && timingSafeEqual(given, expected);
}

export type WebhookEvent =
	| { kind: "status"; wamid: string; status: "sent" | "delivered" | "read" | "failed"; errorCode?: number }
	| { kind: "template"; metaId: string; event: string; reason: string | null }
	| { kind: "category"; metaId: string; category: TemplateCategory }
	| { kind: "button"; from: string; payload: string }
	/** `body` is empty for a photo, a voice note or anything else without words. */
	| { kind: "text"; from: string; body: string }
	| { kind: "account"; event: string };

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const asObject = (value: unknown): Json => (isObject(value) ? value : {});
const asObjects = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
const asText = (value: unknown): string | null =>
	typeof value === "string" ? value : typeof value === "number" ? String(value) : null;

const STATUSES = ["sent", "delivered", "read", "failed"] as const;
// A heart on a message is not a question, so it gets no automatic answer.
const NOT_A_REPLY = new Set(["reaction", "system", "unsupported"]);

function statusEvent(item: Json): WebhookEvent | null {
	const status = STATUSES.find((known) => known === item.status);
	if (!status || typeof item.id !== "string") return null;
	const code = asObjects(item.errors)[0]?.code;
	return { kind: "status", wamid: item.id, status, ...(typeof code === "number" ? { errorCode: code } : {}) };
}

function messageEvent(item: Json): WebhookEvent | null {
	const { from, type } = item;
	if (typeof from !== "string" || typeof type !== "string" || NOT_A_REPLY.has(type)) return null;
	if (type === "button") return { kind: "button", from, payload: asText(asObject(item.button).payload) ?? "" };
	const pressed = asObject(asObject(item.interactive).button_reply).id;
	if (type === "interactive" && typeof pressed === "string") return { kind: "button", from, payload: pressed };
	return { kind: "text", from, body: type === "text" ? (asText(asObject(item.text).body) ?? "") : "" };
}

function changeEvents(field: unknown, value: Json): (WebhookEvent | null)[] {
	switch (field) {
		case "messages":
			return [...asObjects(value.statuses).map(statusEvent), ...asObjects(value.messages).map(messageEvent)];
		case "message_template_status_update": {
			const metaId = asText(value.message_template_id);
			const event = asText(value.event);
			const reason = asText(value.reason);
			return metaId && event ? [{ kind: "template", metaId, event, reason: reason === "NONE" ? null : reason }] : [];
		}
		case "template_category_update": {
			const metaId = asText(value.message_template_id);
			const category = asText(value.new_category);
			return metaId && category ? [{ kind: "category", metaId, category: toTemplateCategory(category) }] : [];
		}
		case "account_update": {
			const event = asText(value.event);
			return event ? [{ kind: "account", event }] : [];
		}
		default:
			// Her own chats, when her number is connected (smb_message_echoes,
			// history, smb_app_state_sync), are dropped here, unread.
			return [];
	}
}

/** The events we use from one webhook. Never throws: whatever it doesn't know, it skips. */
export function parseWebhook(payload: unknown): WebhookEvent[] {
	return asObjects(asObject(payload).entry)
		.flatMap((entry) => asObjects(entry.changes))
		.flatMap((change) => changeEvents(change.field, asObject(change.value)))
		.filter((event) => event !== null);
}
