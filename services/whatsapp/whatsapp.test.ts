import { GraphError } from "@/services/meta/graph";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { maySendTo, readPhoneNumber, sendTemplate, sendText, subscribeApp } from "./messages";
import { createTemplate, findTemplate, readTemplate } from "./templates";

const creds = { wabaId: "waba", phoneNumberId: "phone", token: "tok" };

/** Answers every call with `body` and keeps what was asked. */
function fakeMeta(body: unknown) {
	const calls: { path: string; method?: string; body: unknown }[] = [];
	const fake: typeof fetch = async (address, init) => {
		calls.push({
			path: new URL(String(address)).pathname.replace(/^\/v[\d.]+/, ""),
			method: init?.method,
			body: init?.body ? JSON.parse(String(init.body)) : undefined,
		});
		return new Response(JSON.stringify(body));
	};
	return { fetch: fake, calls };
}

beforeEach(() => {
	vi.stubEnv("META_APP_SECRET", "sec");
	vi.stubEnv("VERCEL_ENV", undefined);
	vi.stubEnv("WHATSAPP_TEST_RECIPIENTS", "212600000001");
});
afterEach(() => vi.unstubAllEnvs());

describe("createTemplate", () => {
	it("submits the wording with named fields, the footer and the buttons", async () => {
		const meta = fakeMeta({ id: "99", status: "PENDING", category: "MARKETING" });
		const created = await createTemplate(
			creds,
			{
				name: "jy_abc",
				language: "fr",
				body: "Bonjour {{first_name}}, à bientôt.",
				examples: { first_name: "Fatima" },
				footer: "Pour ne plus recevoir ces messages, touchez Stop.",
				buttons: [
					{ type: "quick_reply", text: "Stop" },
					{ type: "url", text: "Écrire à Ouarda", url: "https://jnaninyoga.com/studio/" },
				],
			},
			{ fetch: meta.fetch },
		);
		expect(meta.calls).toEqual([
			{
				path: "/waba/message_templates",
				method: "POST",
				body: {
					name: "jy_abc",
					language: "fr",
					category: "MARKETING",
					parameter_format: "NAMED",
					components: [
						{
							type: "BODY",
							text: "Bonjour {{first_name}}, à bientôt.",
							example: { body_text_named_params: [{ param_name: "first_name", example: "Fatima" }] },
						},
						{ type: "FOOTER", text: "Pour ne plus recevoir ces messages, touchez Stop." },
						{
							type: "BUTTONS",
							buttons: [
								{ type: "QUICK_REPLY", text: "Stop" },
								{ type: "URL", text: "Écrire à Ouarda", url: "https://jnaninyoga.com/studio/" },
							],
						},
					],
				},
			},
		]);
		expect(created).toEqual({ id: "99", status: "pending", category: "marketing" });
	});

	it("puts the kind of attachment first, with the file Meta reviews as the example", async () => {
		const meta = fakeMeta({ id: "99" });
		const draft = { name: "jy_abc", language: "fr" as const, body: "Voici le planning.", examples: {}, footer: "f", buttons: [] };
		await createTemplate(creds, { ...draft, header: { kind: "document", handle: "4::aW" } }, { fetch: meta.fetch });
		expect(meta.calls[0].body).toMatchObject({
			components: [
				{ type: "HEADER", format: "DOCUMENT", example: { header_handle: ["4::aW"] } },
				{ type: "BODY" },
				{ type: "FOOTER" },
			],
		});
	});

	it("sends no example for a wording without fields", async () => {
		const meta = fakeMeta({ id: "99", status: "APPROVED", category: "UTILITY" });
		await createTemplate(
			creds,
			{ name: "jy_abc", language: "fr", body: "Le studio est fermé lundi.", examples: {}, footer: "f", buttons: [] },
			{ fetch: meta.fetch },
		);
		expect(meta.calls[0].body).toMatchObject({
			components: [{ type: "BODY", text: "Le studio est fermé lundi." }, { type: "FOOTER", text: "f" }],
		});
		expect(JSON.stringify(meta.calls[0].body)).not.toContain("example");
	});
});

describe("readTemplate", () => {
	it("reads the verdict", async () => {
		const meta = fakeMeta({ id: "99", status: "REJECTED", category: "MARKETING", rejected_reason: "INVALID_FORMAT" });
		expect(await readTemplate(creds, "99", { fetch: meta.fetch })).toEqual({
			status: "rejected",
			category: "marketing",
			rejectedReason: "INVALID_FORMAT",
		});
	});
	it("treats Meta's NONE as no reason, and an unknown status as still pending", async () => {
		const meta = fakeMeta({ status: "IN_APPEAL", category: "MARKETING", rejected_reason: "NONE" });
		expect(await readTemplate(creds, "99", { fetch: meta.fetch })).toMatchObject({ status: "pending", rejectedReason: null });
	});
});

describe("findTemplate", () => {
	const listed = { id: "7", name: "jy_abc", language: "fr", status: "APPROVED", category: "MARKETING" };

	it("finds a wording by its exact name and language", async () => {
		const meta = fakeMeta({ data: [{ ...listed, id: "6", name: "jy_abcd" }, { ...listed, id: "5", language: "en" }, listed] });
		expect(await findTemplate(creds, "jy_abc", "fr", { fetch: meta.fetch })).toEqual({
			id: "7",
			status: "approved",
			category: "marketing",
		});
		expect(meta.calls[0].path).toBe("/waba/message_templates");
	});
	it("returns null when Meta has none", async () => {
		expect(await findTemplate(creds, "jy_abc", "fr", { fetch: fakeMeta({ data: [] }).fetch })).toBeNull();
	});
});

