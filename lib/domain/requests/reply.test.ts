import { describe, expect, it } from "vitest";

import { contactOf, emailSubject, whatsappReply } from "./reply";

describe("whatsappReply", () => {
	it("greets by first name in French with the choice", () => {
		expect(
			whatsappReply({ name: "Salma Bennani", lang: "fr", kind: "card", choiceLabel: "Start To Align (1 500 Dh)" }),
		).toBe("Bonjour Salma, c'est Ouarda de jnaninyoga. Merci pour votre demande (Start To Align (1 500 Dh)).");
	});

	it("greets in English and leaves out an open choice", () => {
		expect(whatsappReply({ name: "Tom", lang: "en", kind: "other", choiceLabel: "I'm not sure yet" })).toBe(
			"Hello Tom, this is Ouarda from jnaninyoga. Thank you for your request.",
		);
	});

	it("leaves out an open choice in French", () => {
		expect(whatsappReply({ name: "Salma", lang: "fr", kind: "other", choiceLabel: "—" })).toBe(
			"Bonjour Salma, c'est Ouarda de jnaninyoga. Merci pour votre demande.",
		);
	});
});

describe("quote requests", () => {
	it("thanks them for a quote request, in their language", () => {
		expect(whatsappReply({ name: "Samira Alaoui", lang: "fr", kind: "quote", choiceLabel: "Devis · Riad Jnane" })).toBe(
			"Bonjour Samira, c'est Ouarda de jnaninyoga. Merci pour votre demande de devis.",
		);
		expect(whatsappReply({ name: "Anna", lang: "en", kind: "quote", choiceLabel: "Devis · Atlas Co" })).toBe(
			"Hello Anna, this is Ouarda from jnaninyoga. Thank you for your quote request.",
		);
	});

	it("gives an email answer its subject", () => {
		expect(emailSubject({ lang: "fr", kind: "quote" })).toBe("Votre demande de devis · jnaninyoga");
		expect(emailSubject({ lang: "en", kind: "quote" })).toBe("Your quote request · jnaninyoga");
		expect(emailSubject({ lang: "fr", kind: "card" })).toBe("Votre demande · jnaninyoga");
	});
});

describe("contactOf", () => {
	it("has no contact once erased", () => {
		expect(contactOf({ name: "", phone: "", erasedAt: new Date() })).toBeNull();
	});

	it("gives the contact otherwise", () => {
		expect(contactOf({ name: "Salma", phone: "0661286464", erasedAt: null })).toEqual({
			name: "Salma",
			phone: "0661286464",
		});
	});
});
