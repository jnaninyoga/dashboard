import { GET as photoRoute } from "@/app/api/public/v1/events/[slug]/photo/route";
import { addMediaAction, prepareMediaUploadAction, publishMediaAction, reframeMediaAction, removeMediaAction, reorderMediaAction } from "@/lib/actions/event-media";
import { type MediaRole, STORAGE_BYTES } from "@/lib/domain/events/media";
import { loadSitePayload } from "@/lib/website/site-data";
import { db } from "@/services/database";
import { sessionMedia, sessionPhotos, studioSessions } from "@/services/database/schema";

import { asc, eq, sql } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";

import { reset } from "./kit";
import { failNextDelete, objects } from "./stubs/r2";

type Stored = { size: number; type: string } | null;
const SIZES: Record<MediaRole, number> = { main: 500_000, thumb: 50_000, social: 300_000 };

async function outdoorSession(slug: string, type: "outdoor" | "group" = "outdoor") {
	const [session] = await db
		.insert(studioSessions)
		.values({
			googleEventId: `g-${slug}`,
			title: "Yoga au lever du soleil",
			type,
			startsAt: new Date("2026-06-27T07:00:00Z"),
			endsAt: new Date("2026-06-27T09:00:00Z"),
			price: "350",
			onWebsite: true,
			slug,
			descriptionFr: "Deux heures de yoga doux.",
			placeName: "Désert d'Agafay",
		})
		.returning();
	return session;
}

/** What her browser does: ask for the links, then put each file where its link says (or not, or something else). */
async function upload(sessionId: string, stored: Partial<Record<MediaRole, Stored>> = {}) {
	const prepared = await prepareMediaUploadAction(sessionId, [
		{ role: "main", type: "image/webp", size: SIZES.main },
		{ role: "thumb", type: "image/webp", size: SIZES.thumb },
		{ role: "social", type: "image/jpeg", size: SIZES.social },
	]);
	expect(prepared.error).toBeUndefined();
	const { id, uploads } = prepared.data!;
	for (const { role, url } of uploads) {
		const object = role in stored ? stored[role] : { size: SIZES[role], type: role === "social" ? "image/jpeg" : "image/webp" };
		if (object) objects.set(url.replace("memory://", ""), object);
	}
	return { id, keys: uploads.map((u) => u.url.replace("memory://", "")) };
}

const add = (sessionId: string, id: string) => addMediaAction(sessionId, { id, type: "image/webp", width: 1600, height: 1067, framing: 0.5 });

const rows = (sessionId: string) => db.select().from(sessionMedia).where(eq(sessionMedia.sessionId, sessionId)).orderBy(asc(sessionMedia.position));

beforeEach(async () => {
	await reset();
	await db.execute(sql`truncate studio_sessions cascade`);
	objects.clear();
});

it("a photo is added once its three files are there, at the end", async () => {
	const session = await outdoorSession("lever");
	const first = await upload(session.id);
	const second = await upload(session.id);
	const a = await add(session.id, first.id);
	const b = await add(session.id, second.id);
	expect(a).toMatchObject({ success: true, website: "not_configured" });
	expect(b.success).toBe(true);
	const saved = await rows(session.id);
	expect(saved.map((r) => r.position)).toEqual([0, 1]);
	expect(saved[0].key).toBe(`events/${session.id}/${first.id}.webp`);
	expect(saved[0].thumbKey).toBe(`events/${session.id}/${first.id}-thumb.webp`);
	expect(saved[0].socialKey).toBe(`events/${session.id}/${first.id}-social.jpg`);
	expect(saved[0].bytes).toBe(SIZES.main + SIZES.thumb + SIZES.social);
	expect(saved[0]).toMatchObject({ kind: "photo", width: 1600, height: 1067, framing: 0.5 });
});

it("adding the same photo twice records it once", async () => {
	const session = await outdoorSession("lever");
	const { id } = await upload(session.id);
	const [a, b] = await Promise.all([add(session.id, id), add(session.id, id)]);
	expect([a.success, b.success].filter(Boolean)).toHaveLength(1);
	expect(await rows(session.id)).toHaveLength(1);
	// The photo's files belong to the one recorded: the refused double mustn't delete them.
	expect(objects.size).toBe(3);
});

it("nothing is recorded for a file never uploaded, too big, or of another type, and its files go", async () => {
	const session = await outdoorSession("lever");
	const cases: Partial<Record<MediaRole, Stored>>[] = [
		{ thumb: null },
		{ social: { size: 9 * 1024 * 1024, type: "image/jpeg" } },
		{ main: { size: SIZES.main, type: "image/png" } },
	];
	for (const stored of cases) {
		const { id, keys } = await upload(session.id, stored);
		const result = await add(session.id, id);
		expect(result.error, JSON.stringify(stored)).toBeTruthy();
		expect(result.success).toBeUndefined();
		expect(keys.filter((key) => objects.has(key))).toEqual([]);
	}
	expect(await rows(session.id)).toHaveLength(0);
});

