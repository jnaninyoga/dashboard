import { describe, expect, it } from "vitest";

import { agreementToSave, consentState, isStopWord, switchedOn } from "./consent";

const june = (day: number) => new Date(`2026-06-${String(day).padStart(2, "0")}T10:00:00Z`);

describe("consentState", () => {
	it("nobody asked", () => {
		expect(consentState(undefined)).toBe("not_asked");
		expect(consentState({ okAt: null, stopAt: null })).toBe("not_asked");
	});
	it("agreed", () => expect(consentState({ okAt: june(1), stopAt: null })).toBe("agreed"));
	it("a later stop wins", () => expect(consentState({ okAt: june(1), stopAt: june(2) })).toBe("stopped"));
	it("a stop at the same moment wins", () => expect(consentState({ okAt: june(1), stopAt: june(1) })).toBe("stopped"));
	it("agreeing again after a stop", () => expect(consentState({ okAt: june(3), stopAt: june(2) })).toBe("agreed"));
	it("stopped without ever agreeing", () => expect(consentState({ okAt: null, stopAt: june(2) })).toBe("stopped"));
});

describe("isStopWord", () => {
	it.each([" STOP! ", "stop", "Stop 🙏", "Arrêter", "arrêt", "Désabonner", "UNSUBSCRIBE", "توقف", "إيقاف", "ايقاف."])(
		"%j stops",
		(text) => expect(isStopWord(text)).toBe(true),
	);
	it.each(["stop the 5pm class?", "merci", "", "🙏", "on arrête quand ?"])("%j doesn't", (text) =>
		expect(isStopWord(text)).toBe(false),
	);
});

describe("the client form's switch", () => {
	const phone = "+212661000001";
	const other = "+212661000002";
	const before = { phone, ok: true, how: "in_person" as const };
	const untouched = { phone, how: "in_person" as const };

	it("shows where the phone stands until she touches it", () => {
		expect(switchedOn(before, untouched)).toBe(true);
		expect(switchedOn({ phone, ok: false }, untouched)).toBe(false);
		expect(switchedOn({}, untouched)).toBe(false);
		expect(switchedOn(before, { ...untouched, ok: false })).toBe(false);
	});

	it("goes off for a new phone: nobody asked that one", () => {
		expect(switchedOn(before, { ...untouched, phone: other })).toBe(false);
		expect(switchedOn(before, { ...untouched, phone: "+2126" })).toBe(false);
		// Back to the first one, typed again.
		expect(switchedOn(before, { ...untouched, phone: "06 61 00 00 01" })).toBe(true);
	});

	it("saves nothing when she didn't touch it", () => {
		expect(agreementToSave(before, { ...untouched, phone: "06 61 00 00 01" })).toBeNull();
		expect(agreementToSave({ phone, ok: false }, untouched)).toBeNull();
		expect(agreementToSave({}, untouched)).toBeNull();
	});

	it("never carries an agreement over to a new phone by itself", () => {
		expect(agreementToSave(before, { ...untouched, phone: other })).toBeNull();
		expect(agreementToSave(before, { ...untouched, phone: other, ok: true })).toBe("yes");
		expect(agreementToSave(before, { ...untouched, phone: other, ok: false })).toBeNull();
	});

	it("saves a yes, or how it was given", () => {
		expect(agreementToSave({ phone, ok: false }, { ...untouched, ok: true })).toBe("yes");
		expect(agreementToSave({}, { ...untouched, ok: true })).toBe("yes");
		expect(agreementToSave(before, { ...untouched, how: "form" })).toBe("yes");
		expect(agreementToSave(before, { ...untouched, ok: true })).toBeNull();
	});

	it("takes it back when she switches it off, but not for whoever shares a new client's phone", () => {
		expect(agreementToSave(before, { ...untouched, ok: false })).toBe("no");
		expect(agreementToSave({}, { ...untouched, ok: false })).toBeNull();
	});
});
