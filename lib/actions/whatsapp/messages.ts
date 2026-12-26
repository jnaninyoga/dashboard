"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { requireUser } from "@/lib/auth/require-user";
import { phoneKey } from "@/lib/domain/requests/phone";
import { receivedLabel } from "@/lib/domain/requests/received";
import { type AttachmentKind } from "@/lib/domain/whatsapp/attachment";
import {
	type Candidate,
	groupByPhone,
	type LeftOut,
	matchesPreset,
	type Preset,
	type Recipient,
} from "@/lib/domain/whatsapp/audience";
import { limitProblem } from "@/lib/domain/whatsapp/audience-words";
import { consentState } from "@/lib/domain/whatsapp/consent";
import { type Language } from "@/lib/domain/whatsapp/copy";
import { GRAPH_PROBLEM, type MessageStatus } from "@/lib/domain/whatsapp/delivery";
import { fieldsUsed } from "@/lib/domain/whatsapp/text";
import { withoutVisitorData } from "@/lib/errors/redact";
import { logServerError } from "@/lib/errors/server";
import { studioDateString } from "@/lib/utils/time";
import { type WhatsappMessageInput, whatsappMessageSchema } from "@/lib/validators/whatsapp";
import { loadCandidates, loadConsent } from "@/lib/whatsapp/audience-data";
import { loadConnection, markConnectionLapsed, type WhatsappConnection } from "@/lib/whatsapp/connection";
import { isKept, loadFile } from "@/lib/whatsapp/files";
import { Refused } from "@/lib/whatsapp/refused";
import { checkTemplate, deliverSend, resumeSend, stopSend } from "@/lib/whatsapp/send";
import { ensureTemplate } from "@/lib/whatsapp/templates";
import { db } from "@/services/database";
import {
	clientLists,
	clients,
	type WhatsappFile,
	whatsappFiles,
	whatsappMessages,
	type WhatsappSend,
	whatsappSends,
	type WhatsappTemplate,
	whatsappTemplates,
} from "@/services/database/schema";
import { GraphError } from "@/services/meta/graph";
import { readPhoneNumber } from "@/services/whatsapp/messages";

import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import { type ClientListChoice, getClientListsAction } from "./lists";

type Failed = { error?: string; ref?: string };

export type ClientChoice = { id: string; fullName: string; phone: string };

const NOT_CONNECTED = "Connect WhatsApp in Settings first.";
const DAY_MS = 24 * 60 * 60 * 1000;

const choice = ({ id, fullName, phone }: ClientChoice): ClientChoice => ({ id, fullName, phone });

const consentFor = (candidates: Candidate[]) =>
	loadConsent([...new Set(candidates.flatMap((client) => phoneKey(client.phone) ?? []))]);

/** The clients a group starts from. Those who didn't agree are in it too, so she sees who to ask. */
export async function getPresetClientsAction(preset: Preset): Promise<{ data?: ClientChoice[] } & Failed> {
	await requireUser();
	try {
		if (typeof preset === "object") {
			const [list] = await db.select().from(clientLists).where(eq(clientLists.id, preset.listId));
			if (!list) return { error: "This list isn't there any more" };
			return { data: (await loadCandidates(list.clientIds)).map(choice) };
		}
		const candidates = await loadCandidates();
		const consent = await consentFor(candidates);
		const today = studioDateString();
		const matching = candidates.filter((client) =>
			matchesPreset(client, preset, today, consentState(consent.get(phoneKey(client.phone) ?? ""))),
		);
		return { data: matching.map(choice) };
	} catch (error) {
		return { error: "Couldn't load these clients", ref: logServerError("Loading clients for a message", withoutVisitorData(error)) };
	}
}

/** Clients by name, or by phone however she types it. */
export async function searchClientsAction(query: string): Promise<{ data?: ClientChoice[] } & Failed> {
	await requireUser();
	const typed = query.trim();
	if (!typed) return { data: [] };
	try {
		// "06 61…" is stored as "+212661…": compared without the leading zero.
		const digits = typed.replace(/\D/g, "").replace(/^0+/, "");
		const rows = await db
			.select({ id: clients.id, fullName: clients.fullName, phone: clients.phone })
			.from(clients)
			.where(
				or(
					ilike(clients.fullName, `%${typed.replace(/[\\%_]/g, "\\$&")}%`),
					digits.length >= 4 ? sql`regexp_replace(${clients.phone}, '\\D', '', 'g') like ${`%${digits}%`}` : undefined,
				),
			)
			.orderBy(asc(clients.fullName))
			.limit(10);
		return { data: rows };
	} catch (error) {
		return { error: "Couldn't search your clients", ref: logServerError("Searching clients for a message", withoutVisitorData(error)) };
	}
}

