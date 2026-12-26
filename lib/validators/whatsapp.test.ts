import { TEXT_PROBLEM } from "@/lib/domain/whatsapp/text";

import { describe, expect, it } from "vitest";

import { clientListSchema, whatsappMessageSchema } from "./whatsapp";

const id = "3f2a8f0e-6a0b-4d7e-9c1d-2f1f6f0f7a11";
const valid = { id, text: "Bonjour {{first_name}}.", language: "fr", clientIds: [id] };
const problem = (input: unknown) => whatsappMessageSchema.safeParse(input).error?.issues[0].message;

describe("whatsappMessageSchema", () => {
	it("takes a message, tidied", () => {
		expect(whatsappMessageSchema.parse({ ...valid, text: " Bonjour.\n\n\n\nÀ bientôt. " }).text).toBe("Bonjour.\n\nÀ bientôt.");
	});
	it("says what's wrong with the text, in her words", () => {
		expect(problem({ ...valid, text: "{{first_name}}" })).toBe(TEXT_PROBLEM.starts_with_field);
		expect(problem({ ...valid, text: " " })).toBe(TEXT_PROBLEM.empty);
	});
	it("needs someone to write to, once each", () => {
		expect(problem({ ...valid, clientIds: [] })).toBe("Pick at least one client.");
		expect(whatsappMessageSchema.parse({ ...valid, clientIds: [id, id] }).clientIds).toEqual([id]);
	});
	it("refuses another language", () => expect(problem({ ...valid, language: "es" })).toBeTruthy());
});

describe("clientListSchema", () => {
	it("needs a name and clients", () => {
		expect(clientListSchema.parse({ name: " Cours enfants ", clientIds: [id] })).toEqual({ name: "Cours enfants", clientIds: [id] });
		expect(clientListSchema.safeParse({ name: " ", clientIds: [id] }).success).toBe(false);
		expect(clientListSchema.safeParse({ name: "x", clientIds: [] }).success).toBe(false);
	});
});
