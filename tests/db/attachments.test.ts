import { randomUUID } from "node:crypto";

import { getComposerAction, getSendAction, getSendsAction, sendWhatsappAction } from "@/lib/actions/whatsapp/messages";
import { PART_BYTES } from "@/lib/domain/whatsapp/attachment";
import { jpeg, pdf as pdfBytes, video } from "@/lib/domain/whatsapp/test-files";
import { saveConnection } from "@/lib/whatsapp/connection";
import { dropOldFiles, finishFile, KEPT_BYTES, savePart } from "@/lib/whatsapp/files";
import { deliverSend, sweepSends } from "@/lib/whatsapp/send";
import { db } from "@/services/database";
import { clients, whatsappFileParts, whatsappFiles, whatsappMessages, whatsappPhones, whatsappSends, whatsappTemplates } from "@/services/database/schema";

import { count, eq } from "drizzle-orm";
import { it } from "vitest";

import { check, reset } from "./kit";
import { settled } from "./stubs/next-server";

const conn = { mode: "own_number" as const, wabaId: "w", phoneNumberId: "p", displayPhone: "+212 6", displayName: "Studio", token: "t", replyPhone: null };
let calls: string[] = [];
let sent: { to: string; header: unknown }[] = [];
const templates: { components: { type: string; format?: string; example?: unknown }[] }[] = [];
let verdict = "APPROVED";
let refuse: Record<string, number> = {};
let media_n = 0;
globalThis.fetch = (async (address, init) => {
	const path = new URL(String(address)).pathname.replace(/^\/v[\d.]+\//, "");
	calls.push(path);
	if (refuse[path]) return Response.json({ error: { code: refuse[path], message: "no" } }, { status: 400 });
	if (path.endsWith("/media")) return Response.json({ id: `media${++media_n}` });
	if (path === "app/uploads") return Response.json({ id: "upload:1" });
	if (path === "upload:1") return Response.json({ h: "4::h" });
	if (path.endsWith("/messages")) {
		const b = JSON.parse(String(init?.body));
		sent.push({ to: b.to, header: b.template.components.find((c: { type: string }) => c.type === "header")?.parameters[0] });
		return Response.json({ messages: [{ id: `w${Math.random()}` }] });
	}
	if (path.endsWith("/message_templates") && init?.method === "POST") {
		templates.push(JSON.parse(String(init.body)));
		return Response.json({ id: `m${Math.random()}`, status: verdict, category: "MARKETING" });
	}
	if (path === "p") return Response.json({ display_phone_number: "", verified_name: "", messaging_limit_tier: "TIER_250" });
	return Response.json({ data: [] });
}) as typeof fetch;
const thrown = (work: Promise<unknown>) => work.then(() => null, (e: Error) => `${e.name}: ${e.message}`);
const uploads = () => calls.filter((c) => c.endsWith("/media")).length;
const n = async (table: typeof whatsappFiles | typeof whatsappFileParts) => (await db.select({ n: count() }).from(table))[0].n;
const days = (d: number) => new Date(Date.now() - d * 86_400_000);
/** Sends a whole file in, as her browser does. */
const put = async (bytes: Buffer, name: string, thumb: Buffer | null = null, c = conn) => {
	const id = randomUUID();
	for (let i = 0; i * PART_BYTES < bytes.length; i++) await savePart(id, i, bytes.subarray(i * PART_BYTES, (i + 1) * PART_BYTES));
	await finishFile(id, { name, size: bytes.length, thumb }, c);
	return id;
};
const pdf = Buffer.from(pdfBytes());
const jpg = Buffer.from(jpeg());
const mp4 = Buffer.from(video("isom", "avc1", "mp4a"));

it("a file goes to everyone, once", async () => {
	await reset();
	await saveConnection(conn, null);
	// Five megabytes that are still a PDF: three parts, arriving badly.
	const big = Buffer.concat([pdf, Buffer.alloc(5 * 1024 * 1024 - pdf.length, 7)]);
	const part = (i: number) => big.subarray(i * PART_BYTES, (i + 1) * PART_BYTES);
	const id = randomUUID();
	const live = { ...conn, brokenAt: null };
	const facts = { name: "Planning/décembre.pdf", size: big.length, thumb: null };
	await savePart(id, 2, part(2));
	await savePart(id, 0, Buffer.from("cut"));
	await savePart(id, 0, part(0));
	check("a part is missing: not a file yet, and nothing went to Meta", !!(await thrown(finishFile(id, facts, live)))?.startsWith("Refused") && (await n(whatsappFiles)) === 0 && uploads() === 0, calls);
	await savePart(id, 1, part(1));
	const saved = await finishFile(id, facts, live);
	check("every part there: checked, named, with Meta", saved.kind === "document" && saved.name === "décembre.pdf" && saved.size === big.length && saved.mediaId === "media1", saved);
	await finishFile(id, facts, live);
	check("finishing twice uploads once", uploads() === 1 && (await n(whatsappFiles)) === 1);

	const lying = await thrown(put(Buffer.from("MZ not a pdf"), "planning.pdf"));
	check("bytes that aren't what the name says", !!lying?.includes("photo, a video or a PDF"), lying);
	const hevc = await thrown(put(Buffer.from(video("isom", "hvc1")), "clip.mp4"));
	check("a video clients couldn't play", !!hevc?.includes("play this video"), hevc);
	refuse = { "p/media": 100 };
	const no = await thrown(put(jpg, "a.jpg"));
	check("Meta can't read it: said in her words, no file left", !!no?.startsWith("Refused") && (await n(whatsappFiles)) === 1, no);
	refuse = {};

	await db.insert(clients).values([1, 2, 3].map((i) => ({ fullName: `Client ${i}`, phone: `+21260000000${i}`, birthDate: "1990-01-01", gender: "female" as const })) as never);
	const people = await db.select().from(clients);
	await db.insert(whatsappPhones).values(people.map((p) => ({ phoneKey: p.phone.slice(1), okAt: new Date(), okHow: "in_person" as const })));
	const clientIds = people.map((p) => p.id);
	const message = (over: object) => ({ id: randomUUID(), text: "Voici le planning.", language: "fr" as const, clientIds, fileId: null, ...over });

	calls = [];
	const m1 = message({ fileId: id });
	const r = await sendWhatsappAction(m1);
	await settled();
	check("sent to all three with the PDF and its name", r.data?.status === "sending" && sent.length === 3 && sent.every((s) => JSON.stringify(s.header) === JSON.stringify({ type: "document", document: { id: "media1", filename: "décembre.pdf" } })), { r, sent });
	check("reviewed as a document, with this file as the example", JSON.stringify(templates[0].components[0]) === JSON.stringify({ type: "HEADER", format: "DOCUMENT", example: { header_handle: ["4::h"] } }), templates[0]);
	check("one upload for everyone", uploads() === 0 && calls.filter((c) => c === "app/uploads").length === 1, calls);

	calls = []; sent = [];
	const other = await put(pdf, "janvier.pdf");
	await sendWhatsappAction(message({ fileId: other }));
	await settled();
	check("the same words with another PDF: no new review, the new PDF", templates.length === 1 && !calls.includes("app/uploads") && sent.length === 3 && JSON.stringify(sent[0].header).includes("janvier.pdf"), { calls, sent });
	const photo = await put(jpg, "IMG_1.HEIC", jpg);
	await sendWhatsappAction(message({ fileId: photo }));
	await sendWhatsappAction(message({}));
	await settled();
	check("with a photo, or with nothing: other wordings", templates.length === 3 && templates[1].components[0].format === "IMAGE" && templates[2].components[0].type === "BODY", templates.map((t) => t.components[0]));
	check("an attachment that isn't there", !!(await sendWhatsappAction(message({ fileId: randomUUID() }))).error?.includes("ttach"));

	const list = (await getSendsAction()).data!;
	check("the list knows what each carried", list.map((s) => s.file?.kind ?? "-").sort().join() === "-,document,document,image", list.map((s) => s.file));
	const detail = (await getSendAction(m1.id)).data!;
	check("so does the message", detail.file?.name === "décembre.pdf" && detail.file.size === big.length && detail.file.hasThumb === false, detail.file);
	check("Use again brings the file back", (await getComposerAction({ from: m1.id })).data?.start.file?.id === id);

	// Approved a month later, on another number, or both.
	verdict = "PENDING";
	const late = async (text: string, change: () => Promise<unknown>) => {
		const m = message({ text, fileId: photo });
		await sendWhatsappAction(m);
		await change();
		await db.update(whatsappSends).set({ status: "sending" }).where(eq(whatsappSends.id, m.id));
		calls = []; sent = [];
		return { m, d: await deliverSend(m.id) };
	};
	const a = await late("Un.", () => db.update(whatsappFiles).set({ mediaAt: days(26) }).where(eq(whatsappFiles.id, photo)));
	check("Meta's copy is old: uploaded again, once", a.d.sent === 3 && uploads() === 1 && JSON.stringify(sent[0].header) === `{"type":"image","image":{"id":"media${media_n}"}}`, { a, sent });
	const b = await late("Deux.", () => db.update(whatsappFiles).set({ mediaPhoneId: "old" }).where(eq(whatsappFiles.id, photo)));
	check("another number: uploaded again for it", b.d.sent === 3 && uploads() === 1);
	refuse = { "p/media": 190 };
	const c = await late("Trois.", () => db.update(whatsappFiles).set({ mediaAt: days(26) }).where(eq(whatsappFiles.id, photo)));
	check("the token stopped working: paused, nobody lost", c.d.stopped === "lapsed" && c.d.left === 3 && sent.length === 0, c);
	refuse = {};
	await saveConnection(conn, null);
	const gone = await late("Quatre.", async () => {
		await db.update(whatsappFiles).set({ mediaAt: days(31) }).where(eq(whatsappFiles.id, photo));
		await db.delete(whatsappFileParts).where(eq(whatsappFileParts.fileId, photo));
	});
	const rows = await db.select().from(whatsappMessages).where(eq(whatsappMessages.sendId, gone.m.id));
	check("nobody has it any more: said on each phone, not sent bare", sent.length === 0 && gone.d.left === 0 && rows.every((x) => x.status === "failed" && x.error?.includes("no longer kept")), rows.map((x) => x.error));
	const bare = await sendWhatsappAction(message({ fileId: photo }));
	check("sending it again says so before anything is kept", !!bare.error?.includes("ttach") && !bare.data, bare);
	check("and Use again starts without it", (await getComposerAction({ from: gone.m.id })).data?.start.file === null);

	// Cleaning.
	const halfway = randomUUID();
	await savePart(halfway, 0, pdf);
	await put(mp4, "clip.mp4");
	await dropOldFiles(new Date());
	check("nothing recent is dropped", (await n(whatsappFileParts)) === 3 + 1 + 1 + 1 + 3 /* the three refused files */, await n(whatsappFileParts));
	await db.update(whatsappFileParts).set({ createdAt: days(2) });
	await db.update(whatsappFiles).set({ createdAt: days(2) });
	await sweepSends();
	const left = (await db.select({ id: whatsappFileParts.fileId }).from(whatsappFileParts)).map((x) => x.id);
	check("after a day: half uploads and files never sent", [...new Set(left)].sort().join() === [id, other].sort().join(), left);
	await db.update(whatsappFileParts).set({ createdAt: days(31) });
	await dropOldFiles(new Date());
	check("after a month: the bytes, not the record of them", (await n(whatsappFileParts)) === 0 && (await getSendAction(m1.id)).data?.file?.name === "décembre.pdf");
	check("wordings survive", (await db.select().from(whatsappTemplates)).length > 3);
});

it("keeps room in the database", async () => {
	await reset();
	await saveConnection(conn, null);
	const part = Buffer.alloc(PART_BYTES, 1);
	const full = Math.floor(KEPT_BYTES / PART_BYTES);
	for (let i = 0; i < full; i++) await savePart(randomUUID(), 0, part);
	const more = await thrown(savePart(randomUUID(), 0, part));
	check("full: refused with a way out, and nothing kept", !!more?.startsWith("Refused") && (await n(whatsappFileParts)) === full, more);
	await db.delete(whatsappFileParts);
	check("and there's room again once old ones go", (await thrown(savePart(randomUUID(), 0, part))) === null);
	await db.delete(whatsappFileParts);
});