/** The phones written to in the last 24 hours: WhatsApp's daily limit counts people, not messages. */
async function phonesToday(): Promise<Set<string>> {
	const rows = await db
		.selectDistinct({ key: whatsappMessages.phoneKey })
		.from(whatsappMessages)
		.innerJoin(whatsappSends, eq(whatsappMessages.sendId, whatsappSends.id))
		.where(
			and(
				isNotNull(whatsappMessages.wamid),
				or(isNull(whatsappSends.sentAt), gte(whatsappSends.sentAt, new Date(Date.now() - DAY_MS))),
			),
		);
	return new Set(rows.map((row) => row.key));
}

/** The attachment of a message, as the pages show it. Its small picture is at `/api/whatsapp/files/<id>`. */
export type SentFile = { id: string; kind: AttachmentKind; name: string; size: number; hasThumb: boolean };

const shownFile = (file: WhatsappFile | null): SentFile | null =>
	file && { id: file.id, kind: file.kind, name: file.name, size: file.size, hasThumb: file.thumb !== null };

export type Composer = {
	connection: { mode: "own_number" | "second_number"; lapsed: boolean } | null;
	/** How many people WhatsApp lets this number reach in 24 hours; null when it doesn't say. */
	limitPerDay: number | null;
	usedToday: number;
	lists: ClientListChoice[];
	/** What the form starts with: blank, for one client, or an earlier message to change or use again. */
	start: { text: string; language: Language; clients: ClientChoice[]; file: SentFile | null };
};

/** The form opens without the daily limit when Meta takes longer than this. */
const LIMIT_WAIT_MS = 3000;

async function startingFrom({ to, from }: { to?: string; from?: string }): Promise<Composer["start"]> {
	const blank = { text: "", language: "fr" as const, clients: [], file: null };
	if (from && z.uuid().safeParse(from).success) {
		const [earlier] = await db
			.select({ text: whatsappSends.text, language: whatsappTemplates.language, file: whatsappFiles })
			.from(whatsappSends)
			.innerJoin(whatsappTemplates, eq(whatsappSends.templateId, whatsappTemplates.id))
			.leftJoin(whatsappFiles, eq(whatsappSends.fileId, whatsappFiles.id))
			.where(eq(whatsappSends.id, from));
		if (!earlier) return blank;
		const phones = await db.select({ clientIds: whatsappMessages.clientIds }).from(whatsappMessages).where(eq(whatsappMessages.sendId, from));
		const file = earlier.file && (await isKept(earlier.file.id)) ? shownFile(earlier.file) : null;
		return { ...earlier, file, clients: (await loadCandidates(phones.flatMap((phone) => phone.clientIds))).map(choice) };
	}
	if (to && z.uuid().safeParse(to).success) return { ...blank, clients: (await loadCandidates([to])).map(choice) };
	return blank;
}

/** What the New message form needs to know when it opens, for a client (`to`) or from an earlier message (`from`). */
export async function getComposerAction(origin: { to?: string; from?: string } = {}): Promise<{ data?: Composer } & Failed> {
	await requireUser();
	try {
		const [connection, used, lists, start] = await Promise.all([
			loadConnection(),
			phonesToday(),
			getClientListsAction(),
			startingFrom(origin),
		]);
		if (lists.error) return { error: lists.error, ref: lists.ref };
		const known = { usedToday: used.size, lists: lists.data ?? [], start };
		if (!connection) return { data: { ...known, connection: null, limitPerDay: null } };
		let limitPerDay: number | null = null;
		let lapsed = connection.brokenAt !== null;
		if (!lapsed) {
			// Without Meta's answer she can still write; the limit is checked again on sending.
			const number = await readPhoneNumber(connection, { timeoutMs: LIMIT_WAIT_MS }).catch((error: unknown) => {
				if (error instanceof GraphError && (error.kind === "lapsed" || error.kind === "permission")) lapsed = true;
				return null;
			});
			limitPerDay = number?.limitPerDay ?? null;
			if (lapsed) await markConnectionLapsed();
		}
		return { data: { ...known, connection: { mode: connection.mode, lapsed }, limitPerDay } };
	} catch (error) {
		return { error: "Couldn't open New message", ref: logServerError("Opening a new WhatsApp message", withoutVisitorData(error)) };
	}
}

