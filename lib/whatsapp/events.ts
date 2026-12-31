import { after } from "next/server";

import { phoneKey } from "@/lib/domain/requests/phone";
import { isStopWord } from "@/lib/domain/whatsapp/consent";
import { MESSAGE_COPY } from "@/lib/domain/whatsapp/copy";
import { advanceStatus, messageFailure } from "@/lib/domain/whatsapp/delivery";
import { withoutVisitorData } from "@/lib/errors/redact";
import { logServerError } from "@/lib/errors/server";
import { db } from "@/services/database";
import { whatsappMessages, whatsappPhones, whatsappSends, type WhatsappTemplate, whatsappTemplates } from "@/services/database/schema";
import { GraphError } from "@/services/meta/graph";
import { sendText, STOP_PAYLOAD } from "@/services/whatsapp/messages";
import { type WebhookEvent } from "@/services/whatsapp/webhook";

import { and, desc, eq, isNull, lt, or } from "drizzle-orm";

import { loadConnection, markConnectionChecked, markConnectionLapsed } from "./connection";
import { stopPhone } from "./consent";
import { settleTemplate } from "./send";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Long enough for the call in progress to save the id Meta just gave it. */
const OWN_SAVE_MS = 2000;

type Deps = { fetch?: typeof fetch; now?: Date; wait?: number };
type StatusEvent = Extract<WebhookEvent, { kind: "status" }>;

/** Returns false when no message of ours has this id. */
async function applyStatus(event: StatusEvent, now: Date): Promise<boolean> {
	const stopped = await db.transaction(async (tx) => {
		// Reports for one message can arrive together: the lock makes them queue.
		const [message] = await tx.select().from(whatsappMessages).where(eq(whatsappMessages.wamid, event.wamid)).for("update");
		if (!message) return null;
		const failure = event.status === "failed" ? messageFailure(event.errorCode) : null;
		const status = advanceStatus(message.status, failure?.status ?? event.status);
		if (status) {
			await tx
				.update(whatsappMessages)
				.set({ status, errorCode: event.errorCode ?? null, error: failure?.reason ?? null, updatedAt: now })
				.where(eq(whatsappMessages.id, message.id));
		}
		return { phoneKey: failure?.stopsPhone ? message.phoneKey : null };
	});
	if (stopped?.phoneKey) await stopPhone(stopped.phoneKey, now);
	return stopped !== null;
}

/** Meta's words for a decision; the events we don't list change nothing for us. */
const VERDICTS: Record<string, WhatsappTemplate["status"]> = {
	APPROVED: "approved",
	REINSTATED: "approved",
	REJECTED: "rejected",
	PAUSED: "paused",
	DISABLED: "disabled",
	PENDING_DELETION: "disabled",
	DELETED: "disabled",
};

/** Returns false when no wording of ours has this id. */
async function applyVerdict(event: Extract<WebhookEvent, { kind: "template" }>, now: Date): Promise<boolean> {
	const status = VERDICTS[event.event];
	if (!status) return true;
	const [template] = await db
		.update(whatsappTemplates)
		.set({ status, rejectedReason: event.reason, decidedAt: now })
		.where(eq(whatsappTemplates.metaId, event.metaId))
		.returning();
	// Writing to every phone takes longer than Meta waits for our answer.
	if (template) after(() => settleTemplate(template));
	return template !== undefined;
}

/** True while we're waiting for Meta to give a message or a wording its id. */
async function awaitingAnId(): Promise<boolean> {
	const [message] = await db
		.select({ id: whatsappMessages.id })
		.from(whatsappMessages)
		.where(and(eq(whatsappMessages.status, "sending"), isNull(whatsappMessages.wamid)))
		.limit(1);
	if (message) return true;
	const [template] = await db
		.select({ id: whatsappTemplates.id })
		.from(whatsappTemplates)
		.where(and(eq(whatsappTemplates.status, "pending"), isNull(whatsappTemplates.metaId)))
		.limit(1);
	return template !== undefined;
}

/** The phone one of our messages went to. */
async function phoneOf(wamid: string | undefined): Promise<string | null> {
	if (!wamid) return null;
	const [message] = await db.select({ phoneKey: whatsappMessages.phoneKey }).from(whatsappMessages).where(eq(whatsappMessages.wamid, wamid));
	return message?.phoneKey ?? null;
}

/** The language of the last message this phone got, so the answer matches it. */
async function lastLanguage(key: string) {
	const [last] = await db
		.select({ language: whatsappTemplates.language })
		.from(whatsappMessages)
		.innerJoin(whatsappSends, eq(whatsappMessages.sendId, whatsappSends.id))
		.innerJoin(whatsappTemplates, eq(whatsappSends.templateId, whatsappTemplates.id))
		.where(eq(whatsappMessages.phoneKey, key))
		.orderBy(desc(whatsappSends.createdAt))
		.limit(1);
	return last?.language ?? "fr";
}

