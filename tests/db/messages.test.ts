import { randomUUID } from "node:crypto";

import { getClientWhatsappAction } from "@/lib/actions/whatsapp/consent";
import { deleteClientListAction, getClientListsAction, saveClientListAction } from "@/lib/actions/whatsapp/lists";
import { cancelSendAction, getComposerAction, getPresetClientsAction, getSendAction, getSendsAction, previewAudienceAction, resumeSendAction, searchClientsAction, sendWhatsappAction } from "@/lib/actions/whatsapp/messages";
import { fromStudioTime } from "@/lib/utils/time";
import { deleteConnection, loadConnection, saveConnection } from "@/lib/whatsapp/connection";
import { sweepSends } from "@/lib/whatsapp/send";
import { db } from "@/services/database";
import { attendanceLedger, clients, clientWallets, whatsappMessages, whatsappPhones, whatsappSends, whatsappTemplates } from "@/services/database/schema";

import { eq } from "drizzle-orm";
import { it } from "vitest";

import { check, reset } from "./kit";
import { settled } from "./stubs/next-server";

const conn = { mode: "own_number" as const, wabaId: "w", phoneNumberId: "p", displayPhone: "+212 6", displayName: "Studio", token: "t", replyPhone: null };
let sent: string[] = [];
let verdict = "APPROVED";
let tier = "TIER_250";
let down = false;
const fake: typeof fetch = async (address, init) => {
	const path = new URL(String(address)).pathname;
	if (down) return Response.json({ error: { code: 190, message: "expired" } }, { status: 401 });
	if (path.endsWith("/messages")) {
		const b = JSON.parse(String(init?.body));
		sent.push(b.to);
		return Response.json({ messages: [{ id: `w${sent.length}-${Math.random()}` }] });
	}
	if (path.endsWith("/message_templates") && init?.method === "POST") return Response.json({ id: `m${Math.random()}`, status: verdict, category: "MARKETING" });
	if (path.endsWith("/p")) return Response.json({ display_phone_number: "+212 6", verified_name: "Studio", messaging_limit_tier: tier });
	return Response.json({ status: "APPROVED", category: "MARKETING" });
};
globalThis.fetch = fake;

