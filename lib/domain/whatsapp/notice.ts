type Outcome =
	| { id: string; status: "sent"; phones: number; failed: number }
	| { id: string; status: "refused"; reason: string };

const count = (n: number) => `${n} ${n === 1 ? "phone" : "phones"}`;

function outcomeLine(send: Outcome): string {
	if (send.status === "refused") return `Not sent: ${send.reason}`;
	if (send.phones) return `Sent to ${count(send.phones)}${send.failed ? `, ${send.failed} didn't go` : ""}`;
	return send.failed === 1 ? "Not sent: the phone couldn't get it" : `Not sent: none of the ${count(send.failed)} could get it`;
}

/** The notification on her phone when a message has gone out, or won't. */
export function whatsappPushPayload(send: Outcome): { title: string; body: string; url: string; tag: string } {
	return { title: "WhatsApp", body: outcomeLine(send), url: `/messages/${send.id}`, tag: `wa-${send.id}` };
}