describe("sendTemplate", () => {
	const message = {
		to: "212600000001",
		template: "jy_abc",
		language: "fr" as const,
		fields: { first_name: "Fatima" },
	};

	it("sends the fields and the Stop payload, and returns the wamid", async () => {
		const meta = fakeMeta({ messages: [{ id: "wamid.1", message_status: "accepted" }] });
		expect(await sendTemplate(creds, message, { fetch: meta.fetch })).toEqual({ wamid: "wamid.1" });
		expect(meta.calls).toEqual([
			{
				path: "/phone/messages",
				method: "POST",
				body: {
					messaging_product: "whatsapp",
					recipient_type: "individual",
					to: "212600000001",
					type: "template",
					template: {
						name: "jy_abc",
						language: { code: "fr" },
						components: [
							{ type: "body", parameters: [{ type: "text", parameter_name: "first_name", text: "Fatima" }] },
							{ type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: "STOP" }] },
						],
					},
				},
			},
		]);
	});

	it.each([
		["image", { image: { id: "m1" } }],
		["video", { video: { id: "m1" } }],
		// Only a PDF shows its name on the client's phone.
		["document", { document: { id: "m1", filename: "Planning.pdf" } }],
	] as const)("carries a %s above the text", async (kind, media) => {
		const meta = fakeMeta({ messages: [{ id: "wamid.1" }] });
		await sendTemplate(creds, { ...message, header: { kind, mediaId: "m1", name: "Planning.pdf" } }, { fetch: meta.fetch });
		const { template } = meta.calls[0].body as { template: { components: unknown[] } };
		expect(template.components[0]).toEqual({ type: "header", parameters: [{ type: kind, ...media }] });
		expect(template.components).toHaveLength(3);
	});

	it("leaves the body component out when the wording has no field", async () => {
		const meta = fakeMeta({ messages: [{ id: "wamid.1" }] });
		await sendTemplate(creds, { ...message, fields: {} }, { fetch: meta.fetch });
		expect(meta.calls[0].body).toMatchObject({ template: { components: [{ type: "button" }] } });
	});
});

describe("the sending lock", () => {
	it("outside production, only the test numbers get anything", async () => {
		const meta = fakeMeta({ messages: [{ id: "wamid.1" }] });
		await expect(sendText(creds, { to: "212600000002", body: "x" }, { fetch: meta.fetch })).rejects.toBeInstanceOf(GraphError);
		await expect(
			sendTemplate(creds, { to: "212600000002", template: "t", language: "fr", fields: {} }, { fetch: meta.fetch }),
		).rejects.toBeInstanceOf(GraphError);
		expect(meta.calls).toHaveLength(0);
		await expect(sendText(creds, { to: "212600000001", body: "x" }, { fetch: meta.fetch })).resolves.toEqual({ wamid: "wamid.1" });
	});
	it("a preview deploy is not production", () => {
		vi.stubEnv("VERCEL_ENV", "preview");
		expect(maySendTo("212600000002")).toBe(false);
	});
	it("an empty list lets nobody through", () => {
		vi.stubEnv("WHATSAPP_TEST_RECIPIENTS", "");
		expect(maySendTo("212600000001")).toBe(false);
		expect(maySendTo("")).toBe(false);
	});
	it("matches however the test number is written", () => {
		vi.stubEnv("WHATSAPP_TEST_RECIPIENTS", "+212 6 00 00 00 03, 0600000004");
		expect(maySendTo("212600000003")).toBe(true);
		expect(maySendTo("212600000004")).toBe(true);
	});
	it("in production everyone can", () => {
		vi.stubEnv("VERCEL_ENV", "production");
		vi.stubEnv("NODE_ENV", "production");
		expect(maySendTo("212600000002")).toBe(true);
	});
	it("a dev server holding production's settings is not production", () => {
		vi.stubEnv("VERCEL_ENV", "production");
		vi.stubEnv("NODE_ENV", "development");
		expect(maySendTo("212600000002")).toBe(false);
	});
});

describe("readPhoneNumber", () => {
	it.each([
		["TIER_250", 250],
		["TIER_1K", 1000],
		["TIER_10K", 10_000],
		["TIER_UNLIMITED", null],
		[undefined, null],
	])("%s → %s a day", async (tier, limit) => {
		const meta = fakeMeta({ display_phone_number: "+212 6 00 00 00 09", verified_name: "Jnanin Yoga", messaging_limit_tier: tier });
		expect(await readPhoneNumber(creds, { fetch: meta.fetch })).toEqual({
			displayPhone: "+212 6 00 00 00 09",
			displayName: "Jnanin Yoga",
			limitPerDay: limit,
		});
	});
});

describe("subscribeApp", () => {
	it("subscribes the app to the account, or no webhook ever arrives", async () => {
		const meta = fakeMeta({ success: true });
		await subscribeApp(creds, { fetch: meta.fetch });
		expect(meta.calls).toEqual([{ path: "/waba/subscribed_apps", method: "POST", body: undefined }]);
	});
});