const audienceSchema = z.object({ clientIds: z.array(z.uuid()).max(1000), text: z.string().max(10_000) });

async function audienceOf(clientIds: string[], text: string) {
	const candidates = await loadCandidates([...new Set(clientIds)]);
	return { candidates, ...groupByPhone(candidates, await consentFor(candidates), fieldsUsed(text), studioDateString()) };
}

export type AudiencePreview = {
	recipients: Recipient[];
	leftOut: LeftOut[];
	/** The recipients already written to in the last 24 hours, who don't count towards the daily limit again. */
	writtenToday: string[];
};

/** Who gets the message as it's written now, and who doesn't, with why. */
export async function previewAudienceAction(input: { clientIds: string[]; text: string }): Promise<{ data?: AudiencePreview } & Failed> {
	await requireUser();
	const parsed = audienceSchema.safeParse(input);
	if (!parsed.success) return { error: "Couldn't check who gets it" };
	try {
		const [{ recipients, leftOut }, used] = await Promise.all([audienceOf(parsed.data.clientIds, parsed.data.text), phonesToday()]);
		return {
			data: {
				recipients,
				leftOut,
				writtenToday: recipients.flatMap(({ phoneKey: key }) => (used.has(key) ? [key] : [])),
			},
		};
	} catch (error) {
		return { error: "Couldn't check who gets it", ref: logServerError("Previewing who gets a message", withoutVisitorData(error)) };
	}
}

/** Sends what's ready after the answer: writing to every phone takes longer than a tap should. */
const inBackground = (work: () => Promise<unknown>) =>
	after(() => work().catch((error) => logServerError("Sending a WhatsApp message", withoutVisitorData(error))));

/**
 * Sends a message to the clients she picked, one per phone. A wording Meta
 * already approved goes at once; a new one waits for its review. Everything
 * is checked again here: the preview may be minutes old.
 */
export async function sendWhatsappAction(
	input: WhatsappMessageInput,
): Promise<{ data?: { sendId: string; status: WhatsappSend["status"] } } & Failed> {
	const user = await requireUser();
	const parsed = whatsappMessageSchema.safeParse(input);
	if (!parsed.success) return { error: parsed.error.issues[0].message };
	const { id, text, language, fileId, clientIds } = parsed.data;
	try {
		const [already] = await db.select({ status: whatsappSends.status }).from(whatsappSends).where(eq(whatsappSends.id, id));
		if (already) return { data: { sendId: id, status: already.status } };

		const connection = await loadConnection();
		if (!connection || connection.brokenAt) return { error: NOT_CONNECTED };

		const file = fileId ? await loadFile(fileId) : null;
		if (fileId && !(file && (await isKept(fileId)))) return { error: "The attachment isn't there any more. Attach it again." };

		const { candidates, recipients, leftOut } = await audienceOf(clientIds, text);
		if (leftOut.length || candidates.length < clientIds.length) {
			return { error: "Some clients changed since the preview. Check the list again." };
		}

		const [{ limitPerDay }, used] = await Promise.all([readPhoneNumber(connection), phonesToday()]);
		const newPhones = recipients.filter((recipient) => !used.has(recipient.phoneKey)).length;
		const tooMany = limitProblem(newPhones, { limitPerDay, usedToday: used.size });
		if (tooMany) return { error: tooMany };

		const template = await ensureTemplate(connection, { body: text, language, file });
		const status = await db.transaction(async (tx) => {
			// Locked, so Meta's verdict lands before this send or finds it, never in between.
			const [{ verdict }] = await tx
				.select({ verdict: whatsappTemplates.status })
				.from(whatsappTemplates)
				.where(eq(whatsappTemplates.id, template.id))
				.for("update");
			if (verdict !== "approved" && verdict !== "pending") throw new Refused("WhatsApp refused this wording.");
			const status = verdict === "approved" ? ("sending" as const) : ("waiting_approval" as const);
			const [created] = await tx
				.insert(whatsappSends)
				.values({ id, templateId: template.id, text, fileId, status, createdBy: user.id })
				.onConflictDoNothing()
				.returning({ id: whatsappSends.id });
			// Two taps at once: the other one is sending it.
			if (!created) return status;
			await tx.insert(whatsappMessages).values(
				recipients.map((recipient) => ({
					sendId: id,
					phoneKey: recipient.phoneKey,
					phone: recipient.phone,
					clientId: recipient.clientId,
					clientIds: recipient.clientIds,
					fields: recipient.fields,
				})),
			);
			return status;
		});
		if (status === "sending") inBackground(() => deliverSend(id));
		revalidatePath("/messages", "layout");
		return { data: { sendId: id, status } };
	} catch (error) {
		if (error instanceof Refused) return { error: error.message };
		if (error instanceof GraphError) {
			if (error.kind === "lapsed" || error.kind === "permission") await markConnectionLapsed();
			return { error: GRAPH_PROBLEM[error.kind], ref: logServerError("Preparing a WhatsApp message", withoutVisitorData(error)) };
		}
		return { error: "Couldn't send the message", ref: logServerError("Preparing a WhatsApp message", withoutVisitorData(error)) };
	}
}

