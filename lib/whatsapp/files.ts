// The attachment of a message: from her phone in parts, checked, then handed
// to Meta once for everyone. Meta keeps its copy for 30 days, and so do we:
// the bytes serve again for a new wording, another number or "Use again".

import { ATTACHMENT_PROBLEM, fileName, inspectFile, partsOf } from "@/lib/domain/whatsapp/attachment";
import { db } from "@/services/database";
import { type WhatsappFile, whatsappFileParts, whatsappFiles, whatsappSends } from "@/services/database/schema";
import { GraphError } from "@/services/meta/graph";
import { type MediaFile, uploadMedia } from "@/services/whatsapp/media";
import { type WaCredentials } from "@/services/whatsapp/templates";

import { and, asc, eq, lt, notExists, or, sql } from "drizzle-orm";

import { Refused } from "./refused";

type Deps = { fetch?: typeof fetch };

const DAY_MS = 24 * 60 * 60 * 1000;
/** Meta forgets a file after 30 days: it gets a fresh copy a little before. */
const MEDIA_DAYS = 25;
const KEPT_DAYS = 30;
/** All the bytes kept together: a third of the free database, which bookings and clients share. */
export const KEPT_BYTES = 150 * 1024 * 1024;

const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS);

/** Neither Meta nor we have the file any more. */
export class FileGone extends Error {
	readonly name = "FileGone";
}

/**
 * Keeps one part. Sent again after a lost answer, it replaces the first.
 * Throws `Refused` when attachments already fill their share of the database.
 */
export async function savePart(fileId: string, part: number, data: Buffer): Promise<void> {
	const [{ kept }] = await db.select({ kept: sql<number>`coalesce(sum(octet_length(${whatsappFileParts.data})), 0)::float8` }).from(whatsappFileParts);
	if (kept + data.length > KEPT_BYTES) {
		throw new Refused("There's no room for more attachments: old ones are deleted after 30 days. Pick a smaller file, or send the message without one.");
	}
	await db
		.insert(whatsappFileParts)
		.values({ fileId, part, data })
		.onConflictDoUpdate({ target: [whatsappFileParts.fileId, whatsappFileParts.part], set: { data, createdAt: new Date() } });
}

async function readParts(fileId: string): Promise<Buffer[]> {
	const parts = await db
		.select({ data: whatsappFileParts.data })
		.from(whatsappFileParts)
		.where(eq(whatsappFileParts.fileId, fileId))
		.orderBy(asc(whatsappFileParts.part));
	return parts.map((part) => part.data);
}

/** The file as Meta takes it. Throws `FileGone` once we've let go of its bytes. */
export async function readFile(file: WhatsappFile): Promise<MediaFile> {
	const bytes = Buffer.concat(await readParts(file.id));
	if (bytes.length !== file.size) throw new FileGone();
	return { bytes, mime: file.mime, name: file.name };
}

export async function loadFile(fileId: string): Promise<WhatsappFile | null> {
	const [file] = await db.select().from(whatsappFiles).where(eq(whatsappFiles.id, fileId));
	return file ?? null;
}

/** Whether the file can still go with a message: its bytes are here. */
export async function isKept(fileId: string): Promise<boolean> {
	const [part] = await db
		.select({ part: whatsappFileParts.part })
		.from(whatsappFileParts)
		.where(eq(whatsappFileParts.fileId, fileId))
		.limit(1);
	return part !== undefined;
}

/**
 * Every part has been sent: checks what the bytes really are and hands the
 * file to Meta. Throws `Refused` with words for her when it can't be used.
 */
export async function finishFile(
	fileId: string,
	facts: { name: string; size: number; thumb: Buffer | null },
	creds: WaCredentials,
	deps: Deps = {},
): Promise<WhatsappFile> {
	// Asked again after a lost answer.
	const already = await loadFile(fileId);
	if (already) return already;

	const parts = await readParts(fileId);
	const bytes = Buffer.concat(parts);
	if (parts.length !== partsOf(facts.size) || bytes.length !== facts.size) {
		throw new Refused("Part of the file didn't arrive. Attach it again.");
	}
	const found = inspectFile(bytes);
	if ("problem" in found) throw new Refused(ATTACHMENT_PROBLEM[found.problem]);

	const file = { ...found, name: fileName(facts.name, found.kind), size: facts.size };
	const { mediaId } = await uploadMedia(creds, { bytes, mime: file.mime, name: file.name }, deps).catch((error: unknown) => {
		if (error instanceof GraphError && error.kind === "refused") throw new Refused("WhatsApp can't read this file. Try another one.");
		throw error;
	});
	const [saved] = await db
		.insert(whatsappFiles)
		.values({ id: fileId, ...file, thumb: facts.thumb, mediaId, mediaPhoneId: creds.phoneNumberId, mediaAt: new Date() })
		.onConflictDoNothing()
		.returning();
	return saved ?? (await loadFile(fileId))!;
}

/** Meta's id for the file, for the number that sends now. Uploaded again when it's old or was for another number. */
export async function mediaFor(creds: WaCredentials, file: WhatsappFile, deps: Deps = {}): Promise<string> {
	const fresh = file.mediaAt > daysBefore(new Date(), MEDIA_DAYS);
	if (fresh && file.mediaPhoneId === creds.phoneNumberId) return file.mediaId;
	const { mediaId } = await uploadMedia(creds, await readFile(file), deps);
	await db
		.update(whatsappFiles)
		.set({ mediaId, mediaPhoneId: creds.phoneNumberId, mediaAt: new Date() })
		.where(eq(whatsappFiles.id, file.id));
	return mediaId;
}

/** Lets go of what was attached but never sent, uploads left halfway, and bytes Meta has forgotten too. */
export async function dropOldFiles(now: Date = new Date()): Promise<void> {
	const yesterday = daysBefore(now, 1);
	const sent = db.select({ id: whatsappSends.id }).from(whatsappSends).where(eq(whatsappSends.fileId, whatsappFiles.id));
	await db.delete(whatsappFiles).where(and(lt(whatsappFiles.createdAt, yesterday), notExists(sent)));
	const file = db.select({ id: whatsappFiles.id }).from(whatsappFiles).where(eq(whatsappFiles.id, whatsappFileParts.fileId));
	await db
		.delete(whatsappFileParts)
		.where(
			or(
				lt(whatsappFileParts.createdAt, daysBefore(now, KEPT_DAYS)),
				and(lt(whatsappFileParts.createdAt, yesterday), notExists(file)),
			),
		);
}
