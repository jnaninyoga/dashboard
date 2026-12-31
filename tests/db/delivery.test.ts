import { fromStudioTime, studioDateString } from "@/lib/utils/time";
import { loadConnection, saveConnection } from "@/lib/whatsapp/connection";
import { handleWebhookEvents } from "@/lib/whatsapp/events";
import { deliverSend, refuseTemplate, releaseTemplate, resumeSend, stopSend, sweepSends } from "@/lib/whatsapp/send";
import { db } from "@/services/database";
import { whatsappMessages, whatsappPhones, whatsappSends, whatsappTemplates } from "@/services/database/schema";

import { and, eq, sql } from "drizzle-orm";
import { it } from "vitest";

import { check, reset } from "./kit";
import { settled } from "./stubs/next-server";
import { pushed } from "./stubs/push";

const conn = { mode: "own_number" as const, wabaId: "w", phoneNumberId: "p", displayPhone: "", displayName: "", token: "t", replyPhone: null };
let calls: { to: string; fields: string; at: number }[] = [];
let answer: (n: number, to: string) => Response | Promise<Response> = (_n, to) => Response.json({ messages: [{ id: `w${to}-${Math.random()}` }] });
let metaTemplate: unknown = { status: "PENDING", category: "MARKETING" };
const ok = answer;
const err = (code: number) => Response.json({ error: { code, message: `no ${code}` } }, { status: 400 });
const fake: typeof fetch = async (_, init) => {
	if (init?.method !== "POST") return Response.json(metaTemplate);
	const b = JSON.parse(String(init.body));
	const n = calls.push({ at: Date.now(), to: b.to, fields: JSON.stringify(b.template.components[0].parameters.map((p: { text: string }) => p.text)) });
	await new Promise((r) => setTimeout(r, 5));
	return answer(n, b.to);
};
globalThis.fetch = fake; // whatever runs in after() uses the default one
const no = (i: number) => String(i).padStart(2, "0");

async function make(count: number, more: Partial<typeof whatsappSends.$inferInsert> = {}, agree = true) {
	const [t] = await db.insert(whatsappTemplates).values({ body: "x {{first_name}} y", language: "fr", fingerprint: `f${Math.random()}`, metaName: `jy_${Math.random()}`, metaId: `m${Math.random()}`, status: "approved" }).returning();
	const [s] = await db.insert(whatsappSends).values({ templateId: t.id, text: t.body, status: "sending", ...more }).returning();
	await db.insert(whatsappMessages).values(Array.from({ length: count }, (_, i) => ({ sendId: s.id, phoneKey: `2126000000${no(i)}`, phone: `+2126000000${no(i)}`, clientIds: [], fields: { first_name: `N${i}`, last_visit: "3 juin" } })));
	if (agree) await db.insert(whatsappPhones).values(Array.from({ length: count }, (_, i) => ({ phoneKey: `2126000000${no(i)}`, okAt: new Date("2026-06-01"), okHow: "in_person" as const }))).onConflictDoNothing();
	calls = [];
	answer = ok;
	return { t, s };
}
const statuses = async (sendId: string) =>
	Object.fromEntries((await db.execute<{ status: string; n: number }>(sql`select status, count(*)::int n from whatsapp_messages where send_id = ${sendId} group by 1`)).map((r) => [r.status, r.n]));
const send = async (id: string) => (await db.select().from(whatsappSends).where(eq(whatsappSends.id, id)))[0];

