// Outdoor sessions as events, for the public API and the dashboard's rules.
// A plain server module: none of this is an endpoint by itself.

import { type MediaItem } from "@/lib/domain/events/media";
import { isListed, type Places,places } from "@/lib/domain/events/rules";
import { mediaBySession } from "@/lib/events/media";
import { db } from "@/services/database";
import { bookingRequests, participantWords, sessionPhotos, studioSessions } from "@/services/database/schema";

import { and, asc, eq, inArray, isNotNull, or, sum } from "drizzle-orm";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** People confirmed for an outdoor session (a booking for three counts three). */
export async function confirmedPeople(sessionId: string, tx: Tx | typeof db = db): Promise<number> {
	const [row] = await tx
		.select({ people: sum(bookingRequests.partySize) })
		.from(bookingRequests)
		.where(and(eq(bookingRequests.sessionId, sessionId), eq(bookingRequests.status, "confirmed")));
	return Number(row?.people ?? 0);
}

/** People confirmed per session, for a list of sessions. */
export async function confirmedPeopleBySession(sessionIds: string[]): Promise<Map<string, number>> {
	if (!sessionIds.length) return new Map();
	const rows = await db
		.select({ sessionId: bookingRequests.sessionId, people: sum(bookingRequests.partySize) })
		.from(bookingRequests)
		.where(and(inArray(bookingRequests.sessionId, sessionIds), eq(bookingRequests.status, "confirmed")))
		.groupBy(bookingRequests.sessionId);
	return new Map(rows.map((r) => [r.sessionId!, Number(r.people ?? 0)]));
}

/** Locks the session's row until the transaction ends, so two confirmations can't both take the last place. */
export async function lockSession(tx: Tx, sessionId: string) {
	const [session] = await tx.select().from(studioSessions).where(eq(studioSessions.id, sessionId)).for("update");
	return session ?? null;
}

/** An outdoor session the website can take bookings for, by its address: on the website and still scheduled. */
export async function listedSessionBySlug(slug: string) {
	const [session] = await db
		.select()
		.from(studioSessions)
		.where(and(eq(studioSessions.slug, slug), eq(studioSessions.type, "outdoor"), eq(studioSessions.status, "scheduled")));
	return session && isListed(session) ? session : null;
}

/** Live places of the website's outdoor sessions, by address (unknown, hidden and cancelled ones are left out). */
export async function placesBySlug(slugs: string[]): Promise<Record<string, Places>> {
	if (!slugs.length) return {};
	const rows = (
		await db
			.select()
			.from(studioSessions)
			.where(and(inArray(studioSessions.slug, slugs), eq(studioSessions.type, "outdoor"), eq(studioSessions.status, "scheduled")))
	).filter(isListed);
	const people = await confirmedPeopleBySession(rows.map((r) => r.id));
	return Object.fromEntries(rows.map((r) => [r.slug!, places(r.capacity, people.get(r.id) ?? 0)]));
}

/**
 * An event's cover, for sessions the website shows (on it, or cancelled after it showed them): its
 * first photo on R2 when it has one, else the single photo it had before (until slice 5 drops it).
 */
export async function publicPhotoBySlug(
	slug: string,
): Promise<{ cover: MediaItem } | { cover: null; mime: string; data: Buffer; updatedAt: Date } | null> {
	const [session] = await db
		.select()
		.from(studioSessions)
		.where(
			and(
				eq(studioSessions.slug, slug),
				eq(studioSessions.type, "outdoor"),
				or(eq(studioSessions.status, "scheduled"), isNotNull(studioSessions.publishedAt)),
			),
		);
	if (!session || !isListed(session)) return null;
	const cover = (await mediaBySession([session.id])).get(session.id)?.find((item) => item.kind === "photo");
	if (cover) return { cover };
	const [photo] = await db
		.select({ mime: sessionPhotos.mime, data: sessionPhotos.data, updatedAt: sessionPhotos.updatedAt })
		.from(sessionPhotos)
		.where(eq(sessionPhotos.sessionId, session.id));
	return photo ? { cover: null, ...photo } : null;
}

/** Every outdoor session with when its photo changed, for the website's data. */
export async function outdoorSessionsForSite() {
	const rows = await db
		.select({ session: studioSessions, photoUpdatedAt: sessionPhotos.updatedAt })
		.from(studioSessions)
		.leftJoin(sessionPhotos, eq(sessionPhotos.sessionId, studioSessions.id))
		.where(eq(studioSessions.type, "outdoor"));
	return rows.map(({ session, photoUpdatedAt }) => ({ ...session, photoUpdatedAt }));
}

/** Participants' words, as lists and the website read them: everything but the photo's bytes. */
const wordsColumns = {
	id: participantWords.id,
	sessionId: participantWords.sessionId,
	form: participantWords.form,
	lang: participantWords.lang,
	body: participantWords.body,
	translationFr: participantWords.translationFr,
	translationEn: participantWords.translationEn,
	credit: participantWords.credit,
	photoUpdatedAt: participantWords.photoUpdatedAt,
	createdAt: participantWords.createdAt,
};
export type WordsItem = { [K in keyof typeof wordsColumns]: (typeof participantWords.$inferSelect)[K] };

/** Participants' words per session, oldest first, for a list of sessions. */
export async function wordsBySession(sessionIds: string[]): Promise<Map<string, WordsItem[]>> {
	if (!sessionIds.length) return new Map();
	const rows = await db.select(wordsColumns).from(participantWords).where(inArray(participantWords.sessionId, sessionIds)).orderBy(asc(participantWords.createdAt));
	const bySession = new Map<string, WordsItem[]>();
	for (const row of rows) {
		const list = bySession.get(row.sessionId);
		if (list) list.push(row);
		else bySession.set(row.sessionId, [row]);
	}
	return bySession;
}

/** The photo with a participant's words, for sessions the website shows (on it, or cancelled after it showed them). */
export async function publicWordsPhoto(slug: string, wordsId: string) {
	const [row] = await db
		.select({ session: studioSessions, mime: participantWords.photoMime, data: participantWords.photo, updatedAt: participantWords.photoUpdatedAt })
		.from(participantWords)
		.innerJoin(studioSessions, eq(studioSessions.id, participantWords.sessionId))
		.where(
			and(
				eq(participantWords.id, wordsId),
				eq(studioSessions.slug, slug),
				eq(studioSessions.type, "outdoor"),
				or(eq(studioSessions.status, "scheduled"), isNotNull(studioSessions.publishedAt)),
			),
		);
	return row && row.data && row.mime && row.updatedAt && isListed(row.session) ? { mime: row.mime, data: row.data, updatedAt: row.updatedAt } : null;
}
