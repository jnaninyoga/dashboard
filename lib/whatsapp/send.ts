// Sending a message to its phones, and what happens when Meta decides on a
// wording. Everything here can stop halfway and be started again: a phone is
// claimed before it's written to, and never written to twice.

import { consentState } from "@/lib/domain/whatsapp/consent";
import { messageFailure, templateRefusal } from "@/lib/domain/whatsapp/delivery";
import { type Unasked, whenUnasked } from "@/lib/domain/whatsapp/hours";
import { whatsappPushPayload } from "@/lib/domain/whatsapp/notice";
import { HELD } from "@/lib/domain/whatsapp/state";
import { fieldsUsed } from "@/lib/domain/whatsapp/text";
import { withoutVisitorData } from "@/lib/errors/redact";
import { logServerError } from "@/lib/errors/server";
import { sendPush } from "@/lib/notifications/push";
import { db } from "@/services/database";
import {
	type WhatsappFile,
	whatsappFiles,
	type WhatsappMessage,
	whatsappMessages,
	whatsappPhones,
	whatsappSends,
	type WhatsappTemplate,
	whatsappTemplates,
} from "@/services/database/schema";
import { GraphError } from "@/services/meta/graph";
import { type MessageHeader, sendTemplate } from "@/services/whatsapp/messages";
import { readTemplate } from "@/services/whatsapp/templates";

import { and, count, eq, inArray, isNull, lt, ne, notExists, or } from "drizzle-orm";

import { loadConnection, markConnectionLapsed, type WhatsappConnection } from "./connection";
import { stopPhone } from "./consent";
import { dropOldFiles, FileGone, mediaFor } from "./files";
import { submitTemplate } from "./templates";

type Deps = { fetch?: typeof fetch; batch?: number };

/** How many phones are written to at the same time. */
const BATCH = 10;
/** No batch follows another sooner: WhatsApp allows her own number 20 messages a second. */
const PACE_MS = 600;
/** After this long, whoever was writing to a phone has died without saying how it went. */
const HALFWAY_MS = 10 * 60 * 1000;
/** Meta's verdict arrives by webhook; after this long we ask. */
const VERDICT_MS = 5 * 60 * 1000;

const NOT_CONFIRMED = "Not confirmed: check in WhatsApp whether it arrived.";

/** Why a send stopped with phones left: the rest waits until someone resumes it. */
export type Paused = "lapsed" | "blocked" | "limit" | "locked";
const PAUSED: Record<Paused, string> = {
	lapsed: "WhatsApp needs reconnecting, in Settings. The phones left are kept.",
	blocked: "WhatsApp restricted the account. Open WhatsApp Business to see why. The phones left are kept.",
	limit: "WhatsApp asked to slow down. The phones left are kept: resume in a while.",
	locked: "It was started outside the live dashboard, where only test phones get messages. The phones left are kept: resume it here.",
};
/** The same words for a send that stopped on a day that has passed. */
const PAUSED_OLD = "You wrote it more than a day ago. The phones left are kept: resume it if it's still right.";

export type Delivery = { sent: number; failed: number; left: number; stopped: Paused | null };

/** What an error says about the whole send, or null when it's only about one phone. */
function pauseFor(error: GraphError): Paused | null {
	if (error.kind === "lapsed" || error.kind === "permission") return "lapsed";
	if (error.kind === "blocked") return "blocked";
	// Our own lock, not Meta: this isn't production, and the phone isn't a test one.
	if (error.kind === "refused" && error.code === undefined) return "locked";
	// 131056 is one phone being written to too often.
	return error.kind === "limit" && error.code !== 131056 ? "limit" : null;
}

/** Takes the next phones for this run. Two runs at once never take the same one. */
function claim(sendId: string, batch: number): Promise<WhatsappMessage[]> {
	return db.transaction(async (tx) => {
		const next = await tx
			.select({ id: whatsappMessages.id })
			.from(whatsappMessages)
			.where(and(eq(whatsappMessages.sendId, sendId), eq(whatsappMessages.status, "queued")))
			.orderBy(whatsappMessages.id)
			.limit(batch)
			.for("update", { skipLocked: true });
		if (!next.length) return [];
		return tx
			.update(whatsappMessages)
			.set({ status: "sending", updatedAt: new Date() })
			.where(
				inArray(
					whatsappMessages.id,
					next.map((message) => message.id),
				),
			)
			.returning();
	});
}

