import { describe, expect, it } from "vitest";

import { requestEmail, requestPushPayload } from "./notice";

const request = {
	id: "abc",
	ref: "WEB-1A2B3C4D",
	kind: "card" as const,
	name: "<b>Salma</b>",
	phone: "06 61 28 64 64",
	email: null,
	choiceLabel: "Start To Align (1 500 Dh)",
	message: "first time & a bit stiff",
	lang: "fr" as const,
};

describe("requestEmail", () => {
	it("escapes what the visitor typed", () => {
		const { html, subject } = requestEmail(request, "https://dash.jnaninyoga.com");
		expect(html).toContain("&lt;b&gt;Salma&lt;/b&gt;");
		expect(html).not.toContain("<b>Salma</b>");
		expect(html).toContain("first time &amp; a bit stiff");
		expect(subject).toBe("Website: Réservation de <b>Salma</b>");
	});

	it("links to the request and to WhatsApp with the country code", () => {
		const { html, text } = requestEmail(request, "https://dash.jnaninyoga.com");
		expect(html).toContain("https://dash.jnaninyoga.com/bookings/abc");
		expect(html).toContain("https://wa.me/212661286464");
		expect(text).toContain("WEB-1A2B3C4D");
		expect(text).toContain("https://dash.jnaninyoga.com/bookings/abc");
	});

	it("names a quote request in its subject and shows the visitor's email", () => {
		const quote = { ...request, kind: "quote" as const, name: "Samira", email: "rh@riad-jnane.ma", choiceLabel: "Devis · Riad Jnane" };
		const { subject, text, html } = requestEmail(quote, "https://dash.jnaninyoga.com");
		expect(subject).toBe("Website: Demande de devis de Samira");
		expect(text).toContain("E-mail : rh@riad-jnane.ma");
		expect(html).toContain("rh@riad-jnane.ma");
	});

	it("has no email line when the visitor gave none", () => {
		const { text, html } = requestEmail(request, "https://dash.jnaninyoga.com");
		expect(text).not.toContain("E-mail");
		expect(html).not.toContain("E-mail");
	});

	it("leaves the message out when there is none", () => {
		const { html } = requestEmail({ ...request, message: null }, "https://dash.jnaninyoga.com");
		expect(html).not.toContain("white-space:pre-line");
	});
});

describe("requestPushPayload", () => {
	it("says who and what, and opens the booking", () => {
		expect(requestPushPayload(request)).toEqual({
			title: "<b>Salma</b>",
			body: "Start To Align",
			url: "/bookings/abc",
			tag: "abc",
		});
	});

	it("keeps a choice that has no price whole", () => {
		expect(requestPushPayload({ ...request, choiceLabel: "Cours d'essai" }).body).toBe("Cours d'essai");
	});

	it("never shows their message: it can be about their health, and a locked phone shows it to anyone", () => {
		const shown = JSON.stringify(requestPushPayload({ ...request, message: "I'm pregnant, can I come?" } as never));
		expect(shown).not.toContain("pregnant");
	});
});
