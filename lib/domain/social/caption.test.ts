import { describe, expect, it } from "vitest";

import { type CaptionSession, DEFAULT_HASHTAGS, eventCaption, eventWhen } from "./caption";

const NB = "\u00a0";

const agafay: CaptionSession = {
	title: "Yoga au lever du soleil à l'Agafay",
	titleEn: "Sunrise yoga in the Agafay desert",
	descriptionFr: "Deux heures de yoga doux face aux dunes de pierre de l'Agafay, au lever du soleil. Thé à la menthe offert après la séance. Tapis fournis.",
	descriptionEn: "Two hours of gentle yoga facing the Agafay's stone dunes at sunrise. Mint tea after the session. Mats provided.",
	// A Saturday in June 2026, 8h–10h in Marrakech: every version of the time-zone data agrees on it.
	startsAt: new Date("2026-06-27T07:00:00Z"),
	endsAt: new Date("2026-06-27T09:00:00Z"),
	placeName: "Désert d'Agafay",
	price: 350,
	capacity: 12,
	slug: "lever-agafay",
};

const options = { hashtags: DEFAULT_HASHTAGS, siteUrl: "https://jnaninyoga.com" };

describe("eventWhen", () => {
	it("says the day and hours as the website does", () => {
		expect(eventWhen(agafay.startsAt, agafay.endsAt, "fr")).toBe("Samedi 27 juin, 8h – 10h");
		expect(eventWhen(agafay.startsAt, agafay.endsAt, "en")).toBe("Saturday 27 June, 8:00 – 10:00");
		expect(eventWhen(new Date("2026-06-27T07:30:00Z"), agafay.endsAt, "fr")).toBe("Samedi 27 juin, 8h30 – 10h");
	});

	it("spans two days when it does", () => {
		const end = new Date("2026-06-28T16:00:00Z");
		expect(eventWhen(agafay.startsAt, end, "fr")).toBe("Du samedi 27 juin, 8h, au dimanche 28 juin, 17h");
		expect(eventWhen(agafay.startsAt, end, "en")).toBe("From Saturday 27 June, 8:00, to Sunday 28 June, 17:00");
	});
});

describe("eventCaption", () => {
	it("drafts the Instagram caption in French, then English", () => {
		expect(eventCaption(agafay, { ...options, network: "instagram" })).toBe(
			[
				"Yoga au lever du soleil à l'Agafay",
				"Samedi 27 juin, 8h – 10h",
				"📍 Désert d'Agafay",
				`350${NB}Dh par personne · places limitées`,
				"",
				agafay.descriptionFr,
				"",
				"Réservation : lien en bio.",
				"",
				"—",
				"",
				"Sunrise yoga in the Agafay desert",
				"Saturday 27 June, 8:00 – 10:00",
				`350${NB}Dh per person · limited places`,
				"",
				agafay.descriptionEn,
				"",
				"Booking: link in bio.",
				"",
				"#yoga #marrakech #yogamarrakech #jnaninyoga",
			].join("\n"),
		);
	});

	it("links the event's pages on Facebook", () => {
		const caption = eventCaption(agafay, { ...options, network: "facebook" });
		expect(caption).toContain("Réservation : https://jnaninyoga.com/evenements/lever-agafay/");
		expect(caption).toContain("Booking: https://jnaninyoga.com/en/events/lever-agafay/");
		expect(caption).not.toContain("bio");
	});

	it("stops after the French when nothing is written in English", () => {
		const caption = eventCaption({ ...agafay, titleEn: null, descriptionEn: "  " }, { ...options, network: "instagram" });
		expect(caption.endsWith("Réservation : lien en bio.\n\n#yoga #marrakech #yogamarrakech #jnaninyoga")).toBe(true);
		expect(caption).not.toContain("—");
	});

	it("uses the French title when only the English description is written", () => {
		const caption = eventCaption({ ...agafay, titleEn: null }, { ...options, network: "instagram" });
		expect(caption).toContain("—\n\nYoga au lever du soleil à l'Agafay\nSaturday 27 June");
	});

	it("leaves out the English description when only the title is written", () => {
		const caption = eventCaption({ ...agafay, descriptionEn: null }, { ...options, network: "instagram" });
		expect(caption).toContain(`limited places\n\nBooking: link in bio.`);
	});

	it("says the price without a limit, free when it is, and with cents", () => {
		expect(eventCaption({ ...agafay, capacity: null }, { ...options, network: "instagram" })).toContain(`\n350${NB}Dh par personne\n`);
		const free = eventCaption({ ...agafay, price: 0 }, { ...options, network: "instagram" });
		expect(free).toContain("\nGratuit · places limitées\n");
		expect(free).toContain("\nFree · limited places\n");
		const cents = eventCaption({ ...agafay, price: 1350.5 }, { ...options, network: "instagram" });
		expect(cents).toContain(`1${NB}350,5${NB}Dh par personne`);
		expect(cents).toContain(`1,350.5${NB}Dh per person`);
	});

	it("leaves the hashtags out when she has none", () => {
		expect(eventCaption(agafay, { ...options, hashtags: " ", network: "instagram" }).endsWith("Booking: link in bio.")).toBe(true);
	});
});