it("keys come from the id, so another session's files can't be claimed", async () => {
	const mine = await outdoorSession("lever");
	const other = await outdoorSession("coucher");
	const { id, keys } = await upload(other.id);
	const result = await add(mine.id, id);
	expect(result.error).toBeTruthy();
	expect(await rows(mine.id)).toHaveLength(0);
	expect(keys.every((key) => objects.has(key))).toBe(true);
});

it("full storage refuses, and removes what was uploaded", async () => {
	const session = await outdoorSession("lever");
	await db.insert(sessionMedia).values({
		sessionId: session.id,
		kind: "photo",
		position: 0,
		key: "events/old/a.webp",
		thumbKey: "events/old/a-thumb.webp",
		width: 1600,
		height: 1067,
		bytes: STORAGE_BYTES - 1024,
	});
	const { id, keys } = await upload(session.id);
	const result = await add(session.id, id);
	expect(result.error).toMatch(/Storage is full/);
	expect(keys.filter((key) => objects.has(key))).toEqual([]);
	expect(await rows(session.id)).toHaveLength(1);
});

it("reordering needs the whole list, as it is now", async () => {
	const session = await outdoorSession("lever");
	for (let i = 0; i < 3; i++) await add(session.id, (await upload(session.id)).id);
	const [one, two, three] = await rows(session.id);
	expect((await removeMediaAction(two.id)).success).toBe(true);

	const stale = await reorderMediaAction(session.id, [three.id, two.id, one.id]);
	expect(stale.error).toBe("The list changed. Reload the page and try again.");
	expect((await rows(session.id)).map((r) => r.id)).toEqual([one.id, three.id]);

	const result = await reorderMediaAction(session.id, [three.id, one.id]);
	expect(result).toMatchObject({ success: true, website: "not_configured" });
	expect((await rows(session.id)).map((r) => [r.id, r.position])).toEqual([
		[three.id, 0],
		[one.id, 1],
	]);
	expect((await reorderMediaAction(session.id, [three.id, three.id])).error).toBeTruthy();
});

it("reframing swaps the 4:5 photo and deletes the old one", async () => {
	const session = await outdoorSession("lever");
	await add(session.id, (await upload(session.id)).id);
	const [before] = await rows(session.id);

	const prepared = await prepareMediaUploadAction(session.id, [{ role: "social", type: "image/jpeg", size: 280_000 }]);
	const [{ url }] = prepared.data!.uploads;
	objects.set(url.replace("memory://", ""), { size: 280_000, type: "image/jpeg" });
	const result = await reframeMediaAction(before.id, { framing: 0.2, id: prepared.data!.id });

	expect(result.success).toBe(true);
	expect(result.website).toBeUndefined();
	const [after] = await rows(session.id);
	expect(after.socialKey).toBe(`events/${session.id}/${prepared.data!.id}-social.jpg`);
	expect(after.framing).toBeCloseTo(0.2);
	expect(after.bytes).toBe(before.bytes - SIZES.social + 280_000);
	expect(objects.has(before.socialKey!)).toBe(false);
	expect(objects.has(before.key)).toBe(true);
});

it("reframing refuses a 4:5 photo that was never uploaded", async () => {
	const session = await outdoorSession("lever");
	await add(session.id, (await upload(session.id)).id);
	const [before] = await rows(session.id);
	const prepared = await prepareMediaUploadAction(session.id, [{ role: "social", type: "image/jpeg", size: 280_000 }]);
	expect((await reframeMediaAction(before.id, { framing: 0.2, id: prepared.data!.id })).error).toBeTruthy();
	const [after] = await rows(session.id);
	expect(after.socialKey).toBe(before.socialKey);
	expect(objects.has(before.socialKey!)).toBe(true);
});

it("removing deletes the row and its files, even when storage fails", async () => {
	const session = await outdoorSession("lever");
	const kept = await upload(session.id);
	await add(session.id, kept.id);
	const gone = await upload(session.id);
	await add(session.id, gone.id);
	const [, second] = await rows(session.id);

	expect(await removeMediaAction(second.id)).toMatchObject({ success: true, website: "not_configured" });
	expect(gone.keys.filter((key) => objects.has(key))).toEqual([]);

	const [first] = await rows(session.id);
	failNextDelete();
	expect((await removeMediaAction(first.id)).success).toBe(true);
	expect(await rows(session.id)).toHaveLength(0);
	expect((await removeMediaAction(first.id)).error).toBeTruthy();
});