it("each phone is written to once, whatever happens", async () => {
	await reset();
	await saveConnection(conn, null);
	await Promise.all(Array.from({ length: 6 }, () => db.execute(sql`select 1`)));

	const a = await make(25);
	const both = await Promise.all([deliverSend(a.s.id), deliverSend(a.s.id)]);
	check("two at once: 25 phones, 25 messages, none twice", calls.length === 25 && new Set(calls.map((c) => c.to)).size === 25, calls.length);
	check("each with its own fields", calls.every((c) => c.fields === JSON.stringify([`N${Number(c.to.slice(-2))}`])));
	check("all sent, and the send is done", (await statuses(a.s.id)).sent === 25 && (await send(a.s.id)).status === "sent" && !!(await send(a.s.id)).sentAt, both);

	const b = await make(25);
	answer = (n, to) => (n >= 5 ? err(190) : ok(n, to));
	const lapsed = await deliverSend(b.s.id);
	const st = await statuses(b.s.id);
	check("token refused on the 5th: it stops and keeps the rest", lapsed.stopped === "lapsed" && st.sent === 4 && st.queued === 21 && calls.length === 10, { lapsed, st, n: calls.length });
	check("she's told on the send, and the connection is lapsed", (await send(b.s.id)).status === "sending" && !!(await send(b.s.id)).refusedReason && !!(await loadConnection())?.brokenAt);
	calls = [];
	check("nothing is tried while it's lapsed", (await deliverSend(b.s.id)).stopped === "lapsed" && calls.length === 0);
	await saveConnection(conn, null);
	answer = ok;
	await deliverSend(b.s.id);
	check("reconnected: the rest goes, and the warning clears", calls.length === 21 && (await send(b.s.id)).status === "sent" && (await send(b.s.id)).refusedReason === null, await send(b.s.id));

	const c = await make(3);
	answer = (n, to) => (n === 1 ? err(130429) : ok(n, to));
	const slow = await deliverSend(c.s.id, { batch: 1 });
	check("too fast for Meta: it waits, nothing is lost", slow.stopped === "limit" && (await statuses(c.s.id)).queued === 3 && !!(await send(c.s.id)).refusedReason, slow);

	answer = ok;
	await deliverSend(c.s.id);
	check("resumed later: all three go, once each", calls.length === 4 && (await statuses(c.s.id)).sent === 3 && (await send(c.s.id)).refusedReason === null, calls.length);

	const d = await make(4);
	answer = (_n, to) => (to.endsWith("00") ? err(131026) : to.endsWith("01") ? Promise.reject(new Error("timeout")) : to.endsWith("02") ? err(131000) : ok(1, to));
	await deliverSend(d.s.id);
	const row = async (sendId: string, i: number) => (await db.select().from(whatsappMessages).where(and(eq(whatsappMessages.sendId, sendId), eq(whatsappMessages.phoneKey, `2126000000${no(i)}`))))[0];
	check("not on WhatsApp: says so", (await row(d.s.id, 0)).error === "This number isn't on WhatsApp, or can't receive it." && (await row(d.s.id, 0)).errorCode === 131026);
	check("no answer: she checks, it's never sent again", (await row(d.s.id, 1)).status === "failed" && !!(await row(d.s.id, 1)).error?.startsWith("Not confirmed"), await row(d.s.id, 1));
	check("Meta answered with an error: not sent, plainly", (await row(d.s.id, 2)).status === "failed" && !(await row(d.s.id, 2)).error?.startsWith("Not confirmed"));
	check("one bad phone doesn't stop the others", (await row(d.s.id, 3)).status === "sent" && (await send(d.s.id)).status === "sent");

	const e = await make(3);
	await db.update(whatsappPhones).set({ stopAt: new Date() }).where(eq(whatsappPhones.phoneKey, "212600000001"));
	await db.delete(whatsappPhones).where(eq(whatsappPhones.phoneKey, "212600000002"));
	await deliverSend(e.s.id);
	check("stopped or taken back while it waited: not written to", calls.length === 1 && (await row(e.s.id, 1)).status === "failed" && (await row(e.s.id, 2)).status === "failed", calls);
	await db.delete(whatsappPhones);

	const old = await make(2);
	await db.update(whatsappMessages).set({ status: "sending", updatedAt: new Date(Date.now() - 11 * 60_000) }).where(and(eq(whatsappMessages.sendId, old.s.id), eq(whatsappMessages.phoneKey, "212600000000")));
	const swept = await sweepSends();
	check("a message left halfway is never sent again", !calls.some((x) => x.to === "212600000000") && (await row(old.s.id, 0)).status === "failed" && swept.unconfirmed === 1, swept);
	check("the rest of an interrupted send goes", (await row(old.s.id, 1)).status === "sent" && (await send(old.s.id)).status === "sent" && swept.resumed >= 1, swept);

	const f = await make(2, { status: "waiting_approval" });
	await db.update(whatsappTemplates).set({ status: "pending" }).where(eq(whatsappTemplates.id, f.t.id));
	check("waiting for approval: nothing goes", (await deliverSend(f.s.id)).sent === 0 && calls.length === 0);
	await handleWebhookEvents([{ kind: "template", metaId: f.t.metaId!, event: "APPROVED", reason: null }]);
	await settled();
	check("approved: it goes", calls.length === 2 && (await send(f.s.id)).status === "sent", calls.length);
	await handleWebhookEvents([{ kind: "template", metaId: f.t.metaId!, event: "APPROVED", reason: null }]);
	await settled();
	check("approved twice: sent once", calls.length === 2);
	await handleWebhookEvents([{ kind: "category", metaId: f.t.metaId!, category: "utility" }, { kind: "template", metaId: f.t.metaId!, event: "PAUSED", reason: null }]);
	const [ft] = await db.select().from(whatsappTemplates).where(eq(whatsappTemplates.id, f.t.id));
	check("class and pause are stored", ft.category === "utility" && ft.status === "paused", ft);
	await handleWebhookEvents([{ kind: "template", metaId: f.t.metaId!, event: "FLAGGED", reason: null }]);
	check("an event we don't use changes nothing", (await db.select().from(whatsappTemplates).where(eq(whatsappTemplates.id, f.t.id)))[0].status === "paused");

	const g = await make(1, { status: "waiting_approval" });
	await handleWebhookEvents([{ kind: "template", metaId: g.t.metaId!, event: "REJECTED", reason: "INVALID_FORMAT" }]);
	await settled();
	check("refused: she's told why, nothing goes", (await send(g.s.id)).status === "refused" && !!(await send(g.s.id)).refusedReason?.includes("format") && calls.length === 0, await send(g.s.id));
	const h = await make(1, { status: "cancelled" });
	await releaseTemplate(h.t.id);
	await refuseTemplate(h.t.id, null);
	check("a cancelled send stays cancelled", (await send(h.s.id)).status === "cancelled" && calls.length === 0);

	const i = await make(1, { status: "waiting_approval" });
	await db.update(whatsappTemplates).set({ status: "pending", createdAt: new Date(Date.now() - 6 * 60_000) }).where(eq(whatsappTemplates.id, i.t.id));
	metaTemplate = { status: "APPROVED", category: "MARKETING" };
	const looked = await sweepSends();
	await settled();
	check("a verdict whose webhook got lost is found", looked.checked === 1 && (await send(i.s.id)).status === "sent" && calls.length === 1, looked);

	await make(1);
	await db.execute(sql`delete from whatsapp_connection`);
	calls = [];
	check("not connected: nothing goes, nothing breaks", (await sweepSends()).resumed === 0 && calls.length === 0);
});

