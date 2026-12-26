import { describe, expect, it } from "vitest";

import { HELD, sendState, tally } from "./state";

const counts = { queued: 0, sending: 0, sent: 0, delivered: 0, read: 0, failed: 0, held_back: 0 };
const send = (more: Partial<Parameters<typeof sendState>[0]>) =>
	sendState({ status: "sent", approved: true, refusedReason: null, counts, ...more });

describe("tally", () => {
	it("counts a read message as delivered and sent too", () => {
		expect(tally({ ...counts, sent: 2, delivered: 16, read: 21, failed: 1, held_back: 1 })).toEqual({
			total: 41,
			sent: 39,
			delivered: 37,
			read: 21,
			failed: 2,
			left: 0,
		});
	});
});

describe("sendState", () => {
	it("says how a sent message is doing, without the zeros", () => {
		expect(send({ counts: { ...counts, sent: 2, delivered: 16, read: 21, failed: 2 } })).toEqual({
			label: "Sent",
			tone: "success",
			line: "39 sent · 37 delivered · 21 read · 2 failed",
		});
		expect(send({ counts: { ...counts, sent: 1 } }).line).toBe("1 sent");
	});
	it("doesn't call it sent when nobody got it", () => {
		expect(send({ counts: { ...counts, failed: 3 } })).toEqual({ label: "Failed", tone: "alert", line: "None of the 3 phones could get it" });
		expect(send({ counts: { ...counts, failed: 1 } }).line).toBe("The phone couldn't get it");
	});
	it("waits for WhatsApp, then for the morning", () => {
		expect(send({ status: "waiting_approval", approved: false })).toMatchObject({ label: "Being checked", tone: "active" });
		expect(send({ status: "waiting_approval", approved: true })).toMatchObject({ label: "Approved", line: "It goes out in the morning" });
	});
	it("says when it waits for her instead", () => {
		expect(send({ status: "waiting_approval", approved: true, refusedReason: HELD.ask })).toMatchObject({ label: "Approved", tone: "warning", line: HELD.ask });
		expect(send({ status: "waiting_approval", approved: true, refusedReason: HELD.morning })).toMatchObject({ tone: "active", line: "It goes out in the morning" });
	});
	it("counts along while it goes out, and says when it stopped", () => {
		const half = { ...counts, sent: 12, queued: 28 };
		expect(send({ status: "sending", counts: half })).toMatchObject({ label: "Sending", line: "12 of 40 sent" });
		expect(send({ status: "sending", counts: half, refusedReason: "Slow down." })).toEqual({
			label: "Paused",
			tone: "warning",
			line: "12 of 40 sent. Slow down.",
		});
	});
	it("says why it was refused", () => {
		expect(send({ status: "refused", refusedReason: "Bad wording." })).toEqual({ label: "Refused", tone: "alert", line: "Bad wording." });
		expect(send({ status: "cancelled" })).toMatchObject({ label: "Cancelled", tone: "muted" });
	});
});
