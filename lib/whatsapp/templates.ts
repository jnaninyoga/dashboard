import { type Language, MESSAGE_COPY } from "@/lib/domain/whatsapp/copy";
import { templateRefusal } from "@/lib/domain/whatsapp/delivery";
import { FIELDS } from "@/lib/domain/whatsapp/fields";
import { fieldsUsed } from "@/lib/domain/whatsapp/text";
import { templateButtons, templateFingerprint, templateName } from "@/lib/domain/whatsapp/wording";
import { db } from "@/services/database";
import { type WhatsappTemplate, whatsappTemplates } from "@/services/database/schema";
import { createTemplate, findTemplate } from "@/services/whatsapp/templates";

import { eq } from "drizzle-orm";

import { type WhatsappConnection } from "./connection";

type Deps = { fetch?: typeof fetch };

/** Something she can act on: the message is written for her. */
export class Refused extends Error {
	readonly name = "Refused";
}

/** After this long without Meta's id, whoever was submitting it has died. */
const HALF_MADE_MS = 2 * 60 * 1000;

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
	{ body, language }: { body: string; language: Language },
	deps: Deps = {},
): Promise<WhatsappTemplate> {
	const { footer } = MESSAGE_COPY[language];
	const fingerprint = templateFingerprint({ wabaId: conn.wabaId, body, language, footer, buttons: templateButtons(conn, language) });

	const [created] = await db
		.insert(whatsappTemplates)
		.values({ body, language, fingerprint, metaName: templateName(fingerprint), status: "pending" })
		.onConflictDoNothing()
		.returning();
	if (created) {
		try {
			return usable(await submitTemplate(conn, created, deps));
		} catch (error) {
			if (!(error instanceof Refused)) await db.delete(whatsappTemplates).where(eq(whatsappTemplates.id, created.id));
			throw error;
		}
	}

	const [existing] = await db.select().from(whatsappTemplates).where(eq(whatsappTemplates.fingerprint, fingerprint));
	const halfMade = !existing.metaId && Date.now() - existing.createdAt.getTime() > HALF_MADE_MS;
	return usable(halfMade ? await submitTemplate(conn, existing, deps) : existing);
}