const HOUR = 60 * 60_000;
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * HOUR);
const noon = () => fromStudioTime(studioDateString(), "12:00");
const told = (id: string) => pushed.filter((push) => push.tag === `wa-${id}`).map((push) => push.body);

it("nothing goes out by itself days after she wrote it", async () => {
	await reset();
	await saveConnection(conn, null);

	const waited = await make(2, { status: "waiting_approval", createdAt: daysAgo(3) });
	await sweepSends(noon());
	check("approved after three days: it waits for her, who's told once", calls.length === 0 && (await send(waited.s.id)).status === "waiting_approval" && !!(await send(waited.s.id)).refusedReason && told(waited.s.id).length === 1, told(waited.s.id));
	await sweepSends(noon());
	check("not again every morning", calls.length === 0 && told(waited.s.id).length === 1);
	await handleWebhookEvents([{ kind: "template", metaId: waited.t.metaId!, event: "APPROVED", reason: null }], { now: noon() });
	await settled();
	check("nor when Meta's own word comes late", calls.length === 0 && (await send(waited.s.id)).status === "waiting_approval");
	await resumeSend(waited.s.id);
	check("she says so: it goes, and nothing says paused", calls.length === 2 && (await send(waited.s.id)).status === "sent" && (await send(waited.s.id)).refusedReason === null, await send(waited.s.id));

	const half = await make(3, { createdAt: daysAgo(3), refusedReason: "WhatsApp needs reconnecting, in Settings. The phones left are kept." });
	await sweepSends(noon());
	const kept = await send(half.s.id);
	check("stopped halfway three days ago: the rest is kept for her to decide", calls.length === 0 && kept.status === "sending" && !!kept.refusedReason?.includes("more than a day ago") && told(half.s.id).length === 1, kept);
	await resumeSend(half.s.id);
	check("resumed by her: it goes", calls.length === 3 && (await send(half.s.id)).status === "sent");

	const yesterday = await make(1, { createdAt: daysAgo(1) });
	await sweepSends(noon());
	check("stopped yesterday: the morning still finishes it", calls.length === 1 && (await send(yesterday.s.id)).status === "sent");
});

