import { describe, expect, it } from "vitest";

import { lateBy, overdueInvoices } from "./overdue";

const today = "2027-01-15";
const invoice = (id: string, dueDate: string | null, over: Record<string, unknown> = {}) => ({
	id,
	type: "invoice",
	status: "unpaid",
	documentNumber: `INV-${id}`,
	totalAmount: "1000.00",
	dueDate,
	archivedAt: null,
	payments: [] as { amount: string; kind: string }[],
	partner: { companyName: `Riad ${id}` },
	...over,
});

describe("overdueInvoices", () => {
	it("lists what's late, the longest first, with what's left to pay", () => {
		const list = overdueInvoices(
			[invoice("a", "2027-01-14"), invoice("b", "2026-12-16", { status: "partially_paid", payments: [{ amount: "400.00", kind: "payment" }] })],
			today,
		);
		expect(list).toEqual([
			{ id: "b", name: "INV-b", partner: "Riad b", left: 600, dueDate: "2026-12-16", daysLate: 30 },
			{ id: "a", name: "INV-a", partner: "Riad a", left: 1000, dueDate: "2027-01-14", daysLate: 1 },
		]);
	});

	it("puts the larger amount first when they're equally late", () => {
		const list = overdueInvoices([invoice("small", "2027-01-10"), invoice("big", "2027-01-10", { totalAmount: "9000.00" })], today);
		expect(list.map((i) => i.id)).toEqual(["big", "small"]);
	});

	it("isn't overdue on the day it's due, nor without a due date", () => {
		expect(overdueInvoices([invoice("a", today), invoice("b", null)], today)).toEqual([]);
	});

	it("leaves out quotes, drafts, paid, cancelled and archived ones", () => {
		const late = "2026-12-01";
		expect(
			overdueInvoices(
				[
					invoice("q", late, { type: "quote", status: "sent" }),
					invoice("d", late, { status: "draft" }),
					invoice("p", late, { status: "paid" }),
					invoice("c", late, { status: "cancelled" }),
					invoice("x", late, { archivedAt: new Date() }),
				],
				today,
			),
		).toEqual([]);
	});

	it("leaves out one that credit notes and payments already cover", () => {
		const covered = invoice("a", "2026-12-01", { payments: [{ amount: "700.00", kind: "payment" }, { amount: "300.00", kind: "credit" }] });
		expect(overdueInvoices([covered], today)).toEqual([]);
	});

	it("still says something when the partner is gone", () => {
		expect(overdueInvoices([invoice("a", "2027-01-01", { partner: null })], today)[0].partner).toBe("INV-a");
	});
});

describe("lateBy", () => {
	it("counts in words, one day on its own", () => {
		expect(lateBy(1)).toBe("1 day late");
		expect(lateBy(30)).toBe("30 days late");
	});
});
