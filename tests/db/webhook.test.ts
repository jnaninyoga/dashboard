import { phoneKey } from "@/lib/domain/requests/phone";
import { loadConnection,saveConnection } from "@/lib/whatsapp/connection";
import { handleWebhookEvents } from "@/lib/whatsapp/events";
import { db } from "@/services/database";
import { whatsappMessages, whatsappPhones, whatsappSends, whatsappTemplates } from "@/services/database/schema";

import { eq } from "drizzle-orm";
import { it } from "vitest";

import { check, reset } from "./kit";

const wait = 30;
const calls: { to: string; body: string }[] = [];
let answer: () => Response = () => Response.json({ messages: [{ id: `wamid.auto${calls.length}` }] });
const fake: typeof fetch = async (_, init) => {
	const b = JSON.parse(String(init?.body));
	calls.push({ to: b.to, body: b.text?.body });
	return answer();
};
const on = (events: Parameters<typeof handleWebhookEvents>[0], now?: Date) => handleWebhookEvents(events, { fetch: fake, now, wait });
const status = async (wamid: string) => (await db.select().from(whatsappMessages).where(eq(whatsappMessages.wamid, wamid)))[0];
const phone = async (key: string) => (await db.select().from(whatsappPhones).where(eq(whatsappPhones.phoneKey, key)))[0];

it("what Meta reports is applied once, whatever the order", async () => {
	await reset();
	const [template] = await db.insert(whatsappTemplates).values({ body: "x", language: "en", fingerprint: "f", metaName: "jy_f", status: "approved" }).returning();
	const [send] = await db.insert(whatsappSends).values({ templateId: template.id, text: "x", status: "sent" }).returning();
	const row = (n: number, wamid: string | null, state: "sent" | "sending" = "sent") => ({ sendId: send.id, phoneKey: `21260000000${n}`, phone: `+21260000000${n}`, clientIds: [], fields: {}, wamid, status: state });
	await db.insert(whatsappMessages).values([row(1, "w1"), row(2, "w2"), row(3, "w3"), row(4, null, "sending")]);

	await on([{ kind: "status", wamid: "w1", status: "delivered" }, { kind: "status", wamid: "w1", status: "sent" }]);
	check("delivered then sent stays delivered", (await status("w1")).status === "delivered");
	await on([{ kind: "status", wamid: "w1", status: "read" }]);
	await Promise.all([on([{ kind: "status", wamid: "w1", status: "read" }]), on([{ kind: "status", wamid: "w1", status: "delivered" }])]);
	check("read twice, and a late delivered, stays read", (await status("w1")).status === "read");
	await on([{ kind: "status", wamid: "unknown", status: "read" }]);
	check("an unknown wamid changes nothing", (await db.select().from(whatsappMessages)).length === 4);

	const early = on([{ kind: "status", wamid: "w4", status: "delivered" }]);
	await db.update(whatsappMessages).set({ wamid: "w4", status: "sent" }).where(eq(whatsappMessages.phoneKey, "212600000004"));
	await early;
	check("a status that beat our own save is applied", (await status("w4")).status === "delivered", await status("w4"));

	await on([{ kind: "status", wamid: "w2", status: "failed", errorCode: 131049 }]);
	const held = await status("w2");
	check("held back, with the code and her words", held.status === "held_back" && held.errorCode === 131049 && !!held.error?.includes("Not charged"), held);
	await on([{ kind: "status", wamid: "w3", status: "failed", errorCode: 131050 }]);
	check("turned marketing off: failed, and the phone is stopped", (await status("w3")).status === "failed" && !!(await phone("212600000003"))?.stopAt);

	await on([{ kind: "button", from: "+212600000005", payload: "STOP" }]);
	check("Stop lands on the key 06… also has", !!(await phone(phoneKey("06 00 00 00 05")!))?.stopAt);
	await on([{ kind: "button", from: "5511900000000", payload: "STOP", replyTo: "w1" }]);
	check("Stop from another way of writing the number stops the phone we wrote to", !!(await phone("212600000001"))?.stopAt);
	await on([{ kind: "button", from: null, payload: "STOP", replyTo: "w2" }]);
	check("and so does one that came without a number", !!(await phone("212600000002"))?.stopAt);
	await on([{ kind: "button", from: null, payload: "STOP", replyTo: "not ours" }]);
	await on([{ kind: "button", from: "212600000006", payload: "OTHER" }]);
	check("another button isn't Stop", !(await phone("212600000006")));

	await on([{ kind: "text", from: "212600000007", body: "Bonjour ?" }]);
	check("not connected: no automatic answer", calls.length === 0);
	const conn = { mode: "own_number" as const, wabaId: "w", phoneNumberId: "p", displayPhone: "", displayName: "", token: "t", replyPhone: null };
	await saveConnection(conn, null);
	await on([{ kind: "text", from: "212600000007", body: "Bonjour ?" }, { kind: "text", from: "212600000008", body: " Arrêter " }]);
	check("her own number never answers for her", calls.length === 0);
	check("a typed stop counts on her own number too", !!(await phone("212600000008"))?.stopAt);

	await saveConnection({ ...conn, mode: "second_number", replyPhone: "+212600000099" }, null);
	const t0 = new Date("2026-06-15T10:00:00Z");
	const ask = { kind: "text" as const, from: "212600000001", body: "Bonjour ?" };
	await Promise.all([on([ask], t0), on([ask], t0)]);
	await on([ask], new Date("2026-06-15T10:40:00Z"));
	check("three questions in an hour, one answer", calls.length === 1, calls);
	check("in the language of their last message, to her usual number", !!calls[0]?.body.startsWith("This number only sends") && calls[0].body.endsWith("https://wa.me/212600000099"), calls[0]);
	await on([ask], new Date("2026-06-16T10:41:00Z"));
	check("one more the next day", calls.length === 2);
	await on([{ kind: "text", from: "212600000009", body: "" }], t0);
	check("a voice note is answered too, in French by default", !!calls[2]?.body.startsWith("Ce numéro envoie"), calls[2]);
	const n = calls.length;
	await on([{ kind: "text", from: "212600000010", body: "STOP" }], t0);
	check("stop gets no answer", calls.length === n);
	check("nothing they wrote is kept", !JSON.stringify([await db.select().from(whatsappPhones), await db.select().from(whatsappMessages)]).includes("Bonjour"));

	answer = () => Response.json({ error: { code: 190, message: "expired" } }, { status: 401 });
	await on([{ kind: "text", from: "212600000011", body: "allo" }], t0);
	check("a refused token marks the connection lapsed", !!(await loadConnection())?.brokenAt);
	await saveConnection({ ...conn, replyPhone: null }, null);
	await on([{ kind: "account", event: "ACCOUNT_REVIEW_UPDATE" }]);
	check("another account event changes nothing", (await loadConnection())?.brokenAt === null);
	await on([{ kind: "account", event: "PARTNER_REMOVED" }]);
	check("disconnected in her app: lapsed", !!(await loadConnection())?.brokenAt);
});
