export type SignupMessage =
	/** She went to the end: `wabaId` is the WhatsApp account that holds her number. */
	{ kind: "finished"; wabaId: string } | { kind: "failed"; message: string } | { kind: "closed" };

const isFacebook = (origin: string): boolean => {
	try {
		const { protocol, hostname } = new URL(origin);
		return protocol === "https:" && (hostname === "facebook.com" || hostname.endsWith(".facebook.com"));
	} catch {
		return false;
	}
};

/** What Meta's connection window tells the page that opened it. Null for anything that isn't about that. */
export function readSignupMessage(origin: string, raw: unknown): SignupMessage | null {
	if (!isFacebook(origin) || typeof raw !== "string") return null;
	let message: { type?: unknown; event?: unknown; data?: { waba_id?: unknown; error_message?: unknown } | null } | null;
	try {
		message = JSON.parse(raw);
	} catch {
		return null;
	}
	if (message?.type !== "WA_EMBEDDED_SIGNUP") return null;
	const { waba_id: wabaId, error_message: problem } = message.data ?? {};
	if (typeof problem === "string" && problem) return { kind: "failed", message: problem };
	if (message.event === "CANCEL") return { kind: "closed" };
	// FINISH, or FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING for a number already on the app.
	const finished = typeof message.event === "string" && message.event.startsWith("FINISH");
	return finished && wabaId ? { kind: "finished", wabaId: String(wabaId) } : null;
}
