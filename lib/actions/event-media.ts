"use server";

// An outdoor session's photos: her browser uploads each photo's files straight to storage with
// links signed here, then these record, order, reframe and remove them. Storage keys are always
// rebuilt here from the session and an id made here, never taken from the browser.

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/require-user";
import { MEDIA_MAX_BYTES, mediaKey, type MediaRole, STORAGE_BYTES, uploadProblem, type UploadRequest } from "@/lib/domain/events/media";
import { isListed } from "@/lib/domain/events/rules";
import { logServerError } from "@/lib/errors/server";
import { storageUsed } from "@/lib/events/media";
import { lockSession } from "@/lib/events/store";
import { deleteObjects, MediaNotConfigured, readObject, signUpload } from "@/lib/media/r2";
import { addMediaSchema, prepareUploadSchema, reframeMediaSchema, reorderMediaSchema } from "@/lib/validators/media";
import { type RebuildOutcome, requestSiteRebuild } from "@/lib/website/rebuild";
import { db } from "@/services/database";
import { type SessionMedia, sessionMedia, type StudioSession, studioSessions } from "@/services/database/schema";

import { and, eq, inArray, max, or } from "drizzle-orm";

type Result = { success?: true; error?: string; ref?: string; website?: RebuildOutcome };

class Refused extends Error {}

const NOT_SET_UP = "Photo storage isn't set up yet.";
const GONE = "This session no longer exists.";
const WHY = "a session's photos";

function refresh(session: StudioSession) {
	revalidatePath(`/schedule/outdoor/${session.googleEventId}`);
}

const website = async (session: StudioSession) => (isListed(session) ? await requestSiteRebuild(WHY) : undefined);

function failure(error: unknown, what: string, scope: string): { error: string; ref?: string } {
	if (error instanceof Refused) return { error: error.message };
	if (error instanceof MediaNotConfigured) return { error: NOT_SET_UP, ref: logServerError(scope, error) };
	return { error: what, ref: logServerError(scope, error) };
}

async function outdoorSession(sessionId: string): Promise<StudioSession> {
	const [session] = await db.select().from(studioSessions).where(eq(studioSessions.id, sessionId));
	if (!session) throw new Refused(GONE);
	if (session.type !== "outdoor") throw new Refused("Only outdoor sessions have photos.");
	return session;
}

/** Keys among these that a recorded photo uses (as its photo, thumbnail or Instagram copy). */
async function referenced(keys: string[]): Promise<Set<string>> {
	const rows = await db
		.select({ key: sessionMedia.key, thumbKey: sessionMedia.thumbKey, socialKey: sessionMedia.socialKey })
		.from(sessionMedia)
		.where(or(inArray(sessionMedia.key, keys), inArray(sessionMedia.thumbKey, keys), inArray(sessionMedia.socialKey, keys)));
	return new Set(rows.flatMap((row) => [row.key, row.thumbKey, row.socialKey ?? ""]).filter((key) => keys.includes(key)));
}

/**
 * Deletes files nobody recorded: never one a photo still uses, whatever id or type the browser
 * named. Logs rather than fails when storage doesn't answer.
 */
async function discard(keys: string[], scope: string) {
	try {
		const kept = await referenced(keys);
		const orphans = keys.filter((key) => !kept.has(key));
		if (orphans.length) await deleteObjects(orphans);
	} catch (error) {
		logServerError(scope, error);
	}
}

/** Checks that a file is in storage as it was declared: there, of its type, not too big. Returns its size. */
async function uploaded(key: string, role: MediaRole, type: string): Promise<number> {
	const object = await readObject(key);
	if (!object) throw new Refused("The upload didn't finish. Try again.");
	if (object.type !== type || object.size > MEDIA_MAX_BYTES[role]) throw new Refused("This photo didn't upload as expected. Try again.");
	return object.size;
}

