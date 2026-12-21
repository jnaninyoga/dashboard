/** Where a phone stands on WhatsApp messages from the studio. */
export type ConsentState = "agreed" | "stopped" | "not_asked";

/** Asking to stop wins over agreeing, until she records a newer agreement. */
export function consentState(row: { okAt: Date | null; stopAt: Date | null } | undefined): ConsentState {
	if (row?.stopAt && (!row.okAt || row.stopAt >= row.okAt)) return "stopped";
	return row?.okAt ? "agreed" : "not_asked";
}

/** Letters only, lower case, no accents: "Arrêter !" and "arreter" are the same word. */
const plain = (text: string) =>
	text
		.normalize("NFD")
		.replace(/[^\p{L}\s]/gu, "")
		.trim()
		.toLowerCase();

const STOP_WORDS = new Set(["stop", "arrêt", "arrêter", "désabonner", "unsubscribe", "توقف", "إيقاف"].map(plain));

/** Someone who types only a stop word means it. "Stop the 5pm class?" is a question. */
export function isStopWord(text: string): boolean {
	return STOP_WORDS.has(plain(text));
}