async function deliverOne(
	connection: WhatsappConnection,
	template: WhatsappTemplate,
	message: WhatsappMessage,
	header: MessageHeader | undefined,
	agreed: boolean,
	deps: Deps,
): Promise<"sent" | "failed" | Paused> {
	const save = (set: Partial<typeof whatsappMessages.$inferInsert>) =>
		db
			.update(whatsappMessages)
			.set({ ...set, updatedAt: new Date() })
			.where(and(eq(whatsappMessages.id, message.id), eq(whatsappMessages.status, "sending")));

	if (!agreed) {
		await save({ status: "failed", error: "They asked to stop, or their agreement was removed, before it was sent." });
		return "failed";
	}

	// Meta refuses a value the wording doesn't use.
	const fields = Object.fromEntries(fieldsUsed(template.body).map((key) => [key, message.fields[key] ?? ""]));
	let wamid: string;
	try {
		({ wamid } = await sendTemplate(
			connection,
			{ to: message.phoneKey, template: template.metaName, language: template.language, fields, header },
			deps,
		));
	} catch (error) {
		if (!(error instanceof GraphError)) {
			// Ours, before Meta was asked: the phone can be tried again.
			await save({ status: "queued" });
			throw error;
		}
		const paused = pauseFor(error);
		if (paused) {
			await save({ status: "queued" });
			return paused;
		}
		if (error.code === undefined) {
			// Without an answer it may have gone out: trying again could write to them twice.
			await save({ status: "failed", error: NOT_CONFIRMED });
			return "failed";
		}
		const failure = messageFailure(error.code);
		await save({ status: failure.status, errorCode: error.code, error: failure.reason });
		if (failure.stopsPhone) await stopPhone(message.phoneKey);
		return "failed";
	}
	await save({ status: "sent", wamid });
	return "sent";
}

async function notify(payload: Parameters<typeof whatsappPushPayload>[0]): Promise<void> {
	await sendPush(whatsappPushPayload(payload)).catch((error) => logServerError("Notifying about a WhatsApp message", error));
}

/** Remembers why sends stopped or wait, and tells her once: the same reason again is no news. */
async function explain(ids: string[], status: "sending" | "waiting_approval", reason: string): Promise<void> {
	if (!ids.length) return;
	const news = await db
		.update(whatsappSends)
		.set({ refusedReason: reason })
		.where(
			and(
				inArray(whatsappSends.id, ids),
				eq(whatsappSends.status, status),
				or(isNull(whatsappSends.refusedReason), ne(whatsappSends.refusedReason, reason)),
			),
		)
		.returning({ id: whatsappSends.id });
	for (const { id } of news) await notify({ id, status: status === "sending" ? "paused" : "held", reason });
}

const unfinished = (sendId: string) =>
	and(eq(whatsappMessages.sendId, sendId), inArray(whatsappMessages.status, ["queued", "sending"]));

/** Closes a send once no phone is left, and tells her once. */
async function finishSend(sendId: string): Promise<void> {
	const [done] = await db
		.update(whatsappSends)
		.set({ status: "sent", sentAt: new Date(), refusedReason: null })
		.where(
			and(
				eq(whatsappSends.id, sendId),
				eq(whatsappSends.status, "sending"),
				notExists(db.select({ id: whatsappMessages.id }).from(whatsappMessages).where(unfinished(sendId))),
			),
		)
		.returning({ id: whatsappSends.id });
	if (!done) return;
	const tally = await db
		.select({ status: whatsappMessages.status, n: count() })
		.from(whatsappMessages)
		.where(eq(whatsappMessages.sendId, sendId))
		.groupBy(whatsappMessages.status);
	const failed = tally.filter(({ status }) => status === "failed" || status === "held_back").reduce((sum, { n }) => sum + n, 0);
	const phones = tally.reduce((sum, { n }) => sum + n, 0) - failed;
	await notify({ id: sendId, status: "sent", phones, failed });
}

/** What goes above the text on every phone. A wording reviewed with an attachment never goes out without one. */
async function headerFor(
	connection: WhatsappConnection,
	template: WhatsappTemplate,
	file: WhatsappFile | null,
	deps: Deps,
): Promise<MessageHeader | undefined> {
	if (!template.header) return undefined;
	if (!file) throw new FileGone();
	return { kind: file.kind, mediaId: await mediaFor(connection, file, deps), name: file.name };
}

/** The phones not written to yet won't be, and say why. */
function dropQueued(sendId: string, reason: string) {
	return db
		.update(whatsappMessages)
		.set({ status: "failed", error: reason, updatedAt: new Date() })
		.where(and(eq(whatsappMessages.sendId, sendId), eq(whatsappMessages.status, "queued")))
		.returning({ id: whatsappMessages.id });
}

/**
 * Writes to every phone still waiting in a send. It stops, keeping the rest,
 * when Meta refuses the account or asks to slow down.
 */
