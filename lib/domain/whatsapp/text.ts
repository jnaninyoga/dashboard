import { type FieldKey, FIELDS } from "./fields";

// A message is stored the way Meta wants it, with its fields as
// "{{first_name}}". She never sees that: the editor shows them as chips.

/** WhatsApp's own limit for the text of a message. */
export const MAX_BODY = 1024;

export type Segment = { type: "text"; text: string } | { type: "field"; key: FieldKey };

const FIELD = new RegExp(`\\{\\{(${FIELDS.map((field) => field.key).join("|")})\\}\\}`, "g");

export function toSegments(body: string): Segment[] {
	const segments: Segment[] = [];
	let from = 0;
	for (const match of body.matchAll(FIELD)) {
		if (match.index > from) segments.push({ type: "text", text: body.slice(from, match.index) });
		segments.push({ type: "field", key: match[1] as FieldKey });
		from = match.index + match[0].length;
	}
	if (from < body.length) segments.push({ type: "text", text: body.slice(from) });
	return segments;
}

export function fromSegments(segments: Segment[]): string {
	return segments.map((segment) => (segment.type === "text" ? segment.text : `{{${segment.key}}}`)).join("");
}

/** The fields a text uses, once each, in the order they first appear. */
export function fieldsUsed(body: string): FieldKey[] {
	return [...new Set(toSegments(body).flatMap((segment) => (segment.type === "field" ? [segment.key] : [])))];
}

export type TextProblem = "empty" | "starts_with_field" | "ends_with_field" | "too_long" | "unknown_field";

/** Why a text can't be sent, in her words. */
export const TEXT_PROBLEM: Record<TextProblem, string> = {
	empty: "Write your message first.",
	starts_with_field: "Start and end with your own words: WhatsApp refuses a message that starts with a field.",
	ends_with_field: "Start and end with your own words: WhatsApp refuses a message that ends with a field. A full stop is enough.",
	too_long: `Shorten it: WhatsApp takes ${MAX_BODY.toLocaleString("en")} characters at most.`,
	unknown_field: "Remove the double braces {{ }}: use the buttons to add a field.",
};

/** The text as it's sent: no blank ends, and one empty line at most between two. */
export function tidyText(body: string): string {
	return body
		.replace(/\r\n?/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** What WhatsApp would refuse in a text, found before it's sent for review. */
export function textProblem(body: string): TextProblem | null {
	const segments = toSegments(body.trim());
	if (!segments.length) return "empty";
	if (segments.some((segment) => segment.type === "text" && /\{\{|\}\}/.test(segment.text))) return "unknown_field";
	if (segments[0].type === "field") return "starts_with_field";
	if (segments.at(-1)!.type === "field") return "ends_with_field";
	return body.trim().length > MAX_BODY ? "too_long" : null;
}

/** The text as one person reads it. */
export function fillText(body: string, values: Partial<Record<FieldKey, string>>): string {
	return toSegments(body)
		.map((segment) => (segment.type === "text" ? segment.text : (values[segment.key] ?? "")))
		.join("");
}

export type Styled = { text: string; style?: "bold" | "italic" | "strike" };

const STYLES = { "*": "bold", _: "italic", "~": "strike" } as const;
/** WhatsApp's marks count only around whole words: "2*3*4" stays as typed. */
const MARKED = /(?<![\p{L}\p{N}*_~])([*_~])(?!\s)([^*_~\n]+)(?<!\s)\1(?![\p{L}\p{N}*_~])/gu;

/** *Bold*, _italic_ and ~struck~, as a phone shows them. */
export function toStyled(text: string): Styled[] {
	const parts: Styled[] = [];
	let from = 0;
	for (const match of text.matchAll(MARKED)) {
		if (match.index > from) parts.push({ text: text.slice(from, match.index) });
		parts.push({ text: match[2], style: STYLES[match[1] as keyof typeof STYLES] });
		from = match.index + match[0].length;
	}
	if (from < text.length) parts.push({ text: text.slice(from) });
	return parts;
}