/** Signed links to upload one photo's files (ten minutes each, for exactly that type and size). */
export async function prepareMediaUploadAction(
	sessionId: string,
	files: UploadRequest[],
): Promise<{ data?: { id: string; uploads: { role: MediaRole; url: string }[] }; error?: string; ref?: string }> {
	await requireUser();
	const parsed = prepareUploadSchema.safeParse(files);
	if (!parsed.success) return { error: "Check the photo and try again." };
	for (const file of parsed.data) {
		const problem = uploadProblem(file);
		if (problem) return { error: problem };
	}
	try {
		await outdoorSession(sessionId);
		const id = randomUUID();
		const uploads = await Promise.all(
			parsed.data.map(async (file) => ({ role: file.role, url: await signUpload(mediaKey(sessionId, id, file.role, file.type), file.type, file.size) })),
		);
		return { data: { id, uploads } };
	} catch (error) {
		return failure(error, "Couldn't get the photo ready to upload", "Preparing a photo upload");
	}
}

/**
 * Records a photo whose three files are uploaded, at the end of her list. Adding several, the page
 * passes `rebuild: false` and calls `publishMediaAction` once at the end.
 */
export async function addMediaAction(sessionId: string, item: unknown, { rebuild = true }: { rebuild?: boolean } = {}): Promise<Result> {
	await requireUser();
	const parsed = addMediaSchema.safeParse(item);
	if (!parsed.success) return { error: "Check the photo and try again." };
	const { id, type, width, height, framing } = parsed.data;
	const keys = { main: mediaKey(sessionId, id, "main", type), thumb: mediaKey(sessionId, id, "thumb", type), social: mediaKey(sessionId, id, "social", "image/jpeg") };
	try {
		const session = await outdoorSession(sessionId);
		if ((await referenced(Object.values(keys))).size) return { error: "This photo is already in the list." };
		let bytes: number;
		try {
			const sizes = await Promise.all([uploaded(keys.main, "main", type), uploaded(keys.thumb, "thumb", type), uploaded(keys.social, "social", "image/jpeg")]);
			bytes = sizes.reduce((a, b) => a + b, 0);
		} catch (error) {
			if (error instanceof Refused) await discard(Object.values(keys), "Deleting a photo's refused files");
			throw error;
		}
		const added = await db.transaction(async (tx) => {
			await lockSession(tx, sessionId);
			const [already] = await tx.select({ id: sessionMedia.id }).from(sessionMedia).where(eq(sessionMedia.key, keys.main));
			if (already) return false;
			if ((await storageUsed(tx)) + bytes > STORAGE_BYTES) throw new Refused("FULL");
			const [{ last }] = await tx.select({ last: max(sessionMedia.position) }).from(sessionMedia).where(eq(sessionMedia.sessionId, sessionId));
			await tx.insert(sessionMedia).values({
				sessionId,
				kind: "photo",
				position: (last ?? -1) + 1,
				key: keys.main,
				thumbKey: keys.thumb,
				socialKey: keys.social,
				framing,
				width,
				height,
				bytes,
			});
			return true;
		});
		if (!added) return { error: "This photo is already in the list." };
		refresh(session);
		return rebuild ? { success: true, website: await website(session) } : { success: true };
	} catch (error) {
		if (error instanceof Refused && error.message === "FULL") {
			await discard(Object.values(keys), "Deleting a photo refused for lack of storage");
			return { error: "Storage is full (10 GB). Remove photos you no longer need." };
		}
		return failure(error, "Couldn't add the photo", "Adding a session photo");
	}
}

/** Asks the website to rebuild after she added several photos, when it shows the session. */
export async function publishMediaAction(sessionId: string): Promise<Result> {
	await requireUser();
	try {
		const session = await outdoorSession(sessionId);
		const outcome = await website(session);
		return outcome ? { success: true, website: outcome } : { success: true };
	} catch (error) {
		return failure(error, "Couldn't update the website", "Rebuilding the website after adding photos");
	}
}