it("a session that isn't outdoor, or is gone, is refused", async () => {
	const group = await outdoorSession("cours", "group");
	const refused = await prepareMediaUploadAction(group.id, [{ role: "main", type: "image/webp", size: 1000 }]);
	expect(refused.error).toBeTruthy();
	const gone = await prepareMediaUploadAction("00000000-0000-4000-8000-000000000000", [{ role: "main", type: "image/webp", size: 1000 }]);
	expect(gone.error).toBe("This session no longer exists.");
	expect((await prepareMediaUploadAction(group.id, [{ role: "main", type: "image/png", size: 1000 }])).error).toBe("A photo in JPEG or WebP.");
});

it("a retry with another type never deletes a recorded photo's files", async () => {
	const session = await outdoorSession("lever");
	const { id, keys } = await upload(session.id);
	await add(session.id, id);
	const retry = await addMediaAction(session.id, { id, type: "image/jpeg", width: 1600, height: 1067, framing: 0.5 });
	expect(retry.error).toBeTruthy();
	expect(keys.filter((key) => !objects.has(key))).toEqual([]);
	expect(await rows(session.id)).toHaveLength(1);
});

it("reframing can't take, or delete, another photo's 4:5 copy", async () => {
	const session = await outdoorSession("lever");
	const a = await upload(session.id);
	await add(session.id, a.id);
	const b = await upload(session.id);
	await add(session.id, b.id);
	const [first, second] = await rows(session.id);

	const taken = await reframeMediaAction(first.id, { framing: 0.3, id: b.id });
	expect(taken.error).toBeTruthy();
	const [after] = await rows(session.id);
	expect(after.socialKey).toBe(first.socialKey);
	expect(objects.has(first.socialKey!)).toBe(true);
	expect(objects.has(second.socialKey!)).toBe(true);

	// Its copy gone from storage, a reframe naming it must still not touch what the other photo records.
	objects.delete(second.socialKey!);
	expect((await reframeMediaAction(first.id, { framing: 0.3, id: b.id })).error).toBeTruthy();
	expect(objects.has(second.key)).toBe(true);
	expect(objects.has(first.socialKey!)).toBe(true);
});

const askPhoto = (slug: string) => photoRoute(new Request(`http://dash.test/api/public/v1/events/${slug}/photo`), { params: Promise.resolve({ slug }) });

it("the website gets each shown event's photos from R2 only, and the old photo address sends it to the cover", async () => {
	const shown = await outdoorSession("lever");
	const { id } = await upload(shown.id);
	await add(shown.id, id);
	await add(shown.id, (await upload(shown.id)).id);
	const hidden = await outdoorSession("cache");
	await add(hidden.id, (await upload(hidden.id)).id);
	await db.update(studioSessions).set({ onWebsite: false }).where(eq(studioSessions.id, hidden.id));
	// A photo saved in the database the old way is never sent again: her Photos section can't show or remove it.
	const before = await outdoorSession("avant");
	await db.insert(sessionPhotos).values({ sessionId: before.id, mime: "image/webp", data: Buffer.from("old photo") });

	const payload = await loadSitePayload(new Date("2026-06-01T00:00:00Z"));
	const bySlug = new Map(payload.events.map((event) => [event.slug, event]));
	expect(bySlug.get("lever")?.media.map((m) => m.url)).toEqual([`https://media.test/events/${shown.id}/${id}.webp`, expect.stringMatching(/\.webp$/)]);
	expect(bySlug.get("lever")).toMatchObject({ photo: true });
	expect(bySlug.has("cache")).toBe(false);
	expect(bySlug.get("avant")).toMatchObject({ photo: false, photoVersion: null, media: [] });
	expect(JSON.stringify(payload)).not.toContain("-social.jpg");

	const cover = await askPhoto("lever");
	expect(cover.status).toBe(302);
	expect(cover.headers.get("location")).toBe(`https://media.test/events/${shown.id}/${id}.webp`);
	expect((await askPhoto("cache")).status).toBe(404);
	expect((await askPhoto("avant")).status).toBe(404);
});

it("a batch of photos rebuilds the website once, at the end, and only when it shows the event", async () => {
	const shown = await outdoorSession("lever");
	const quiet = await addMediaAction(shown.id, { id: (await upload(shown.id)).id, type: "image/webp", width: 1600, height: 1067, framing: 0.5 }, { rebuild: false });
	expect(quiet).toEqual({ success: true });
	expect(await publishMediaAction(shown.id)).toEqual({ success: true, website: "not_configured" });

	const hidden = await outdoorSession("cache");
	await db.update(studioSessions).set({ onWebsite: false }).where(eq(studioSessions.id, hidden.id));
	expect(await publishMediaAction(hidden.id)).toEqual({ success: true });
	expect((await publishMediaAction("00000000-0000-4000-8000-000000000000")).error).toBe("This session no longer exists.");
});
