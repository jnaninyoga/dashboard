import { createHash } from "node:crypto";

import { type TemplateButton } from "@/services/whatsapp/templates";

import { type Language, MESSAGE_COPY } from "./copy";

/** Not a wa.me link: Meta refuses those. The page has her WhatsApp links. */
const STUDIO_PAGE: Record<Language, string> = {
	fr: "https://jnaninyoga.com/studio/",
	en: "https://jnaninyoga.com/en/studio/",
	ar: "https://jnaninyoga.com/studio/",
};

/** Stop on every message; the way to Ouarda too when people can't just answer. */
export function templateButtons(conn: { mode: "own_number" | "second_number" }, language: Language): TemplateButton[] {
	const { stop, write } = MESSAGE_COPY[language];
	return [
		{ type: "quick_reply", text: stop },
		...(conn.mode === "second_number" ? [{ type: "url" as const, text: write, url: STUDIO_PAGE[language] }] : []),
	];
}

/**
 * Everything Meta reviews, and the account it reviews it for. The same again
 * needs no new review; any change does.
 */
export function templateFingerprint(input: {
	wabaId: string;
	body: string;
	language: Language;
	footer: string;
	buttons: TemplateButton[];
}): string {
	const { wabaId, body, language, footer, buttons } = input;
	return createHash("sha256").update(JSON.stringify([wabaId, body, language, footer, buttons])).digest("hex");
}

export const templateName = (fingerprint: string) => `jy_${fingerprint.slice(0, 12)}`;