it("she's told when a message stops or waits", async () => {
	await reset();
	await saveConnection(conn, null);
	const slow = await make(2);
	answer = () => err(130429);
	await deliverSend(slow.s.id, { batch: 1 });
	await deliverSend(slow.s.id, { batch: 1 });
	check("paused: one notification, with why", told(slow.s.id).length === 1 && told(slow.s.id)[0].startsWith("Paused: WhatsApp asked to slow down"), told(slow.s.id));
	await resumeSend(slow.s.id);
	check("paused again after she resumed: told again", told(slow.s.id).length === 2, told(slow.s.id));
	await stopSend(slow.s.id);

	const evening = fromStudioTime("2026-06-15", "18:00");
	const night = await make(1, { status: "waiting_approval", createdAt: evening });
	await releaseTemplate(night.t.id, fromStudioTime("2026-06-15", "22:00"));
	await releaseTemplate(night.t.id, fromStudioTime("2026-06-15", "22:01"));
	check("approved at night: told once that it goes in the morning", calls.length === 0 && told(night.s.id).length === 1 && told(night.s.id)[0].includes("9:00"), told(night.s.id));
	await sweepSends(fromStudioTime("2026-06-16", "09:30"));
	check("and in the morning it goes", calls.length === 1 && (await send(night.s.id)).status === "sent" && (await send(night.s.id)).refusedReason === null);
});

it("outside production, a real client's phone stays in line", async () => {
	await reset();
	await saveConnection(conn, null);
	const real = await make(2);
	await db.update(whatsappMessages).set({ phoneKey: "212699999999" }).where(eq(whatsappMessages.phoneKey, "212600000001"));
	await db.insert(whatsappPhones).values({ phoneKey: "212699999999", okAt: new Date(), okHow: "in_person" });
	const stopped = await deliverSend(real.s.id);
	const left = await statuses(real.s.id);
	check("nothing is lost: the test phone got it, the other waits", stopped.stopped === "locked" && left.sent === 1 && left.queued === 1 && calls.length === 1, { stopped, left });
	check("and the send says it's paused", (await send(real.s.id)).status === "sending" && !!(await send(real.s.id)).refusedReason);
});

/** The most messages that left within any one second. */
const busiest = () => Math.max(...calls.map(({ at }) => calls.filter((call) => call.at >= at && call.at < at + 1000).length));

it("stays under what WhatsApp allows her own number", async () => {
	await reset();
	await saveConnection(conn, null);
	const { s } = await make(25);
	await deliverSend(s.id);
	check("25 phones: never more than 20 in a second", calls.length === 25 && busiest() <= 20, busiest());

	// Looking up who agreed takes 400 ms for the first ten: the next ones must not catch up.
	const late = await make(25);
	let locked = () => {};
	const ready = new Promise<void>((resolve) => (locked = resolve));
	const slow = db.transaction(async (tx) => {
		await tx.execute(sql`lock table whatsapp_phones in access exclusive mode`);
		locked();
		await tx.execute(sql`select pg_sleep(0.4)`);
	});
	await ready;
	await deliverSend(late.s.id);
	await slow;
	check("a slow database doesn't bunch them up", calls.length === 25 && busiest() <= 20, busiest());
});
