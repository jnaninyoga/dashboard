import { type MessageStatus } from "./delivery";

// How a message is doing, in the words the list and its own page share.

export type Tally = { total: number; sent: number; delivered: number; read: number; failed: number; left: number };

/** WhatsApp gives each phone one status; a message that was read was delivered and sent too. */
export function tally(counts: Record<MessageStatus, number>): Tally {
	const { queued, sending, sent, delivered, read, failed, held_back } = counts;
	return {
		total: queued + sending + sent + delivered + read + failed + held_back,
		sent: sent + delivered + read,
		delivered: delivered + read,
		read,
		failed: failed + held_back,
		left: queued + sending,
	};
}

export type SendTone = "active" | "success" | "warning" | "alert" | "muted";
export type SendState = { label: string; tone: SendTone; line: string };

/** Why an approved message hasn't gone out: phones are asleep, or it's too old to go without her. */
export const HELD = {
	morning: "It goes out at 9:00, so nobody's phone rings at night.",
	ask: "You wrote it more than a day ago. Send it if it's still right.",
} as const;

type Send = {
	status: "waiting_approval" | "sending" | "sent" | "refused" | "cancelled";
	/** WhatsApp approved the text, but it waits for the morning. */
	approved: boolean;
	/** Also why it paused, or which of `HELD` it waits for. */
	refusedReason: string | null;
	counts: Record<MessageStatus, number>;
};

export function sendState({ status, approved, refusedReason, counts }: Send): SendState {
	const { total, sent, delivered, read, failed } = tally(counts);
	switch (status) {
		case "waiting_approval":
			if (approved && refusedReason === HELD.ask) return { label: "Approved", tone: "warning", line: HELD.ask };
			return approved
				? { label: "Approved", tone: "active", line: "It goes out in the morning" }
				: { label: "Being checked", tone: "active", line: "WhatsApp checks a new text before it goes out" };
		case "sending": {
			const progress = `${sent} of ${total} sent`;
			return refusedReason
				? { label: "Paused", tone: "warning", line: `${progress}. ${refusedReason}` }
				: { label: "Sending", tone: "active", line: progress };
		}
		case "refused":
			return { label: "Refused", tone: "alert", line: refusedReason ?? "WhatsApp refused this wording." };
		case "cancelled":
			return { label: "Cancelled", tone: "muted", line: "Nothing was sent" };
		case "sent": {
			if (!sent) {
				const nobody = total === 1 ? "The phone couldn't get it" : `None of the ${total} phones could get it`;
				return { label: "Failed", tone: "alert", line: nobody };
			}
			const line = [
				`${sent} sent`,
				...(delivered ? [`${delivered} delivered`] : []),
				...(read ? [`${read} read`] : []),
				...(failed ? [`${failed} failed`] : []),
			].join(" · ");
			return { label: "Sent", tone: "success", line };
		}
	}
}