export async function deliverSend(sendId: string, deps: Deps = {}): Promise<Delivery> {
	const result: Delivery = { sent: 0, failed: 0, left: 0, stopped: null };
	const [found] = await db
		.select({ send: whatsappSends, template: whatsappTemplates, file: whatsappFiles })
		.from(whatsappSends)
		.innerJoin(whatsappTemplates, eq(whatsappSends.templateId, whatsappTemplates.id))
		.leftJoin(whatsappFiles, eq(whatsappSends.fileId, whatsappFiles.id))
		.where(eq(whatsappSends.id, sendId));

	if (found?.send.status === "sending") {
		const connection = await loadConnection();
		if (!connection || connection.brokenAt) result.stopped = "lapsed";
		let header: MessageHeader | undefined;
		if (connection && !result.stopped) {
			try {
				header = await headerFor(connection, found.template, found.file, deps);
			} catch (error) {
				if (error instanceof FileGone) {
					await dropQueued(sendId, "The attachment is no longer kept. Send a new message with it.");
				} else {
					result.stopped = error instanceof GraphError ? pauseFor(error) : null;
					if (!result.stopped) throw error;
					if (result.stopped === "lapsed") await markConnectionLapsed();
				}
			}
		}
		while (connection && !result.stopped) {
			const batch = deps.batch ?? BATCH;
			const messages = await claim(sendId, batch);
			if (!messages.length) break;
			// Someone can stop while a message waits for Meta's review: asked again here.
			const phones = await db
				.select()
				.from(whatsappPhones)
				.where(
					inArray(
						whatsappPhones.phoneKey,
						messages.map((message) => message.phoneKey),
					),
				);
			const agreed = new Set(phones.filter((phone) => consentState(phone) === "agreed").map((phone) => phone.phoneKey));
			// Counted from when they leave, or a slow lookup lets the next ones catch up.
			const pace = new Promise((resolve) => setTimeout(resolve, (PACE_MS * messages.length) / BATCH));
			const outcomes = await Promise.allSettled(
				messages.map((message) => deliverOne(connection, found.template, message, header, agreed.has(message.phoneKey), deps)),
			);
			for (const outcome of outcomes) {
				if (outcome.status === "rejected") throw outcome.reason;
				if (outcome.value === "sent" || outcome.value === "failed") result[outcome.value]++;
				else result.stopped = outcome.value;
			}
			if (result.stopped === "lapsed") await markConnectionLapsed();
			if (messages.length === batch) await pace;
		}
		if (result.stopped) await explain([sendId], "sending", PAUSED[result.stopped]);
		else await finishSend(sendId);
	}
	const [{ n }] = await db.select({ n: count() }).from(whatsappMessages).where(unfinished(sendId));
	return { ...result, left: n };
}

/** One send failing to go must not stop the others; the daily pass tries it again. */
async function deliverEach(sendIds: string[]): Promise<void> {
	for (const id of sendIds) {
		await deliverSend(id).catch((error) => logServerError("Sending a WhatsApp message", withoutVisitorData(error)));
	}
}

/**
 * Approved: the sends that waited for this wording go out, except at night or
 * days after she wrote them. Those stay waiting, and she's told: the morning
 * pass sends the first kind, only she can send the second.
 */
export async function releaseTemplate(templateId: string, now: Date = new Date()): Promise<void> {
	const waiting = await db
		.select({ id: whatsappSends.id, createdAt: whatsappSends.createdAt })
		.from(whatsappSends)
		.where(and(eq(whatsappSends.templateId, templateId), eq(whatsappSends.status, "waiting_approval")));
	const those = (when: Unasked) => waiting.filter((send) => whenUnasked(send.createdAt, now) === when).map((send) => send.id);
	await explain(those("morning"), "waiting_approval", HELD.morning);
	await explain(those("ask"), "waiting_approval", HELD.ask);
	await startSends(those("now"));
	await deliverEach(those("now"));
}

/** Moves sends from waiting to going out. One she cancelled meanwhile stays cancelled. */
async function startSends(ids: string[]): Promise<void> {
	if (!ids.length) return;
	await db
		.update(whatsappSends)
		.set({ status: "sending", refusedReason: null })
		.where(and(inArray(whatsappSends.id, ids), eq(whatsappSends.status, "waiting_approval")));
}

/** Refused: the sends that waited for it don't go, and she's told why. */
export async function refuseTemplate(templateId: string, reason: string | null): Promise<void> {
	const words = templateRefusal(reason);
	const refused = await db
		.update(whatsappSends)
		.set({ status: "refused", refusedReason: words })
		.where(and(eq(whatsappSends.templateId, templateId), eq(whatsappSends.status, "waiting_approval")))
		.returning({ id: whatsappSends.id });
	for (const { id } of refused) await notify({ id, status: "refused", reason: words });
}

/** What Meta's decision means for the sends waiting on a wording. */
export async function settleTemplate(template: WhatsappTemplate, now?: Date): Promise<void> {
	if (template.status === "approved") await releaseTemplate(template.id, now);
	else if (template.status !== "pending") await refuseTemplate(template.id, template.rejectedReason);
}

