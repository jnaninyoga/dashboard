import { TEXT_PROBLEM, textProblem, tidyText } from "@/lib/domain/whatsapp/text";

import { z } from "zod";

const clientIds = z
	.array(z.uuid())
	.min(1, { message: "Pick at least one client." })
	.max(1000)
	.transform((ids) => [...new Set(ids)]);

export const whatsappMessageSchema = z.object({
	/** Made when she opens the form, so sending again after a lost answer never sends twice. */
	id: z.uuid(),
	text: z
		.string()
		.transform(tidyText)
		.superRefine((text, context) => {
			const problem = textProblem(text);
			if (problem) context.addIssue({ code: "custom", message: TEXT_PROBLEM[problem] });
		}),
	language: z.enum(["fr", "en", "ar"]),
	/** The attachment, already uploaded. */
	fileId: z.uuid().nullable().default(null),
	clientIds,
});
export type WhatsappMessageInput = z.input<typeof whatsappMessageSchema>;

export const clientListSchema = z.object({
	id: z.uuid().optional(),
	name: z.string().trim().min(1, { message: "Give the list a name." }).max(60),
	clientIds,
});
export type ClientListInput = z.input<typeof clientListSchema>;

/** What Meta's connection window hands the page. The account's id goes into an address, so digits only. */
export const whatsappSignupSchema = z.object({
	code: z.string().min(1).max(4000),
	wabaId: z.string().regex(/^\d{5,30}$/),
});
export type WhatsappSignupInput = z.input<typeof whatsappSignupSchema>;
