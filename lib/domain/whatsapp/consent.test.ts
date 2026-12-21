import { describe, expect, it } from "vitest";

import { agreementToSave, consentState, isStopWord } from "./consent";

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

describe("agreementToSave", () => {
	const phone = "+212661000001";
	const before = { phone, ok: true, how: "in_person" as const };

	it("saves nothing when she didn't touch it", () => {
		expect(agreementToSave(before, { ...before, phone: "06 61 00 00 01" })).toBeNull();
		expect(agreementToSave({ phone, ok: false }, { phone, ok: false })).toBeNull();
		expect(agreementToSave({ phone, ok: false }, { phone: "+212661000002", ok: false })).toBeNull();
	});

	it("saves a yes, or how it was given", () => {
		expect(agreementToSave({ phone, ok: false }, before)).toBe("yes");
		expect(agreementToSave(before, { ...before, how: "form" })).toBe("yes");
	});

	it("takes it back when she switches it off", () => {
		expect(agreementToSave(before, { phone, ok: false })).toBe("no");
	});

	it("follows the phone: a new one agrees when the switch is on, and is left alone when it's off", () => {
		expect(agreementToSave(before, { ...before, phone: "+212661000002" })).toBe("yes");
		expect(agreementToSave(before, { phone: "+212661000002", ok: false })).toBeNull();
	});

	it("saves only a yes for a new client, whose phone may be her mother's", () => {
		expect(agreementToSave({}, { phone, ok: false })).toBeNull();
		expect(agreementToSave({}, before)).toBe("yes");
	});
});