it("from the form to the phones", async () => {
	await reset();
	const add = async (fullName: string, phone: string, birthDate = "1990-01-01") => (await db.insert(clients).values({ fullName, phone, birthDate, gender: "female" }).returning())[0].id;
	const amina = await add("Amina Test", "0600000001", "1985-01-01");
	const yasmine = await add("Yasmine Test", "+212600000001", "2015-01-01");
	const salma = await add("Salma Test", "+212600000002");
	const nora = await add("Nora 100%", "+212600000003");
	const [w] = await db.insert(clientWallets).values({ clientId: salma, remainingCredits: 5, status: "active" }).returning();
	await db.insert(clientWallets).values({ clientId: nora, remainingCredits: 5, status: "cancelled" });
	await db.insert(attendanceLedger).values([{ walletId: w.id, slotType: "group", checkInTime: new Date(Date.now() - 86400000) }, { walletId: w.id, slotType: "group", checkInTime: new Date(), cancelledAt: new Date() }]);
	const agree = (key: string) => db.insert(whatsappPhones).values({ phoneKey: key, okAt: new Date(), okHow: "in_person" }).onConflictDoUpdate({ target: whatsappPhones.phoneKey, set: { okAt: new Date(), stopAt: null } });
	await agree("212600000001"); await agree("212600000002");
	const names = (r: { data?: { fullName: string }[] }) => r.data?.map((c) => c.fullName).join();
	const everyone = [amina, yasmine, salma, nora];
	const message = (more = {}) => ({ id: randomUUID(), text: "Bonjour {{first_name}}, à bientôt.", language: "fr" as const, clientIds: [amina, yasmine, salma], ...more });

	check("everyone who agreed", names(await getPresetClientsAction("agreed")) === "Amina Test,Salma Test,Yasmine Test", names(await getPresetClientsAction("agreed")));
	check("active card: a cancelled one doesn't count", names(await getPresetClientsAction("active_card")) === "Salma Test");
	check("came recently: a cancelled session doesn't count", names(await getPresetClientsAction("came_recently")) === "Salma Test");
	check("children", names(await getPresetClientsAction("children")) === "Yasmine Test");
	check("search by name, accents of SQL escaped", names(await searchClientsAction("100%")) === "Nora 100%" && names(await searchClientsAction("%")) === "Nora 100%", names(await searchClientsAction("%")));
	check("search by phone, as she'd type it", names(await searchClientsAction("06 00 00 00 02")) === "Salma Test", names(await searchClientsAction("06 00 00 00 02")));

	const list = await saveClientListAction({ name: "Mercredi", clientIds: [amina, nora] });
	check("a list is saved and read back", (await getClientListsAction()).data?.[0].name === "Mercredi" && names(await getPresetClientsAction({ listId: list.data!.id })) === "Amina Test,Nora 100%", list);
	await saveClientListAction({ id: list.data!.id, name: "Samedi", clientIds: [amina] });
	check("a list is changed, not copied", (await getClientListsAction()).data?.map((l) => l.name).join() === "Samedi");

	const preview = (await previewAudienceAction({ clientIds: everyone, text: message().text })).data!;
	check("preview: two phones for three clients, one left out", preview.recipients.length === 2 && preview.leftOut.length === 1 && preview.leftOut[0].reason === "not_agreed" && preview.writtenToday.length === 0, preview);
	check("a half-written text still previews", (await previewAudienceAction({ clientIds: everyone, text: "" })).data?.recipients.length === 2);

	check("not connected: says so", (await sendWhatsappAction(message())).error === "Connect WhatsApp in Settings first." && (await getComposerAction()).data?.connection === null);
	await saveConnection(conn, null);
	const composer = await getComposerAction();
	check("the form knows the limit and the lists", composer.data?.limitPerDay === 250 && composer.data.usedToday === 0 && composer.data.lists.length === 1 && !JSON.stringify(composer).includes('"t"'), composer);

	await db.update(whatsappPhones).set({ stopAt: new Date(Date.now() + 1000) }).where(eq(whatsappPhones.phoneKey, "212600000002"));
	const refused = await sendWhatsappAction(message());
	check("someone stopped since the preview: nothing goes, nothing is kept", !!refused.error?.includes("changed") && (await db.select().from(whatsappSends)).length === 0 && sent.length === 0, refused);
	await agree("212600000002");
	tier = "TIER_NONE";
	const m = message();
	const twice = [await sendWhatsappAction(m), await sendWhatsappAction(m)];
	await settled();
	check("sent, once, however often she taps", sent.length === 2 && twice.every((r) => r.data?.sendId === m.id) && (await db.select().from(whatsappSends)).length === 1, { twice, sent });
	const page = (await getSendAction(m.id)).data!;
	check("its page: who, and how it went", page.status === "sent" && page.rows.length === 2 && page.rows.some((r) => r.names.join() === "Amina Test,Yasmine Test") && page.counts.sent === 2, page);
	check("the list of messages", (await getSendsAction()).data?.[0].counts.sent === 2);
	const profile = (await getClientWhatsappAction(yasmine)).data!;
	check("the child's profile shows it as her mother read it", profile.messages[0]?.text === "Bonjour Amina, à bientôt." && profile.messages[0].sendId === m.id, profile.messages);

	tier = "TIER_250";
	check("used today", (await getComposerAction()).data?.usedToday === 2 && (await previewAudienceAction({ clientIds: everyone, text: m.text })).data?.writtenToday.length === 2);

	verdict = "PENDING"; sent = [];
	const waiting = message({ text: "Autre texte {{first_name}} !" });
	check("a new wording waits", (await sendWhatsappAction(waiting)).data?.status === "waiting_approval");
	await settled();
	check("nothing goes while it waits", sent.length === 0);
	await cancelSendAction(waiting.id);
	const gone = await db.select().from(whatsappSends).where(eq(whatsappSends.id, waiting.id));
	check("cancelled", gone[0].status === "cancelled" && !!(await cancelSendAction(waiting.id)).error);
	check("a finished one can't be cancelled", !!(await cancelSendAction(m.id)).error);

	const night = message({ text: "Du soir {{first_name}} !" });
	await sendWhatsappAction(night);
	const evening = fromStudioTime("2026-06-15", "18:00");
	await db.update(whatsappSends).set({ createdAt: evening }).where(eq(whatsappSends.id, night.id));
	await db.update(whatsappTemplates).set({ status: "approved" });
	await sweepSends(fromStudioTime("2026-06-16", "02:00"));
	await settled();
	check("approved in the night: phones stay quiet", sent.length === 0 && (await getSendAction(night.id)).data?.status === "waiting_approval" && (await getSendAction(night.id)).data?.approved === true);
	await sweepSends(fromStudioTime("2026-06-16", "09:30"));
	check("and it goes in the morning", sent.length === 2 && (await getSendAction(night.id)).data?.status === "sent", sent);

	sent = [];
	verdict = "PENDING";
	const now = message({ text: "Tout de suite {{first_name}} !" });
	await sendWhatsappAction(now);
	await db.update(whatsappSends).set({ createdAt: evening }).where(eq(whatsappSends.id, now.id));
	await db.update(whatsappTemplates).set({ status: "approved" });
	await resumeSendAction(now.id);
	await settled();
	check("or when she says so", sent.length === 2 && (await getSendAction(now.id)).data?.status === "sent");

	verdict = "APPROVED"; sent = [];
	const stopped = message({ text: "Arrêté {{first_name}} !" });
	await sendWhatsappAction({ ...stopped, clientIds: [salma] }); await settled();
	await db.update(whatsappSends).set({ status: "sending", sentAt: null }).where(eq(whatsappSends.id, stopped.id));
	await db.insert(whatsappMessages).values({ sendId: stopped.id, phoneKey: "212600000009", phone: "+212600000009", clientIds: [], fields: {}, status: "queued" });
	await cancelSendAction(stopped.id);
	const half = (await getSendAction(stopped.id)).data!;
	check("the rest of a stopped one doesn't go; what went stays", half.status === "sent" && half.counts.sent === 1 && half.counts.failed === 1, half);
	check("a client who's gone: the page still opens", half.rows.length === 2);

	down = true;
	const bad = await sendWhatsappAction(message({ text: "Encore {{first_name}} !" }));
	check("the token stopped working: her words, and the connection says so", !!bad.error?.includes("reconnect") && !!(await loadConnection())?.brokenAt, bad);
	check("an odd address is a 'not found', not a crash", !!(await getSendAction("nope")).error && !(await getSendAction("nope")).ref);
	await deleteClientListAction(list.data!.id);
	check("a list is deleted", (await getClientListsAction()).data?.length === 0);
	await deleteConnection();
});
