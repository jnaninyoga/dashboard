import { requireUser } from "@/lib/auth/require-user";
import { inspectFile, MAX_FILE_BYTES, PART_BYTES, partsOf } from "@/lib/domain/whatsapp/attachment";
import { GRAPH_PROBLEM } from "@/lib/domain/whatsapp/delivery";
import { withoutVisitorData } from "@/lib/errors/redact";
import { logServerError } from "@/lib/errors/server";
import { loadConnection, markConnectionLapsed } from "@/lib/whatsapp/connection";
import { finishFile, loadFile, savePart } from "@/lib/whatsapp/files";
import { Refused } from "@/lib/whatsapp/refused";
import { GraphError } from "@/services/meta/graph";

import { z } from "zod";

/**
 * A message's attachment, sent in parts because the server takes 4.5 MB at
 * once: PUT each part, then POST to check the whole and hand it to WhatsApp.
 * GET is its small picture. A route rather than an action, because actions of
 * one page run one after another: an upload would hold up the rest of the form.
 */
export const dynamic = "force-dynamic";
/** Long enough to hand a 16 MB video to Meta. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/** The small picture: at most 300 KB, as text. */
const facts = z.object({
	name: z.string().max(500),
	size: z.number().int().min(1).max(MAX_FILE_BYTES),
	thumb: z.base64().max(400_000).nullable(),
});

const say = (error: string, status: number, ref?: string) => Response.json({ error, ref }, { status });
const NOT_A_FILE = "This file can't be attached. Pick it again.";

async function fileId({ params }: Context): Promise<string | null> {
	const { id } = await params;
	return z.uuid().safeParse(id).success ? id : null;
}

export async function PUT(request: Request, context: Context) {
	await requireUser();
	const id = await fileId(context);
	const part = Number(new URL(request.url).searchParams.get("part") ?? NaN);
	if (!id || !Number.isInteger(part) || part < 0 || part >= partsOf(MAX_FILE_BYTES)) return say(NOT_A_FILE, 400);
	try {
		const data = Buffer.from(await request.arrayBuffer());
		if (!data.length || data.length > PART_BYTES) return say(NOT_A_FILE, 413);
		await savePart(id, part, data);
		return Response.json({ ok: true });
	} catch (error) {
		if (error instanceof Refused) return say(error.message, 422);
		return say("Couldn't upload the file", 500, logServerError("Saving part of an attachment", withoutVisitorData(error)));
	}
}

export async function POST(request: Request, context: Context) {
	await requireUser();
	const id = await fileId(context);
	const parsed = facts.safeParse(await request.json().catch(() => null));
	if (!id || !parsed.success) return say(NOT_A_FILE, 400);
	const { name, size, thumb } = parsed.data;
	const picture = thumb ? Buffer.from(thumb, "base64") : null;
	const kind = picture ? inspectFile(picture) : null;
	if (kind && !("mime" in kind && kind.mime === "image/jpeg")) return say(NOT_A_FILE, 400);
	try {
		const connection = await loadConnection();
		if (!connection || connection.brokenAt) return say("Connect WhatsApp in Settings first.", 409);
		await finishFile(id, { name, size, thumb: picture }, connection);
		return Response.json({ ok: true });
	} catch (error) {
		if (error instanceof Refused) return say(error.message, 422);
		const ref = logServerError("Handing an attachment to WhatsApp", withoutVisitorData(error));
		if (!(error instanceof GraphError)) return say("Couldn't upload the file", 500, ref);
		if (error.kind === "lapsed" || error.kind === "permission") await markConnectionLapsed();
		return say(GRAPH_PROBLEM[error.kind], 502, ref);
	}
}

export async function GET(_: Request, context: Context) {
	await requireUser();
	const id = await fileId(context);
	const file = id ? await loadFile(id) : null;
	if (!file?.thumb) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
	return new Response(new Uint8Array(file.thumb), {
		headers: {
			"Content-Type": "image/jpeg",
			"Cache-Control": "private, max-age=31536000, immutable",
			"X-Content-Type-Options": "nosniff",
		},
	});
}