/** Cancels a message that waits for approval, or keeps the rest of a stopped one from going. */
export async function cancelSendAction(sendId: string): Promise<{ success?: true } & Failed> {
	await requireUser();
	if (!z.uuid().safeParse(sendId).success) return { error: "This message isn't there any more" };
	try {
		if (!(await stopSend(sendId))) return { error: "It has already gone out" };
	} catch (error) {
		return { error: "Couldn't cancel the message", ref: logServerError("Cancelling a WhatsApp message", withoutVisitorData(error)) };
	}
	revalidatePath("/messages", "layout");
	return { success: true };
}

/** Sends the phones left in a message that stopped, or an approved one that waits for the morning. */
export async function resumeSendAction(sendId: string): Promise<{ success?: true } & Failed> {
	await requireUser();
	if (!z.uuid().safeParse(sendId).success) return { error: "This message isn't there any more" };
	try {
		const connection = await loadConnection();
		if (!connection || connection.brokenAt) return { error: NOT_CONNECTED };
	} catch (error) {
		return { error: "Couldn't resume the message", ref: logServerError("Resuming a WhatsApp message", withoutVisitorData(error)) };
	}
	inBackground(() => resumeSend(sendId));
	revalidatePath("/messages", "layout");
	return { success: true };
}

export type SendCounts = Record<MessageStatus, number>;
export type SendSummary = {
	id: string;
	/** Her text, with its fields as `{{first_name}}`. */
	text: string;
	file: SentFile | null;
	status: WhatsappSend["status"];
	/** Approved, but waiting for the morning. */
	approved: boolean;
	createdAt: Date;
	/** The same in studio time: "Today 9:41". */
	written: string;
	counts: SendCounts;
	/** Why it was refused, or why it stopped with phones left. */
	refusedReason: string | null;
};

const NONE: SendCounts = { queued: 0, sending: 0, sent: 0, delivered: 0, read: 0, failed: 0, held_back: 0 };

const summary = (
	send: WhatsappSend,
	file: WhatsappFile | null,
	verdict: WhatsappTemplate["status"],
	tally: { status: MessageStatus; n: number }[],
): SendSummary => ({
	id: send.id,
	text: send.text,
	file: shownFile(file),
	status: send.status,
	approved: verdict === "approved",
	createdAt: send.createdAt,
	written: receivedLabel(send.createdAt),
	counts: { ...NONE, ...Object.fromEntries(tally.map(({ status, n }) => [status, n])) },
	refusedReason: send.refusedReason,
});

