import { describe, expect, it } from "vitest";

import { bottomBar, dashboardConfig, isCurrent, isNew, WHATSAPP_NEW_UNTIL } from "./dashboard";

describe("isCurrent", () => {
	it("marks the dashboard only on the home page", () => {
		expect(isCurrent("/", "/")).toBe(true);
		expect(isCurrent("/clients", "/")).toBe(false);
	});

	it("marks a section on its pages and the pages under it", () => {
		expect(isCurrent("/clients", "/clients")).toBe(true);
		expect(isCurrent("/clients/123", "/clients")).toBe(true);
		expect(isCurrent("/b2b/documents/new", "/b2b/documents")).toBe(true);
	});

	it("does not confuse pages that share a prefix", () => {
		expect(isCurrent("/clientsx", "/clients")).toBe(false);
		expect(isCurrent("/b2b/partners", "/b2b/documents")).toBe(false);
	});
});

describe("navigation", () => {
	it("has no separate Website group: Studio hours feed the website", () => {
		expect(dashboardConfig.sections.map((s) => s.label)).not.toContain("Website");
		expect(dashboardConfig.settings.map((item) => item.url)).toContain("/settings/schedule");
	});

	it("puts website bookings with today's work", () => {
		const today = dashboardConfig.sections.find((s) => s.label === "Today")!;
		expect(today.items.map((item) => item.url)).toEqual(["/", "/check-in", "/bookings"]);
	});

	it("puts her messages with the clients who get them", () => {
		const studio = dashboardConfig.sections.find((s) => s.label === "Studio")!;
		expect(studio.items.map((item) => item.url)).toEqual(["/schedule", "/clients", "/messages"]);
	});

	it("is grouped in her words, with no admin group names", () => {
		expect(dashboardConfig.sections.map((s) => s.label)).toEqual(["Today", "Studio", "Billing", "Price list"]);
	});

	it("keeps what she sells in her price list, and only the studio in Settings", () => {
		const priceList = dashboardConfig.sections.find((s) => s.label === "Price list")!;
		expect(priceList.items.map((item) => item.title)).toEqual(["Memberships", "Partner rates", "Discounts"]);
		expect(dashboardConfig.settings.map((item) => item.title)).toEqual(["Studio profile", "Studio hours", "Notifications", "WhatsApp"]);
		expect(dashboardConfig.settings.map((item) => item.url)).toContain("/settings/notifications");
	});
});

describe("new", () => {
	const everything = [...dashboardConfig.sections.flatMap((section) => section.items), ...dashboardConfig.settings];
	const flagged = (now: Date) => everything.filter((item) => isNew(item, now)).map((item) => item.url);

	it("flags WhatsApp messages and their setting as new, and nothing else", () => {
		expect(flagged(new Date("2027-01-05T10:00:00Z"))).toEqual(["/messages", "/settings/whatsapp"]);
	});

	it("stops flagging them on their date, by itself", () => {
		expect(flagged(new Date(`${WHATSAPP_NEW_UNTIL}T00:00:00Z`))).toEqual([]);
		const lastMoment = new Date(new Date(`${WHATSAPP_NEW_UNTIL}T00:00:00Z`).getTime() - 1);
		expect(isNew({ newUntil: WHATSAPP_NEW_UNTIL }, lastMoment)).toBe(true);
	});
});

describe("bottom bar", () => {
	it("carries her daily work around the + in the middle", () => {
		expect([...bottomBar.start, ...bottomBar.end].map((item) => item.title)).toEqual([
			"Today",
			"Check-in",
			"Clients",
			"Billing",
		]);
	});

	it("keeps Billing current across quotes, invoices and partners", () => {
		const billing = bottomBar.end.find((item) => item.title === "Billing")!;
		expect(isCurrent("/b2b/partners/7", billing.match ?? billing.url)).toBe(true);
		expect(isCurrent("/b2b/documents/new", billing.match ?? billing.url)).toBe(true);
		expect(isCurrent("/clients", billing.match ?? billing.url)).toBe(false);
	});
});
