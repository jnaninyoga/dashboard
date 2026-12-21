import { phoneKey } from "@/lib/domain/requests/phone";
import { isStopWord } from "@/lib/domain/whatsapp/consent";
import { MESSAGE_COPY } from "@/lib/domain/whatsapp/copy";
import { advanceStatus, messageFailure } from "@/lib/domain/whatsapp/delivery";
import { withoutVisitorData } from "@/lib/errors/redact";
import { logServerError } from "@/lib/errors/server";
import { db } from "@/services/database";
import { whatsappMessages, whatsappPhones, whatsappSends, whatsappTemplates } from "@/services/database/schema";
import { GraphError } from "@/services/meta/graph";
import { sendText, STOP_PAYLOAD } from "@/services/whatsapp/messages";
import { type WebhookEvent } from "@/services/whatsapp/webhook";

import { and, desc, eq, isNull, lt, or } from "drizzle-orm";

import { loadConnection, markConnectionLapsed } from "./connection";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Long enough for the send in progress to save the id Meta just gave it. */
const OWN_SAVE_MS = 2000;

type Deps = { fetch?: typeof fetch; now?: Date; wait?: number };
type StatusEvent = Extract<WebhookEvent, { kind: "status" }>;

async function stopPhone(key: string, now: Date): Promise<void> {
	await db
		.insert(whatsappPhones)
		.values({ phoneKey: key, stopAt: now, updatedAt: now })
		.onConflictDoUpdate({ target: whatsappPhones.phoneKey, set: { stopAt: now, updatedAt: now } });
}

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

/**
 * Meta can report on a message before our own send has saved its id. Those
 * wait a moment and are looked up once more; the rest aren't ours to track.
 */
async function applyEarlyStatuses(events: StatusEvent[], now: Date, wait: number): Promise<void> {
	const [sending] = await db
		.select({ id: whatsappMessages.id })
		.from(whatsappMessages)
		.where(and(eq(whatsappMessages.status, "sending"), isNull(whatsappMessages.wamid)))
		.limit(1);
	if (sending) await new Promise((resolve) => setTimeout(resolve, wait));
	for (const event of events) await applyStatus(event, now);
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

const DISCONNECTED = new Set(["PARTNER_REMOVED", "PARTNER_APP_UNINSTALLED", "ACCOUNT_DELETED"]);

async function applyEvent(event: Exclude<WebhookEvent, StatusEvent>, now: Date, deps: Deps): Promise<void> {
	switch (event.kind) {
		case "button":
		case "text": {
			const key = phoneKey(event.from);
			if (!key) return;
			if (event.kind === "button" ? event.payload === STOP_PAYLOAD : isStopWord(event.body)) return stopPhone(key, now);
			if (event.kind === "button") return;
			// A failed answer is not worth asking Meta to send the webhook again.
			return autoReply(key, now, deps).catch((error) => void logServerError("Answering for the announcements number", withoutVisitorData(error)));
		}
		case "account":
			if (DISCONNECTED.has(event.event) || event.event.includes("DISCONNECTED")) await markConnectionLapsed();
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
	const early: StatusEvent[] = [];
	const attempt = (work: Promise<void>) => work.catch((error) => void errors.push(error));

	for (const event of events) {
		if (event.kind === "status") {
			await attempt(applyStatus(event, now).then((known) => void (known || early.push(event))));
		} else {
			await attempt(applyEvent(event, now, deps));
		}
	}
	if (early.length) await attempt(applyEarlyStatuses(early, now, deps.wait ?? OWN_SAVE_MS));
	if (errors.length) throw errors[0];
}
