// An outdoor session's photos, read for its page and the website. A plain server module.
import { type MediaItem } from "@/lib/domain/events/media";
import { mediaUrl } from "@/lib/media/r2";
import { db } from "@/services/database";
import { type SessionMedia, sessionMedia } from "@/services/database/schema";

import { asc, inArray, sum } from "drizzle-orm";

export function toMediaItem(row: SessionMedia): MediaItem {
	return {
		id: row.id,
		kind: row.kind,
		position: row.position,
		url: mediaUrl(row.key),
		thumbUrl: mediaUrl(row.thumbKey),
		socialUrl: row.socialKey ? mediaUrl(row.socialKey) : null,
		framing: row.framing,
		width: row.width,
		height: row.height,
		bytes: row.bytes,
		durationMs: row.durationMs,
		createdAt: row.createdAt,
	};
}

/** Each session's photos in her order, for a list of sessions. */
export async function mediaBySession(sessionIds: string[]): Promise<Map<string, MediaItem[]>> {
	if (!sessionIds.length) return new Map();
	const rows = await db
		.select()
		.from(sessionMedia)
		.where(inArray(sessionMedia.sessionId, sessionIds))
		.orderBy(asc(sessionMedia.position), asc(sessionMedia.createdAt));
	const bySession = new Map<string, MediaItem[]>();
	for (const row of rows) {
		const list = bySession.get(row.sessionId);
		if (list) list.push(toMediaItem(row));
		else bySession.set(row.sessionId, [toMediaItem(row)]);
	}
	return bySession;
}

/** Bytes stored for every session, for the storage line and the 10 GB limit. */
export async function storageUsed(tx: Pick<typeof db, "select"> = db): Promise<number> {
	const [row] = await tx.select({ bytes: sum(sessionMedia.bytes) }).from(sessionMedia);
	return Number(row?.bytes ?? 0);
}
