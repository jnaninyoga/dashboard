import { type AttachmentKind } from "@/lib/domain/whatsapp/attachment";
import { type Language } from "@/lib/domain/whatsapp/copy";
import { graph } from "@/services/meta/graph";

/** What a call to the studio's WhatsApp account needs. The token is plain here, and only here. */
export type WaCredentials = { wabaId: string; phoneNumberId: string; token: string };

export type TemplateButton = { type: "quick_reply"; text: string } | { type: "url"; text: string; url: string };

export type TemplateDraft = {
	name: string;
	language: Language;
	/** Her text, with its fields as `{{first_name}}`. */
	body: string;
	/** A made-up value per field used, for Meta's reviewers. */
	examples: Record<string, string>;
	footer: string;
	buttons: TemplateButton[];
	/** The kind of attachment above the text, and the example Meta reviews. */
	header?: { kind: AttachmentKind; handle: string };
};

export type MetaTemplateStatus = "pending" | "approved" | "rejected" | "paused" | "disabled";
export type TemplateCategory = "marketing" | "utility" | "authentication";

type Deps = { fetch?: typeof fetch };

const STATUSES: readonly string[] = ["pending", "approved", "rejected", "paused", "disabled"] satisfies MetaTemplateStatus[];
const CATEGORIES: readonly string[] = ["marketing", "utility", "authentication"] satisfies TemplateCategory[];

/** Meta has statuses we don't use (IN_APPEAL, LIMIT_EXCEEDED…): until it decides, the wording is pending. */
export function toTemplateStatus(status: string | undefined): MetaTemplateStatus {
	const known = status?.toLowerCase() ?? "";
	return STATUSES.includes(known) ? (known as MetaTemplateStatus) : "pending";
}

export function toTemplateCategory(category: string | undefined): TemplateCategory {
	const known = category?.toLowerCase() ?? "";
	return CATEGORIES.includes(known) ? (known as TemplateCategory) : "marketing";
}

/** Submits a wording for Meta's review. */
export async function createTemplate(
	creds: WaCredentials,
	draft: TemplateDraft,
	deps: Deps = {},
): Promise<{ id: string; status: MetaTemplateStatus; category: TemplateCategory }> {
	const examples = Object.entries(draft.examples).map(([name, example]) => ({ param_name: name, example }));
	const created = await graph<{ id: string; status?: string; category?: string }>(`${creds.wabaId}/message_templates`, {
		token: creds.token,
		method: "POST",
		body: {
			name: draft.name,
			language: draft.language,
			category: "MARKETING",
			parameter_format: "NAMED",
			components: [
				...(draft.header
					? [{ type: "HEADER", format: draft.header.kind.toUpperCase(), example: { header_handle: [draft.header.handle] } }]
					: []),
				{
					type: "BODY",
					text: draft.body,
					...(examples.length ? { example: { body_text_named_params: examples } } : {}),
				},
				{ type: "FOOTER", text: draft.footer },
				...(draft.buttons.length
					? [
							{
								type: "BUTTONS",
								buttons: draft.buttons.map((button) =>
									button.type === "url"
										? { type: "URL", text: button.text, url: button.url }
										: { type: "QUICK_REPLY", text: button.text },
								),
							},
						]
					: []),
			],
		},
		fetch: deps.fetch,
	});
	return { id: created.id, status: toTemplateStatus(created.status), category: toTemplateCategory(created.category) };
}

/** A wording Meta already has under this name, whatever became of the call that made it. */
export async function findTemplate(
	creds: WaCredentials,
	name: string,
	language: Language,
	deps: Deps = {},
): Promise<{ id: string; status: MetaTemplateStatus; category: TemplateCategory } | null> {
	type Listed = { id: string; name: string; language: string; status?: string; category?: string };
	const { data = [] } = await graph<{ data?: Listed[] }>(`${creds.wabaId}/message_templates`, {
		token: creds.token,
		query: { name, fields: "name,language,status,category" },
		fetch: deps.fetch,
	});
	// Meta's filter matches names that only contain this one.
	const found = data.find((template) => template.name === name && template.language === language);
	return found ? { id: found.id, status: toTemplateStatus(found.status), category: toTemplateCategory(found.category) } : null;
}

/** Where a wording stands with Meta. */
export async function readTemplate(
	creds: WaCredentials,
	metaId: string,
	deps: Deps = {},
): Promise<{ status: MetaTemplateStatus; category: TemplateCategory; rejectedReason: string | null }> {
	const template = await graph<{ status?: string; category?: string; rejected_reason?: string }>(metaId, {
		token: creds.token,
		query: { fields: "status,category,rejected_reason" },
		fetch: deps.fetch,
	});
	const reason = template.rejected_reason;
	return {
		status: toTemplateStatus(template.status),
		category: toTemplateCategory(template.category),
		rejectedReason: reason && reason !== "NONE" ? reason : null,
	};
}
