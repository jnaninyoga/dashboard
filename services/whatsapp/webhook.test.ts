import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { parseWebhook, verifySignature } from "./webhook";

const SECRET = "app-secret";
const sign = (body: string) => `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;

describe("verifySignature", () => {
	const body = '{"object":"whatsapp_business_account","text":"é"}';
	it("accepts Meta's signature", () => expect(verifySignature(body, sign(body), SECRET)).toBe(true));
	it("refuses a changed body", () => expect(verifySignature(`${body} `, sign(body), SECRET)).toBe(false));
	it("refuses another secret", () => expect(verifySignature(body, sign(body), "other")).toBe(false));
	it("refuses everything when no secret is set", () => {
		const unsigned = `sha256=${createHmac("sha256", "").update(body).digest("hex")}`;
		expect(verifySignature(body, unsigned, "")).toBe(false);
	});
	it.each([null, "", "sha256=", "sha256=abc", "sha1=abc", `sha256=${"é".repeat(64)}`])("refuses the header %j", (header) =>
		expect(verifySignature(body, header, SECRET)).toBe(false),
	);
});

const change = (field: string, value: unknown) => ({
	object: "whatsapp_business_account",
	entry: [{ id: "waba", changes: [{ field, value }] }],
});

describe("parseWebhook", () => {
	it("a delivered status, as Meta sends it", () =>
		expect(
			parseWebhook(
				change("messages", {
					messaging_product: "whatsapp",
					metadata: { phone_number_id: "1" },
					contacts: [{ wa_id: "212600000001" }],
					statuses: [
						{
							id: "wamid.1",
							status: "delivered",
							timestamp: "1797847672",
							recipient_id: "212600000001",
							pricing: { billable: true, pricing_model: "PMP", category: "marketing", type: "regular" },
						},
					],
				}),
			),
		).toEqual([{ kind: "status", wamid: "wamid.1", status: "delivered" }]));

	it("a failure, with Meta's code", () =>
		expect(
			parseWebhook(change("messages", { statuses: [{ id: "wamid.1", status: "failed", errors: [{ code: 131049 }] }] })),
		).toEqual([{ kind: "status", wamid: "wamid.1", status: "failed", errorCode: 131049 }]));

	it("skips a status it doesn't know", () =>
		expect(parseWebhook(change("messages", { statuses: [{ id: "wamid.1", status: "deleted" }] }))).toEqual([]));

	it("the Stop button", () =>
		expect(
			parseWebhook(
				change("messages", {
					messages: [
						{
							from: "212600000001",
							id: "wamid.2",
							type: "button",
							button: { payload: "STOP", text: "Stop" },
							context: { from: "15550000000", id: "wamid.1" },
						},
					],
				}),
			),
		).toEqual([{ kind: "button", from: "212600000001", payload: "STOP", replyTo: "wamid.1" }]));

	it("keeps a tap without a phone number when it answers one of our messages", () => {
		const tap = { type: "button", button: { payload: "STOP", text: "Stop" } };
		expect(parseWebhook(change("messages", { messages: [{ ...tap, context: { id: "wamid.1" } }] }))).toEqual([
			{ kind: "button", from: null, payload: "STOP", replyTo: "wamid.1" },
		]);
		expect(parseWebhook(change("messages", { messages: [tap] }))).toEqual([]);
	});

	it("an interactive reply counts as a button", () =>
		expect(
			parseWebhook(
				change("messages", {
					messages: [
						{ from: "212600000001", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "STOP", title: "Stop" } } },
					],
				}),
			),
		).toEqual([{ kind: "button", from: "212600000001", payload: "STOP" }]));

	it("a typed reply", () =>
		expect(
			parseWebhook(change("messages", { messages: [{ from: "212600000001", type: "text", text: { body: "stop" } }] })),
		).toEqual([{ kind: "text", from: "212600000001", body: "stop" }]));

	it("a photo or a voice note is a reply without words", () =>
		expect(
			parseWebhook(
				change("messages", {
					messages: [
						{ from: "212600000001", type: "image", image: { id: "1" } },
						{ from: "212600000001", type: "audio", audio: { id: "2" } },
						{ from: "212600000001", type: "reaction", reaction: { emoji: "❤️" } },
					],
				}),
			),
		).toEqual([
			{ kind: "text", from: "212600000001", body: "" },
			{ kind: "text", from: "212600000001", body: "" },
		]));

	it("Meta's verdict on a wording", () =>
		expect(
			parseWebhook(
				change("message_template_status_update", { event: "REJECTED", message_template_id: 99, reason: "INVALID_FORMAT" }),
			),
		).toEqual([{ kind: "template", metaId: "99", event: "REJECTED", reason: "INVALID_FORMAT" }]));

	it("an approval carries no reason", () =>
		expect(
			parseWebhook(change("message_template_status_update", { event: "APPROVED", message_template_id: "99", reason: "NONE" })),
		).toEqual([{ kind: "template", metaId: "99", event: "APPROVED", reason: null }]));

	it("a new category", () =>
		expect(
			parseWebhook(change("template_category_update", { message_template_id: 99, new_category: "UTILITY" })),
		).toEqual([{ kind: "category", metaId: "99", category: "utility" }]));

	it("an account change", () =>
		expect(parseWebhook(change("account_update", { event: "PARTNER_REMOVED" }))).toEqual([
			{ kind: "account", event: "PARTNER_REMOVED" },
		]));

	it.each(["smb_message_echoes", "history", "smb_app_state_sync"])("drops her own chats (%s) unread", (field) =>
		expect(
			parseWebhook(change(field, { messages: [{ from: "212600000001", type: "text", text: { body: "stop" } }] })),
		).toEqual([]),
	);

	it.each(["garbage", null, undefined, 3, {}, { entry: "x" }, { entry: [null, { changes: [null, { field: "messages" }] }] }])(
		"never throws on %j",
		(payload) => expect(parseWebhook(payload)).toEqual([]),
	);

	it("one odd item doesn't lose the others", () =>
		expect(
			parseWebhook(change("messages", { statuses: [null, { id: 3 }, { id: "wamid.1", status: "read" }], messages: [null, {}] })),
		).toEqual([{ kind: "status", wamid: "wamid.1", status: "read" }]));
});