/** Her messages, the newest first. */
export async function getSendsAction(): Promise<{ data?: SendSummary[] } & Failed> {
	await requireUser();
	try {
		const sends = await db
			.select({ send: whatsappSends, file: whatsappFiles, verdict: whatsappTemplates.status })
			.from(whatsappSends)
			.innerJoin(whatsappTemplates, eq(whatsappSends.templateId, whatsappTemplates.id))
			.leftJoin(whatsappFiles, eq(whatsappSends.fileId, whatsappFiles.id))
			.orderBy(desc(whatsappSends.createdAt))
			.limit(100);
		if (!sends.length) return { data: [] };
		const tallies = await db
			.select({ sendId: whatsappMessages.sendId, status: whatsappMessages.status, n: count() })
			.from(whatsappMessages)
			.where(
				inArray(
					whatsappMessages.sendId,
					sends.map(({ send }) => send.id),
				),
			)
			.groupBy(whatsappMessages.sendId, whatsappMessages.status);
		return {
			data: sends.map(({ send, file, verdict }) =>
				summary(
					send,
					file,
					verdict,
					tallies.filter((tally) => tally.sendId === send.id),
				),
			),
		};
	} catch (error) {
		return { error: "Couldn't load your messages", ref: logServerError("Loading WhatsApp messages", withoutVisitorData(error)) };
	}
}

export type SendRow = {
	id: string;
	/** Everyone picked on that phone, whose details fill it in first. */
	names: string[];
	phone: string;
	status: MessageStatus;
	error: string | null;
	/** When that status came, in studio time. */
	at: string;
};
export type SendDetail = SendSummary & {
	language: Language;
	/** Whether the message carries the button to her own number. */
	mode: WhatsappConnection["mode"];
	/** Phones are left and nothing has moved for a while: whatever was sending it has stopped. */
	stalled: boolean;
	rows: SendRow[];
};

const STALLED_MS = 5 * 60 * 1000;

/** One message, phone by phone. */
export async function getSendAction(id: string): Promise<{ data?: SendDetail } & Failed> {
	await requireUser();
	if (!z.uuid().safeParse(id).success) return { error: "This message isn't there any more" };
	try {
		const [found] = await db
			.select({ send: whatsappSends, template: whatsappTemplates, file: whatsappFiles })
			.from(whatsappSends)
			.innerJoin(whatsappTemplates, eq(whatsappSends.templateId, whatsappTemplates.id))
			.leftJoin(whatsappFiles, eq(whatsappSends.fileId, whatsappFiles.id))
			.where(eq(whatsappSends.id, id));
		if (!found) return { error: "This message isn't there any more" };
		const { send, template, file } = found;

		const messages = await db.select().from(whatsappMessages).where(eq(whatsappMessages.sendId, id));
		const people = await db
			.select({ id: clients.id, fullName: clients.fullName })
			.from(clients)
			.where(inArray(clients.id, [...new Set(messages.flatMap((message) => message.clientIds))]));
		const names = new Map(people.map((client) => [client.id, client.fullName]));

		const connection = await loadConnection();
		// Meta tells us by webhook. In case it got lost, opening the page asks too.
		if (send.status === "waiting_approval" && template.status === "pending") {
			inBackground(async () => {
				if (connection && !connection.brokenAt) await checkTemplate(connection, template);
			});
		}

		const lastMove = Math.max(...messages.map((message) => message.updatedAt.getTime()));
		const tally = Object.entries(Object.groupBy(messages, (message) => message.status)).map(([status, of]) => ({
			status: status as MessageStatus,
			n: of.length,
		}));
		return {
			data: {
				...summary(send, file, template.status, tally),
				language: template.language,
				mode: connection?.mode ?? "own_number",
				stalled: send.status === "sending" && Date.now() - lastMove > STALLED_MS,
				rows: messages
					.map(({ id: rowId, phone, status, error, updatedAt, clientId, clientIds }) => ({
						id: rowId,
						names: [...clientIds].sort((a, b) => Number(b === clientId) - Number(a === clientId)).flatMap((one) => names.get(one) ?? []),
						phone,
						status,
						error,
						at: receivedLabel(updatedAt),
					}))
					.sort((a, b) => (a.names[0] ?? "").localeCompare(b.names[0] ?? "")),
			},
		};
	} catch (error) {
		return { error: "Couldn't load this message", ref: logServerError("Loading a WhatsApp message", withoutVisitorData(error)) };
	}
}
