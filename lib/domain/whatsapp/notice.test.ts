import { describe, expect, it } from "vitest";

import { whatsappPushPayload } from "./notice";

describe("whatsappPushPayload", () => {
	it("says how many phones got it", () => {
		expect(whatsappPushPayload({ id: "s1", status: "sent", phones: 39, failed: 0 })).toEqual({
			title: "WhatsApp",
			body: "Sent to 39 phones",
			url: "/messages/s1",
			tag: "wa-s1",
		});
		expect(whatsappPushPayload({ id: "s1", status: "sent", phones: 1, failed: 0 }).body).toBe("Sent to 1 phone");
	});
	it("doesn't hide the ones that failed", () => {
		expect(whatsappPushPayload({ id: "s1", status: "sent", phones: 36, failed: 3 }).body).toBe("Sent to 36 phones, 3 didn't go");
		expect(whatsappPushPayload({ id: "s1", status: "sent", phones: 0, failed: 2 }).body).toBe("Not sent: none of the 2 phones could get it");
		expect(whatsappPushPayload({ id: "s1", status: "sent", phones: 0, failed: 1 }).body).toBe("Not sent: the phone couldn't get it");
	});
	it("says it stopped, or waits, with what to do", () => {
		expect(whatsappPushPayload({ id: "s1", status: "paused", reason: "WhatsApp asked to slow down." }).body).toBe("Paused: WhatsApp asked to slow down.");
		expect(whatsappPushPayload({ id: "s1", status: "held", reason: "It goes out at 9:00." }).body).toBe("Approved. It goes out at 9:00.");
	});
	it("says why WhatsApp refused it", () => {
		expect(whatsappPushPayload({ id: "s1", status: "refused", reason: "WhatsApp refused this wording." }).body).toBe(
			"Not sent: WhatsApp refused this wording.",
		);
	});
});
