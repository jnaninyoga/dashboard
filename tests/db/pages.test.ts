import { randomUUID } from "node:crypto";

import { markAgreedAction } from "@/lib/actions/whatsapp/consent";
import { getComposerAction, getSendAction, getSendsAction, previewAudienceAction, sendWhatsappAction } from "@/lib/actions/whatsapp/messages";
import { saveConnection } from "@/lib/whatsapp/connection";
import { db } from "@/services/database";
import { clients, whatsappMessages, whatsappPhones, whatsappSends } from "@/services/database/schema";

import { eq } from "drizzle-orm";
import { it } from "vitest";

import { check, reset } from "./kit";
import { settled } from "./stubs/next-server";

let slow = false;
globalThis.fetch = async (address, init) => {
	const path = new URL(String(address)).pathname;
	if (slow) await new Promise((r, no) => { setTimeout(r, 6000); init?.signal?.addEventListener("abort", () => no(init.signal!.reason)); });
	if (path.endsWith("/messages")) return Response.json({ messages: [{ id: `w${Math.random()}` }] });
	if (path.endsWith("/message_templates") && init?.method === "POST") return Response.json({ id: `m${Math.random()}`, status: "APPROVED", category: "MARKETING" });
	if (path.endsWith("/p")) return Response.json({ display_phone_number: "+212 6", verified_name: "Studio", messaging_limit_tier: "TIER_250" });
	return Response.json({ status: "APPROVED", category: "MARKETING" });
};

it("what the form and the pages start from", async () => {
	await reset();
	const add = async (fullName: string, phone: string) => (await db.insert(clients).values({ fullName, phone, birthDate: "1990-01-01", gender: "female" }).returning())[0].id;
	const [amina, yasmine, salma, nora, odd] = [await add("Amina", "0600000001"), await add("Yasmine", "+212600000001"), await add("Salma", "+212600000002"), await add("Nora", "+212600000003"), await add("Odd", "12")];
	await saveConnection({ mode: "own_number", wabaId: "w", phoneNumberId: "p", displayPhone: "+212 6", displayName: "Studio", token: "t", replyPhone: null }, null);

	await db.insert(whatsappPhones).values({ phoneKey: "212600000003", stopAt: new Date() });
	const marked = await markAgreedAction([amina, yasmine, salma, nora, odd], "whatsapp");
	const phones = await db.select().from(whatsappPhones);
	check("several at once, one per phone", marked.data?.phones === 2 && phones.filter((p) => p.okAt && p.okHow === "whatsapp").length === 2, { marked, phones });
	check("someone who asked to stop isn't marked in bulk", phones.find((p) => p.phoneKey === "212600000003")?.okAt === null);
	check("marking needs a how and people", !!(await markAgreedAction([amina], "nope" as never)).error && !!(await markAgreedAction([], "form")).error);

	const blank = await getComposerAction();
	check("a blank message", blank.data?.start.text === "" && blank.data.start.clients.length === 0 && blank.data.start.language === "fr", blank);
	const to = await getComposerAction({ to: salma });
	check("written to one client", to.data?.start.clients.map((c) => c.fullName).join() === "Salma", to);
	check("an odd address opens a blank one", (await getComposerAction({ to: "nope", from: "nope" })).data?.start.text === "");

	const id = randomUUID();
	await sendWhatsappAction({ id, text: "Hello {{first_name}}, see you soon.", language: "en", clientIds: [amina, yasmine, salma] });
	await settled();
	const from = await getComposerAction({ from: id });
	check("written again from an earlier one", from.data?.start.text === "Hello {{first_name}}, see you soon." && from.data.start.language === "en" && from.data.start.clients.length === 3, from);
	const again = await previewAudienceAction({ clientIds: [salma, nora], text: "x" });
	check("who was already written to today", again.data?.writtenToday.join() === "212600000002", again);

	const page = (await getSendAction(id)).data!;
	check("the page's times are studio time in words", /^Today \d+:\d\d$/.test(page.written) && page.rows.every((r) => /^Today/.test(r.at)) && page.language === "en" && page.mode === "own_number", page);
	check("the list's too", /^Today/.test((await getSendsAction()).data![0].written));
	check("a finished one isn't stalled", page.stalled === false);
	await db.update(whatsappSends).set({ status: "sending", sentAt: null }).where(eq(whatsappSends.id, id));
	await db.update(whatsappMessages).set({ status: "queued" }).where(eq(whatsappMessages.sendId, id));
	check("one that's going isn't stalled", (await getSendAction(id)).data!.stalled === false);
	await db.update(whatsappMessages).set({ updatedAt: new Date(Date.now() - 6 * 60_000) }).where(eq(whatsappMessages.sendId, id));
	check("one that stood still for five minutes is", (await getSendAction(id)).data!.stalled === true);

	slow = true;
	const before = Date.now();
	const late = await getComposerAction();
	check("the form doesn't wait for a slow Meta", Date.now() - before < 4500 && late.data?.limitPerDay === null && late.data.connection?.lapsed === false, Date.now() - before);
});
