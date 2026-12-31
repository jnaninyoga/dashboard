type Outcome =
	| { id: string; status: "sent"; phones: number; failed: number }
	/** `paused`: it stopped with phones left. `held`: approved, but it waits for the morning or for her. */
	| { id: string; status: "refused" | "paused" | "held"; reason: string };

const count = (n: number) => `${n} ${n === 1 ? "phone" : "phones"}`;

const LEAD = { refused: "Not sent: ", paused: "Paused: ", held: "Approved. " } as const;

function outcomeLine(send: Outcome): string {
	if (send.status !== "sent") return LEAD[send.status] + send.reason;
	if (send.phones) return `Sent to ${count(send.phones)}${send.failed ? `, ${send.failed} didn't go` : ""}`;
	return send.failed === 1 ? "Not sent: the phone couldn't get it" : `Not sent: none of the ${count(send.failed)} could get it`;
}

/** The notification on her phone when a message has gone out, won't, or needs her. */
export function whatsappPushPayload(send: Outcome): { title: string; body: string; url: string; tag: string } {
	return { title: "WhatsApp", body: outcomeLine(send), url: `/messages/${send.id}`, tag: `wa-${send.id}` };
}