/** Asks Meta about a wording still under review, and acts on the answer. */
export async function checkTemplate(connection: WhatsappConnection, template: WhatsappTemplate, deps: Deps = {}): Promise<void> {
	if (!template.metaId) return settleTemplate(await submitTemplate(connection, template, deps));
	const { status, category, rejectedReason } = await readTemplate(connection, template.metaId, deps);
	const [saved] = await db
		.update(whatsappTemplates)
		.set({ status, category, rejectedReason, decidedAt: status === "pending" ? null : new Date() })
		.where(eq(whatsappTemplates.id, template.id))
		.returning();
	await settleTemplate(saved);
}

/** Phones left halfway by a run that died: they may have got it, so they're never written to again. */
async function closeHalfway(now: Date, sendId?: string): Promise<number> {
	const closed = await db
		.update(whatsappMessages)
		.set({ status: "failed", error: NOT_CONFIRMED, updatedAt: now })
		.where(
			and(
				eq(whatsappMessages.status, "sending"),
				lt(whatsappMessages.updatedAt, new Date(now.getTime() - HALFWAY_MS)),
				sendId ? eq(whatsappMessages.sendId, sendId) : undefined,
			),
		)
		.returning({ id: whatsappMessages.id });
	return closed.length;
}

/** She asked for it to go now: the approved send that waits for the morning, or the rest of one that stopped. */
export async function resumeSend(sendId: string): Promise<Delivery> {
	const [approved] = await db
		.select({ id: whatsappSends.id })
		.from(whatsappSends)
		.innerJoin(whatsappTemplates, eq(whatsappSends.templateId, whatsappTemplates.id))
		.where(and(eq(whatsappSends.id, sendId), eq(whatsappTemplates.status, "approved")));
	if (approved) await startSends([sendId]);
	// If it stops again, that's news again.
	await db.update(whatsappSends).set({ refusedReason: null }).where(and(eq(whatsappSends.id, sendId), eq(whatsappSends.status, "sending")));
	await closeHalfway(new Date(), sendId);
	return deliverSend(sendId);
}

/** She changed her mind. Phones already written to keep their message. Returns false when nothing was left to stop. */
export async function stopSend(sendId: string): Promise<boolean> {
	const [cancelled] = await db
		.update(whatsappSends)
		.set({ status: "cancelled" })
		.where(and(eq(whatsappSends.id, sendId), eq(whatsappSends.status, "waiting_approval")))
		.returning({ id: whatsappSends.id });
	if (cancelled) return true;
	const [goingOut] = await db
		.select({ id: whatsappSends.id })
		.from(whatsappSends)
		.where(and(eq(whatsappSends.id, sendId), eq(whatsappSends.status, "sending")));
	const stopped = goingOut ? await dropQueued(sendId, "You stopped it before it was sent.") : [];
	if (stopped.length) await finishSend(sendId);
	return stopped.length > 0;
}

/**
 * The morning pass for what a lost webhook, a night or an interrupted run left
 * behind: phones left halfway, verdicts nobody heard, sends that stopped, and
 * attachments past their time. A send that stopped days ago isn't taken up
 * again without her.
 */
export async function sweepSends(now: Date = new Date()): Promise<{ resumed: number; unconfirmed: number; checked: number }> {
	const unconfirmed = await closeHalfway(now);
	await dropOldFiles(now).catch((error) => logServerError("Dropping old WhatsApp attachments", error));

	const connection = await loadConnection();
	if (!connection || connection.brokenAt) return { resumed: 0, unconfirmed, checked: 0 };

	const waiting = await db
		.selectDistinctOn([whatsappTemplates.id], { template: whatsappTemplates })
		.from(whatsappTemplates)
		.innerJoin(whatsappSends, eq(whatsappSends.templateId, whatsappTemplates.id))
		.where(eq(whatsappSends.status, "waiting_approval"));
	let checked = 0;
	for (const { template } of waiting) {
		const pending = template.status === "pending";
		if (pending && now.getTime() - template.createdAt.getTime() < VERDICT_MS) continue;
		if (pending) checked++;
		await (pending ? checkTemplate(connection, template) : settleTemplate(template, now)).catch((error) =>
			logServerError("Checking a WhatsApp wording", withoutVisitorData(error)),
		);
	}

	const interrupted = await db
		.select({ id: whatsappSends.id, createdAt: whatsappSends.createdAt })
		.from(whatsappSends)
		.where(eq(whatsappSends.status, "sending"));
	const old = interrupted.filter((send) => whenUnasked(send.createdAt, now) === "ask").map((send) => send.id);
	const recent = interrupted.map((send) => send.id).filter((id) => !old.includes(id));
	await explain(old, "sending", PAUSED_OLD);
	await deliverEach(recent);
	return { resumed: recent.length, unconfirmed, checked };
}