/** Puts her photos in the order she dragged them into. The list must be the session's list as it is now. */
export async function reorderMediaAction(sessionId: string, ids: unknown): Promise<Result> {
	await requireUser();
	const parsed = reorderMediaSchema.safeParse(ids);
	if (!parsed.success) return { error: "Check the order and try again." };
	const order = parsed.data;
	try {
		const session = await outdoorSession(sessionId);
		await db.transaction(async (tx) => {
			await lockSession(tx, sessionId);
			const current = await tx.select({ id: sessionMedia.id }).from(sessionMedia).where(eq(sessionMedia.sessionId, sessionId));
			const known = new Set(current.map((row) => row.id));
			const same = order.length === known.size && new Set(order).size === order.length && order.every((id) => known.has(id));
			if (!same) throw new Refused("The list changed. Reload the page and try again.");
			for (const [position, id] of order.entries()) {
				await tx.update(sessionMedia).set({ position }).where(and(eq(sessionMedia.id, id), eq(sessionMedia.sessionId, sessionId)));
			}
		});
		refresh(session);
		return { success: true, website: await website(session) };
	} catch (error) {
		return failure(error, "Couldn't save the order", "Reordering session photos");
	}
}

async function mediaWithSession(mediaId: string): Promise<{ media: SessionMedia; session: StudioSession }> {
	const [row] = await db
		.select({ media: sessionMedia, session: studioSessions })
		.from(sessionMedia)
		.innerJoin(studioSessions, eq(studioSessions.id, sessionMedia.sessionId))
		.where(eq(sessionMedia.id, mediaId));
	if (!row) throw new Refused("This photo is no longer there.");
	return row;
}

/** Saves where she placed the Instagram frame, with the new 4:5 copy her browser made and uploaded. */
export async function reframeMediaAction(mediaId: string, change: unknown): Promise<Result> {
	await requireUser();
	const parsed = reframeMediaSchema.safeParse(change);
	if (!parsed.success) return { error: "Check the frame and try again." };
	try {
		const { media, session } = await mediaWithSession(mediaId);
		const socialKey = mediaKey(media.sessionId, parsed.data.id, "social", "image/jpeg");
		// A copy another photo records (or this one already has) isn't a new upload: never take it over.
		if ((await referenced([socialKey])).size) throw new Refused("This photo didn't upload as expected. Try again.");
		let size: number;
		try {
			size = await uploaded(socialKey, "social", "image/jpeg");
		} catch (error) {
			if (error instanceof Refused) await discard([socialKey], "Deleting a refused Instagram copy");
			throw error;
		}
		const old = await db.transaction(async (tx) => {
			const [row] = await tx.select().from(sessionMedia).where(eq(sessionMedia.id, mediaId)).for("update");
			if (!row) throw new Refused("This photo is no longer there.");
			const previous = row.socialKey ? await readObject(row.socialKey) : null;
			await tx
				.update(sessionMedia)
				.set({ socialKey, framing: parsed.data.framing, bytes: row.bytes - (previous?.size ?? 0) + size })
				.where(eq(sessionMedia.id, mediaId));
			return row.socialKey;
		});
		if (old && old !== socialKey) await discard([old], "Deleting a replaced Instagram copy");
		refresh(session);
		return { success: true };
	} catch (error) {
		return failure(error, "Couldn't save the frame", "Reframing a session photo");
	}
}

/** Removes a photo from the session, the website and storage. */
export async function removeMediaAction(mediaId: string): Promise<Result> {
	await requireUser();
	try {
		const { session } = await mediaWithSession(mediaId);
		const removed = await db.transaction(async (tx) => {
			await lockSession(tx, session.id);
			const [row] = await tx.delete(sessionMedia).where(eq(sessionMedia.id, mediaId)).returning();
			return row;
		});
		if (!removed) throw new Refused("This photo is no longer there.");
		await discard([removed.key, removed.thumbKey, ...(removed.socialKey ? [removed.socialKey] : [])], "Deleting a removed photo's files");
		refresh(session);
		return { success: true, website: await website(session) };
	} catch (error) {
		return failure(error, "Couldn't remove the photo", "Removing a session photo");
	}
}
