import { type GraphErrorKind } from "@/services/meta/graph";

export type MessageStatus = "queued" | "sending" | "sent" | "delivered" | "read" | "failed" | "held_back";
export type ReportedStatus = Exclude<MessageStatus, "queued" | "sending">;

const RANK: Partial<Record<MessageStatus, number>> = { queued: 0, sending: 1, sent: 2, delivered: 3, read: 4 };

/**
 * The status to store when Meta reports one, or null when nothing changes.
 * Reports come twice, and out of order ("delivered" before "sent"), so a
 * status only moves forward, and a message that arrived can't fail any more.
 */
export function advanceStatus(current: MessageStatus, incoming: ReportedStatus): ReportedStatus | null {
	const from = RANK[current];
	if (from === undefined) return null;
	if (incoming === "failed" || incoming === "held_back") return from <= 2 ? incoming : null;
	return (RANK[incoming] ?? 0) > from ? incoming : null;
}

export type MessageFailure = { status: "failed" | "held_back"; reason: string; stopsPhone: boolean };

const failed = (reason: string, stopsPhone = false): MessageFailure => ({ status: "failed", reason, stopsPhone });

/** Why a message didn't arrive, in her words, from Meta's error code. */
export function messageFailure(code: number | undefined): MessageFailure {
	switch (code) {
		case 131049:
		case 130472:
			return {
				status: "held_back",
				reason: "WhatsApp held it back: this person already gets many business messages. Not charged.",
				stopsPhone: false,
			};
		case 131050:
			return failed("They turned off marketing messages from the studio.", true);
		case 131026:
			return failed("This number isn't on WhatsApp, or can't receive it.");
		case 131056:
			return failed("Too many messages to this number just now.");
	}
	if (code !== undefined && code >= 132000 && code <= 132999) return failed("WhatsApp refused the wording or a field.");
	return failed(`WhatsApp couldn't deliver it (code ${code ?? "unknown"}).`);
}

const REFUSALS: Record<string, string> = {
	INVALID_FORMAT: "WhatsApp found the format wrong: check the text doesn't start or end with a field.",
	TAG_CONTENT_MISMATCH: "The text doesn't match the language you picked.",
	ABUSIVE_CONTENT: "WhatsApp judged the content against its rules.",
	SCAM: "WhatsApp judged the content against its rules.",
	INCORRECT_CATEGORY: "WhatsApp classed it differently and refused it.",
};

/** Why Meta refused a wording, in her words. */
export function templateRefusal(reason: string | null | undefined): string {
	return REFUSALS[reason ?? ""] ?? "WhatsApp refused this wording.";
}

/** Why a call to WhatsApp failed before anything was sent, in her words. */
export const GRAPH_PROBLEM: Record<GraphErrorKind, string> = {
	lapsed: "WhatsApp needs reconnecting, in Settings.",
	permission: "WhatsApp needs reconnecting, in Settings.",
	refused: "WhatsApp refused this wording. Try fewer fields, or more words around them.",
	limit: "WhatsApp asked to slow down. Try again in a few minutes.",
	blocked: "WhatsApp restricted the account. Open WhatsApp Business to see why.",
	unavailable: "WhatsApp isn't answering. Nothing was sent: try again in a moment.",
	unknown: "WhatsApp refused the message. Nothing was sent.",
};
