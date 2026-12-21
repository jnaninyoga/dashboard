import { type Language, MESSAGE_COPY } from "@/lib/domain/whatsapp/copy";
import { templateRefusal } from "@/lib/domain/whatsapp/delivery";
import { FIELDS } from "@/lib/domain/whatsapp/fields";
import { fieldsUsed } from "@/lib/domain/whatsapp/text";
import { templateButtons, templateFingerprint, templateName } from "@/lib/domain/whatsapp/wording";
import { db } from "@/services/database";
import { type WhatsappFile, type WhatsappTemplate, whatsappTemplates } from "@/services/database/schema";
import { uploadSample } from "@/services/whatsapp/media";
import { createTemplate, findTemplate } from "@/services/whatsapp/templates";

import { eq } from "drizzle-orm";

import { type WhatsappConnection } from "./connection";
import { FileGone, loadFile, readFile } from "./files";
import { Refused } from "./refused";

type Deps = { fetch?: typeof fetch };

/** After this long without Meta's id, whoever was submitting it has died. */
const HALF_MADE_MS = 2 * 60 * 1000;

/** The example Meta reviews a wording with an attachment by: the first file she sent with it. */
async function headerOf(conn: WhatsappConnection, row: WhatsappTemplate, deps: Deps) {
	if (!row.header) return undefined;
	const file = row.fileId ? await loadFile(row.fileId) : null;
	const sample = file
		? await readFile(file).catch((error: unknown) => {
				if (error instanceof FileGone) return null;
				throw error;
			})
		: null;
	if (!sample) throw new Refused("The attachment is no longer kept. Attach it again.");
	return { kind: row.header, ...(await uploadSample(conn.token, sample, deps)) };
}

/** Submits a row's wording to Meta and stores what Meta says. */
export async function submitTemplate(conn: WhatsappConnection, row: WhatsappTemplate, deps: Deps = {}): Promise<WhatsappTemplate> {
	const examples = Object.fromEntries(fieldsUsed(row.body).map((key) => [key, FIELDS.find((field) => field.key === key)!.example]));
	const draft = {
		name: row.metaName,
		language: row.language,
		body: row.body,
		examples,
		footer: MESSAGE_COPY[row.language].footer,
		buttons: templateButtons(conn, row.language),
		header: await headerOf(conn, row, deps),
	};
	const made = await createTemplate(conn, draft, deps).catch(async (error: unknown) => {
		// Meta may have taken it and the answer got lost, now or on an earlier try.
		const known = await findTemplate(conn, row.metaName, row.language, deps).catch(() => null);
		if (known) return known;
		throw error;
	});
	const [saved] = await db
		.update(whatsappTemplates)
		.set({ metaId: made.id, status: made.status, category: made.category, decidedAt: made.status === "pending" ? null : new Date() })
		.where(eq(whatsappTemplates.id, row.id))
		.returning();
	return saved;
}

function usable(row: WhatsappTemplate): WhatsappTemplate {
	switch (row.status) {
		case "rejected":
			throw new Refused(templateRefusal(row.rejectedReason));
		case "paused":
		case "disabled":
			throw new Refused("WhatsApp stopped this wording, usually because people blocked or reported it. Change the text to send it.");
		default:
			return row;
	}
}

/**
 * The reviewed wording for a text, submitted now if it's new. It comes back
 * approved, or pending until Meta decides. Throws `Refused` when Meta already
 * turned it down.
 */
export async function ensureTemplate(
	conn: WhatsappConnection,
	{ body, language, file = null }: { body: string; language: Language; file?: WhatsappFile | null },
	deps: Deps = {},
): Promise<WhatsappTemplate> {
	const { footer } = MESSAGE_COPY[language];
	const header = file?.kind ?? null;
	const buttons = templateButtons(conn, language);
	const fingerprint = templateFingerprint({ wabaId: conn.wabaId, body, language, footer, buttons, header });

	const [created] = await db
		.insert(whatsappTemplates)
		.values({ body, language, header, fileId: file?.id, fingerprint, metaName: templateName(fingerprint), status: "pending" })
		.onConflictDoNothing()
		.returning();
	if (created) {
		const submitted = await submitTemplate(conn, created, deps).catch(async (error: unknown) => {
			await db.delete(whatsappTemplates).where(eq(whatsappTemplates.id, created.id));
			throw error;
		});
		return usable(submitted);
	}

	const [existing] = await db.select().from(whatsappTemplates).where(eq(whatsappTemplates.fingerprint, fingerprint));
	const halfMade = !existing.metaId && Date.now() - existing.createdAt.getTime() > HALF_MADE_MS;
	// The first example may be gone since: this file is as good.
	return usable(halfMade ? await submitTemplate(conn, { ...existing, fileId: file?.id ?? null }, deps) : existing);
}
