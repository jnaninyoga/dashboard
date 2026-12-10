import { requireUser } from "@/lib/auth/require-user";
import { db } from "@/services/database";
import { participantWords, studioSessions } from "@/services/database/schema";

import { and, eq } from "drizzle-orm";

/** The photo with participants' words inside the dashboard, whether the website shows it or not. Signed-in only, like every page. */
export async function GET(_request: Request, ctx: { params: Promise<{ eventId: string; wordsId: string }> }) {
	await requireUser();
	const { eventId, wordsId } = await ctx.params;
	if (!/^[0-9a-f-]{36}$/.test(wordsId)) return new Response(null, { status: 404 });
	const [row] = await db
		.select({ mime: participantWords.photoMime, data: participantWords.photo })
		.from(participantWords)
		.innerJoin(studioSessions, eq(studioSessions.id, participantWords.sessionId))
		.where(and(eq(participantWords.id, wordsId), eq(studioSessions.googleEventId, eventId)));
	if (!row?.data || !row.mime) return new Response(null, { status: 404 });
	return new Response(new Uint8Array(row.data), { headers: { "Content-Type": row.mime, "Cache-Control": "private, max-age=3600" } });
}
