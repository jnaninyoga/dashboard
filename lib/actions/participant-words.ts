"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/require-user";
import { isListed } from "@/lib/domain/events/rules";
import { wordsProblems, wordsRow } from "@/lib/domain/events/words";
import { logServerError } from "@/lib/errors/server";
import { wordsSchema } from "@/lib/validators/event";
import { type RebuildOutcome, requestSiteRebuild } from "@/lib/website/rebuild";
import { db } from "@/services/database";
import { participantWords, type StudioSession, studioSessions } from "@/services/database/schema";

import { and, eq } from "drizzle-orm";

type Result = { success?: true; error?: string; ref?: string; website?: RebuildOutcome };

/*
  Participants' words about an outdoor session: what they wrote (a few lines, a poem, a page
  of a notebook), shown on its event page on the website. Saving, removing and their photo
  each rebuild the website when it shows the session.
*/

const PHOTO_TYPES = ["image/webp", "image/jpeg", "image/png"];
const MAX_PHOTO = 1_500_000;

async function outdoorSession(sessionId: string) {
	const [session] = await db
		.select()
		.from(studioSessions)
		.where(and(eq(studioSessions.id, sessionId), eq(studioSessions.type, "outdoor")));
	return session ?? null;
}

/** The words with their session, when both still exist. */
async function wordsWithSession(wordsId: string) {
	const [row] = await db
		.select({ id: participantWords.id, session: studioSessions })
		.from(participantWords)
		.innerJoin(studioSessions, eq(studioSessions.id, participantWords.sessionId))
		.where(eq(participantWords.id, wordsId));
	return row ?? null;
}

async function done(session: StudioSession, why: string, rebuild = true): Promise<Result> {
	revalidatePath(`/schedule/outdoor/${session.googleEventId}`);
	return { success: true, website: rebuild && isListed(session) ? await requestSiteRebuild(why) : undefined };
}

/**
 * Adds participants' words to a session (`wordsId` null), or changes them. With
 * `rebuild: false` the website isn't rebuilt yet: a photo follows, and its save does it.
 */
export async function saveWordsAction(sessionId: string, wordsId: string | null, data: unknown, options: { rebuild?: boolean } = {}): Promise<Result & { id?: string }> {
	await requireUser();
	const parsed = wordsSchema.safeParse(data);
	if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the words" };
	const problems = wordsProblems(parsed.data);
	if (problems.length) return { error: problems[0] };
	const row = wordsRow(parsed.data);
	try {
		const session = await outdoorSession(sessionId);
		if (!session) return { error: "This session no longer exists." };
		let id = wordsId;
		if (id) {
			const [updated] = await db
				.update(participantWords)
				.set({ ...row, updatedAt: new Date() })
				.where(and(eq(participantWords.id, id), eq(participantWords.sessionId, sessionId)))
				.returning({ id: participantWords.id });
			if (!updated) return { error: "These words were removed meanwhile." };
		} else {
			const [created] = await db
				.insert(participantWords)
				.values({ ...row, sessionId })
				.returning({ id: participantWords.id });
			id = created.id;
		}
		return { ...(await done(session, "participants' words", options.rebuild !== false)), id };
	} catch (error) {
		return { error: "Couldn't save the words", ref: logServerError("Saving participants' words", error) };
	}
}

export async function removeWordsAction(wordsId: string): Promise<Result> {
	await requireUser();
	try {
		const found = await wordsWithSession(wordsId);
		if (!found) return { success: true };
		await db.delete(participantWords).where(eq(participantWords.id, wordsId));
		return await done(found.session, "participants' words removed");
	} catch (error) {
		return { error: "Couldn't remove the words", ref: logServerError("Removing participants' words", error) };
	}
}

/** The photo that goes with the words (a handwritten page), already resized in her browser. */
export async function setWordsPhotoAction(wordsId: string, form: FormData): Promise<Result> {
	await requireUser();
	const file = form.get("photo");
	if (!(file instanceof File) || !file.size) return { error: "Choose a photo." };
	if (!PHOTO_TYPES.includes(file.type)) return { error: "A photo in JPEG, PNG or WebP." };
	if (file.size > MAX_PHOTO) return { error: "This photo is too big, even resized. Try another." };
	try {
		const found = await wordsWithSession(wordsId);
		if (!found) return { error: "These words were removed meanwhile." };
		const photo = Buffer.from(await file.arrayBuffer());
		await db.update(participantWords).set({ photo, photoMime: file.type, photoUpdatedAt: new Date() }).where(eq(participantWords.id, wordsId));
		return await done(found.session, "a photo with participants' words");
	} catch (error) {
		return { error: "Couldn't save the photo", ref: logServerError("Saving the photo of participants' words", error) };
	}
}

export async function removeWordsPhotoAction(wordsId: string): Promise<Result> {
	await requireUser();
	try {
		const found = await wordsWithSession(wordsId);
		if (!found) return { success: true };
		await db.update(participantWords).set({ photo: null, photoMime: null, photoUpdatedAt: null }).where(eq(participantWords.id, wordsId));
		return await done(found.session, "a photo with participants' words removed");
	} catch (error) {
		return { error: "Couldn't remove the photo", ref: logServerError("Removing the photo of participants' words", error) };
	}
}
