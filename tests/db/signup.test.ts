import { completeSignupAction, getWhatsappSettingsAction } from "@/lib/actions/whatsapp/connection";
import { deleteConnection, loadConnection, saveConnection } from "@/lib/whatsapp/connection";
import { handleWebhookEvents } from "@/lib/whatsapp/events";

import { it } from "vitest";

import { check, reset } from "./kit";

let asked: string[] = [];
let answers: Record<string, unknown> = {};
const usual = {
	"oauth/access_token": { access_token: "business" },
	"4455667788/phone_numbers": { data: [{ id: "77", display_phone_number: "+212 6 00", verified_name: "Jnanin Yoga", is_on_biz_app: true }] },
};
globalThis.fetch = (async (address, init) => {
	const path = new URL(String(address)).pathname.replace(/^\/v[\d.]+\//, "");
	const what = init?.body ? `${path} ${JSON.parse(String(init.body)).sync_type ?? ""}`.trim() : path;
	asked.push(what);
	const answer = { ...usual, ...answers }[what] ?? { success: true };
	return Response.json(answer);
}) as typeof fetch;
const connect = (over: Record<string, unknown> = {}, input = { code: "c", wabaId: "4455667788" }) => { asked = []; answers = over; return completeSignupAction(input); };
const refuse = (code: number) => ({ error: { code, message: "no" } });

it("connecting her own number", async () => {
	await reset();
	delete process.env.WHATSAPP_CONFIG_ID;
	let s = (await getWhatsappSettingsAction()).data;
	check("no configuration: no button", s?.connected === false && s.signup === null, s);
	process.env.WHATSAPP_CONFIG_ID = "cfg";
	s = (await getWhatsappSettingsAction()).data;
	check("configured: what the window needs, and nothing secret", JSON.stringify(s) === JSON.stringify({ connected: false, signup: { appId: "app", configId: "cfg", version: "v27.0" } }), s);

	check("an account that isn't an id never reaches an address", !!(await connect({}, { code: "c", wabaId: "../me" })).error && asked.length === 0, asked);
	const failures: [string, Record<string, unknown>][] = [
		["the code is refused", { "oauth/access_token": refuse(100) }],
		["no number on the app", { "4455667788/phone_numbers": { data: [] } }],
		["not allowed to receive events", { "4455667788/subscribed_apps": refuse(200) }],
		["the sync isn't answered", { "77/smb_app_data smb_app_state_sync": refuse(2) }],
	];
	for (const [name, over] of failures) {
		const r = await connect(over);
		check(`${name}: said so, nothing saved`, !!r.error && !r.success && (await loadConnection()) === null, r);
	}

	const ok = await connect();
	check("connected", ok.success === true, ok);
	check("in Meta's order", asked.join(" | ") === "oauth/access_token | 4455667788/phone_numbers | 4455667788/subscribed_apps | 77/smb_app_data smb_app_state_sync | 77/smb_app_data history", asked);
	const c = await loadConnection();
	check("her own number, with its token", c?.mode === "own_number" && c.token === "business" && c.phoneNumberId === "77" && c.wabaId === "4455667788" && c.displayName === "Jnanin Yoga" && c.replyPhone === null, { ...c, token: undefined });

	await handleWebhookEvents([{ kind: "account", event: "ACCOUNT_OFFBOARDED" }]);
	check("a new phone: Meta let go of the number", (await loadConnection())?.brokenAt != null);
	await handleWebhookEvents([{ kind: "account", event: "ACCOUNT_RECONNECTED" }]);
	check("and took it back by itself", (await loadConnection())?.brokenAt === null);

	await handleWebhookEvents([{ kind: "account", event: "PARTNER_REMOVED" }]);
	answers = { "77": refuse(190) };
	s = (await getWhatsappSettingsAction()).data;
	check("lapsed: offers to connect again", s?.connected === true && s.lapsed && s.signup?.configId === "cfg", s);
	const again = await connect({ "77/smb_app_data smb_app_state_sync": refuse(100), "77/smb_app_data history": refuse(100) });
	check("connecting again: the sync that ran before doesn't stop it", again.success === true && (await loadConnection())?.brokenAt === null, again);
	const kept = await connect({ "oauth/access_token": refuse(100) });
	check("a failed try leaves the working connection alone", !!kept.error && (await loadConnection())?.token === "business");

	await saveConnection({ mode: "second_number", wabaId: "1", phoneNumberId: "77", displayPhone: "", displayName: "", token: "t", replyPhone: "+212600000000" }, null);
	s = (await getWhatsappSettingsAction()).data;
	check("the announcements number is the developer's to connect", s?.connected === true && s.signup === null, s);
	await deleteConnection();
});