/**
 * Nobody reads the announcements number, so it points people to Ouarda's own,
 * once a day at most. On her own number she answers herself.
 */
async function autoReply(key: string, now: Date, deps: Deps): Promise<void> {
	const connection = await loadConnection();
	if (connection?.mode !== "second_number" || !connection.replyPhone || connection.brokenAt) return;

	// Claimed before sending, so two questions at once get one answer.
	const [claimed] = await db
		.insert(whatsappPhones)
		.values({ phoneKey: key, autoReplyAt: now, updatedAt: now })
		.onConflictDoUpdate({
			target: whatsappPhones.phoneKey,
			set: { autoReplyAt: now, updatedAt: now },
			setWhere: or(isNull(whatsappPhones.autoReplyAt), lt(whatsappPhones.autoReplyAt, new Date(now.getTime() - DAY_MS))),
		})
		.returning({ phoneKey: whatsappPhones.phoneKey });
	if (!claimed) return;

	const url = `https://wa.me/${connection.replyPhone.replace(/\D/g, "")}`;
	try {
		await sendText(connection, { to: key, body: MESSAGE_COPY[await lastLanguage(key)].autoReply(url) }, deps);
	} catch (error) {
		// Without an answer from Meta it may have gone out, so the day stays used.
		if (!(error instanceof GraphError && error.kind === "unavailable")) {
			await db.update(whatsappPhones).set({ autoReplyAt: null }).where(eq(whatsappPhones.phoneKey, key));
		}
		if (error instanceof GraphError && error.kind === "lapsed") await markConnectionLapsed();
		throw error;
	}
}

// Offboarded: her number moved to a new phone. Meta usually takes it back by itself, and says so.
const DISCONNECTED = new Set(["PARTNER_REMOVED", "PARTNER_APP_UNINSTALLED", "ACCOUNT_DELETED", "ACCOUNT_OFFBOARDED"]);

/** Returns false when the event is about something we don't have, or don't have yet. */
async function applyEvent(event: WebhookEvent, now: Date, deps: Deps): Promise<boolean> {
	switch (event.kind) {
		case "status":
			return applyStatus(event, now);
		case "template":
			return applyVerdict(event, now);
		case "category":
			await db.update(whatsappTemplates).set({ category: event.category }).where(eq(whatsappTemplates.metaId, event.metaId));
			return true;
		case "button":
		case "text": {
			const key = event.from === null ? null : phoneKey(event.from);
			if (event.kind === "button" ? event.payload === STOP_PAYLOAD : isStopWord(event.body)) {
				// Some countries' numbers come back written another way than the one we
				// wrote to, so the phone that got the message they answer stops too.
				for (const one of new Set([key, await phoneOf(event.replyTo)])) if (one) await stopPhone(one, now);
			} else if (event.kind === "text" && key) {
				// A failed answer is not worth asking Meta to send the webhook again.
				await autoReply(key, now, deps).catch((error) =>
					logServerError("Answering for the announcements number", withoutVisitorData(error)),
				);
			}
			return true;
		}
		case "account":
			if (DISCONNECTED.has(event.event) || event.event.includes("DISCONNECTED")) await markConnectionLapsed();
			else if (event.event === "ACCOUNT_RECONNECTED") await markConnectionChecked();
			return true;
	}
}

/**
 * Applies what Meta reports. Every step can run twice without harm. It throws
 * when something couldn't be saved, so the route can ask Meta to send it again:
 * a Stop must not be lost to a database outage.
 */
export async function handleWebhookEvents(events: WebhookEvent[], deps: Deps = {}): Promise<void> {
	const now = deps.now ?? new Date();
	const errors: unknown[] = [];

	const applyAll = async (batch: WebhookEvent[]) => {
		const unknown: WebhookEvent[] = [];
		for (const event of batch) {
			await applyEvent(event, now, deps).then(
				(known) => void (known || unknown.push(event)),
				(error) => void errors.push(error),
			);
		}
		return unknown;
	};

	// Meta can report on a message before our own send has saved its id. Those
	// wait a moment and are looked up once more; the rest aren't ours.
	const early = await applyAll(events);
	if (early.length) {
		if (await awaitingAnId()) await new Promise((resolve) => setTimeout(resolve, deps.wait ?? OWN_SAVE_MS));
		await applyAll(early);
	}
	if (errors.length) throw errors[0];
}
